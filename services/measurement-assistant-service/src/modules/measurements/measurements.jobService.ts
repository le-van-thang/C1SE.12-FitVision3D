import crypto from 'node:crypto';
import type { Request } from 'express';
import {
  AppError,
  ErrorCode,
  callInternalService,
  redisDecr,
  redisExpire,
  redisGet,
  redisIncr,
  redisSet,
} from '@fitvision3d/service-kit';
import { query } from '../../config/database.js';
import { env } from '../../config/env.js';
import { ensureMeasurementsSchema } from './measurements.bootstrap.js';

export type MeasurementJobStatus = 'PENDING' | 'PROCESSING' | 'SUCCEEDED' | 'FAILED';

export interface MeasurementJobRecord {
  jobId: string;
  userId: string | null;
  status: MeasurementJobStatus;
  result: unknown | null;
  errorMessage: string | null;
  executionTimeMs: number;
  createdAt: string;
  updatedAt: string;
}

const MAX_UPLOAD_BYTES = 25 * 1024 * 1024; // 25 MB RAM cap
const parsedWorkerTimeout = parseInt(process.env.AI_WORKER_TIMEOUT_MS || '', 10);
const AI_WORKER_TIMEOUT_MS = Number.isFinite(parsedWorkerTimeout) && parsedWorkerTimeout > 0 ? parsedWorkerTimeout : 180_000;
const parsedConcurrency = parseInt(process.env.AI_MAX_CONCURRENT_JOBS || '', 10);
const MAX_CONCURRENT_AI_JOBS = Number.isFinite(parsedConcurrency) && parsedConcurrency > 0 ? parsedConcurrency : 2;
let activeAiJobs = 0;
const REDIS_ACTIVE_JOBS_KEY = 'fitvision:ai:active_jobs';
const REDIS_JOB_PREFIX = 'fitvision:ai:job:';
const REDIS_JOB_TTL_SECONDS = 1800;

// In-memory store guarantees async queue works even when PostgreSQL & Redis are unavailable in local dev
const memoryJobs = new Map<string, MeasurementJobRecord>();

async function acquireAiJobSlot(): Promise<{ acquired: boolean; viaRedis: boolean }> {
  const redisCount = await redisIncr(REDIS_ACTIVE_JOBS_KEY);
  if (redisCount !== null) {
    await redisExpire(REDIS_ACTIVE_JOBS_KEY, 300);
    if (redisCount > MAX_CONCURRENT_AI_JOBS) {
      await redisDecr(REDIS_ACTIVE_JOBS_KEY);
      return { acquired: false, viaRedis: true };
    }
    return { acquired: true, viaRedis: true };
  }

  if (activeAiJobs >= MAX_CONCURRENT_AI_JOBS) {
    return { acquired: false, viaRedis: false };
  }
  activeAiJobs += 1;
  return { acquired: true, viaRedis: false };
}

async function releaseAiJobSlot(viaRedis: boolean): Promise<void> {
  if (viaRedis) {
    const remaining = await redisDecr(REDIS_ACTIVE_JOBS_KEY);
    if (remaining !== null && remaining < 0) {
      await redisSet(REDIS_ACTIVE_JOBS_KEY, '0', 300);
    }
    return;
  }
  activeAiJobs = Math.max(0, activeAiJobs - 1);
}

export function readMultipartBuffer(req: Request, maxBytes = MAX_UPLOAD_BYTES): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let total = 0;

    req.on('data', (chunk: Buffer) => {
      total += chunk.length;
      if (total > maxBytes) {
        req.destroy();
        reject(new AppError(413, ErrorCode.VALIDATION_FAILED, 'Dung lượng ảnh tải lên vượt quá giới hạn 25 MB.'));
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', (err) => reject(err));
  });
}

async function persistJobCreate(record: MeasurementJobRecord): Promise<void> {
  memoryJobs.set(record.jobId, record);
  await redisSet(`${REDIS_JOB_PREFIX}${record.jobId}`, JSON.stringify(record), REDIS_JOB_TTL_SECONDS);
  try {
    await ensureMeasurementsSchema();
    await query(
      `INSERT INTO measurement_jobs (id, user_id, status, payload_meta, execution_time_ms, created_at, updated_at)
       VALUES ($1, $2, $3, $4::jsonb, 0, $5, $6)`,
      [
        record.jobId,
        record.userId,
        record.status,
        JSON.stringify({ zeroRetention: true }),
        record.createdAt,
        record.updatedAt,
      ]
    );
  } catch {
    // Fallback to memoryJobs when DB is offline
  }
}

async function persistJobUpdate(
  jobId: string,
  patch: Partial<Pick<MeasurementJobRecord, 'status' | 'result' | 'errorMessage' | 'executionTimeMs'>>
): Promise<void> {
  const updatedAt = new Date().toISOString();
  let merged = memoryJobs.get(jobId);
  if (!merged) {
    const cached = await redisGet(`${REDIS_JOB_PREFIX}${jobId}`);
    if (cached) {
      try {
        merged = JSON.parse(cached) as MeasurementJobRecord;
      } catch {
        merged = undefined;
      }
    }
  }
  if (merged) {
    const nextRecord: MeasurementJobRecord = {
      ...merged,
      ...patch,
      updatedAt,
    };
    memoryJobs.set(jobId, nextRecord);
    await redisSet(`${REDIS_JOB_PREFIX}${jobId}`, JSON.stringify(nextRecord), REDIS_JOB_TTL_SECONDS);
  }

  try {
    await query(
      `UPDATE measurement_jobs
       SET status = COALESCE($2, status),
           result_payload = COALESCE($3::jsonb, result_payload),
           error_message = COALESCE($4, error_message),
           execution_time_ms = COALESCE($5, execution_time_ms),
           updated_at = $6
       WHERE id = $1`,
      [
        jobId,
        patch.status ?? null,
        patch.result !== undefined ? JSON.stringify(patch.result) : null,
        patch.errorMessage ?? null,
        patch.executionTimeMs ?? null,
        updatedAt,
      ]
    );
  } catch {
    // Fallback memoryJobs already updated
  }
}

export async function getMeasurementJob(jobId: string): Promise<MeasurementJobRecord | null> {
  try {
    await ensureMeasurementsSchema();
    const rows = await query<{
      id: string;
      user_id: string | null;
      status: MeasurementJobStatus;
      result_payload: unknown | null;
      error_message: string | null;
      execution_time_ms: number;
      created_at: Date;
      updated_at: Date;
    }>(
      `SELECT id, user_id, status, result_payload, error_message, execution_time_ms, created_at, updated_at
       FROM measurement_jobs
       WHERE id = $1 LIMIT 1`,
      [jobId]
    );
    if (rows[0]) {
      return {
        jobId: rows[0].id,
        userId: rows[0].user_id,
        status: rows[0].status,
        result: rows[0].result_payload ?? null,
        errorMessage: rows[0].error_message ?? null,
        executionTimeMs: Number(rows[0].execution_time_ms || 0),
        createdAt: new Date(rows[0].created_at).toISOString(),
        updatedAt: new Date(rows[0].updated_at).toISOString(),
      };
    }
  } catch {
    // fallback below
  }
  const cached = await redisGet(`${REDIS_JOB_PREFIX}${jobId}`);
  if (cached) {
    try {
      return JSON.parse(cached) as MeasurementJobRecord;
    } catch {
      // ignore malformed cache
    }
  }
  return memoryJobs.get(jobId) ?? null;
}

export async function enqueueAiMeasurementJob(params: {
  userId: string | null;
  contentType: string;
  rawBody: Buffer;
  ipAddress?: string;
}): Promise<{ jobId: string; status: MeasurementJobStatus; pollUrl: string }> {
  const slot = await acquireAiJobSlot();
  if (!slot.acquired) {
    params.rawBody.fill(0);
    throw new AppError(
      503,
      ErrorCode.INTERNAL_SERVER_ERROR,
      'Hệ thống AI 3D đang xử lý nhiều lượt đo cùng lúc. Vui lòng thử lại sau ít giây hoặc dùng ước lượng ISO 8559.'
    );
  }

  const jobId = crypto.randomUUID();
  const now = new Date().toISOString();

  await persistJobCreate({
    jobId,
    userId: params.userId,
    status: 'PENDING',
    result: null,
    errorMessage: null,
    executionTimeMs: 0,
    createdAt: now,
    updatedAt: now,
  });

  // Fire-and-forget asynchronous dispatch to Python SMPLer-X Worker (Rule #8)
  void dispatchJobToAiWorker(jobId, params, slot.viaRedis);

  return {
    jobId,
    status: 'PENDING',
    pollUrl: `/api/v1/measurements/jobs/${jobId}`,
  };
}

async function dispatchJobToAiWorker(
  jobId: string,
  params: { userId: string | null; contentType: string; rawBody: Buffer; ipAddress?: string },
  slotViaRedis: boolean
): Promise<void> {
  const startedAt = Date.now();
  await persistJobUpdate(jobId, { status: 'PROCESSING' });

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), AI_WORKER_TIMEOUT_MS);

  try {
    const response = await fetch(`${env.AI_WORKER_URL}/api/v1/measure`, {
      method: 'POST',
      headers: {
        'content-type': params.contentType,
      },
      body: new Uint8Array(params.rawBody),
      signal: controller.signal,
    });

    const elapsed = Date.now() - startedAt;
    const json: any = await response.json().catch(() => null);

    if (!response.ok) {
      const msg =
        json?.detail ||
        json?.error?.message ||
        json?.message ||
        `AI worker returned HTTP ${response.status}`;
      await persistJobUpdate(jobId, {
        status: 'FAILED',
        errorMessage: String(msg),
        executionTimeMs: elapsed,
      });
      return;
    }

    await persistJobUpdate(jobId, {
      status: 'SUCCEEDED',
      result: json,
      executionTimeMs: elapsed,
    });

    // Record Zero-Retention inference audit event in auth-service
    void callInternalService(env.AUTH_SERVICE_URL, '/internal/audit-logs', {
      method: 'POST',
      body: {
        userId: params.userId,
        actionType: 'AI_SCAN_JOB_SUCCEEDED',
        executionTimeMs: elapsed,
        zeroRetentionFlag: true,
        ipAddressHash: params.ipAddress || 'unknown',
      },
    }).catch(() => undefined);
  } catch (err: any) {
    const elapsed = Date.now() - startedAt;
    const reason =
      err?.name === 'AbortError'
        ? `AI worker inference timeout exceeded ${Math.round(AI_WORKER_TIMEOUT_MS / 1000)}s.`
        : err?.message || 'AI worker unavailable.';
    await persistJobUpdate(jobId, {
      status: 'FAILED',
      errorMessage: reason,
      executionTimeMs: elapsed,
    });
  } finally {
    await releaseAiJobSlot(slotViaRedis);
    clearTimeout(timer);
    // Strict Zero-Retention: explicitly wipe in-memory image buffer after processing
    params.rawBody.fill(0);
  }
}

