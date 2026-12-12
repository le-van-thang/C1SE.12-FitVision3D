import type { Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { measurementsRepository } from './measurements.repository.js';
import { enqueueAiMeasurementJob, getMeasurementJob, readMultipartBuffer } from './measurements.jobService.js';
import { env } from '../../config/env.js';
import { AppError, sendSuccess } from '@fitvision3d/service-kit';
import { ErrorCode } from '@fitvision3d/service-kit';

const saveMeasurementSchema = z.object({
  biometric: z.object({
    stature_cm: z.number().min(100).max(250),
    weight_kg: z.number().min(25).max(300),
    gender: z.enum(['male', 'female', 'neutral']),
    calculated_bmi: z.number().min(10).max(70).optional(),
  }),
  measurement: z.object({
    chest_circ_cm: z.number().min(40).max(200),
    waist_circ_cm: z.number().min(35).max(200),
    hip_circ_cm: z.number().min(45).max(210),
    inseam_cm: z.number().min(30).max(130).nullable().optional(),
    shoulder_breadth_cm: z.number().min(20).max(80).nullable().optional(),
    arm_length_cm: z.number().min(30).max(100).nullable().optional(),
    bicep_circ_cm: z.number().min(12).max(80).nullable().optional(),
    wrist_circ_cm: z.number().min(8).max(40).nullable().optional(),
    thigh_circ_cm: z.number().min(25).max(120).nullable().optional(),
    calf_circ_cm: z.number().min(15).max(80).nullable().optional(),
    ankle_circ_cm: z.number().min(10).max(50).nullable().optional(),
    extraction_confidence: z.number().min(0).max(1).nullable().optional(),
  }),
  mesh: z
    .object({
      base_gender_mesh: z.enum(['male', 'female', 'neutral', 'male_base', 'female_base', 'neutral_base']).default('neutral'),
      scale_chest: z.number().min(0.4).max(2.5).default(1),
      scale_waist: z.number().min(0.4).max(2.5).default(1),
      scale_hips: z.number().min(0.4).max(2.5).default(1),
      morph_payload: z.record(z.any()).nullable().optional(),
    })
    .optional(),
  garmentRec: z.record(z.any()).nullable().optional(),
  source: z.enum(['scan', 'manual', 'demo']).default('scan'),
  isLiveBackend: z.boolean().default(false),
  executionTime: z.number().min(0).max(300).default(0),
});

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const measurementsController = {
  async saveSnapshot(req: Request, res: Response, next: NextFunction) {
    try {
      const userId = req.user?.sub;
      if (!userId || !UUID_REGEX.test(userId)) {
        throw new AppError(401, ErrorCode.AUTH_UNAUTHORIZED, 'Phiên đăng nhập không hợp lệ.');
      }

      const parsed = saveMeasurementSchema.safeParse(req.body);
      if (!parsed.success) {
        const details = parsed.error.errors.map((e: z.ZodIssue) => ({
          field: e.path.join('.'),
          issue: e.message,
        }));
        throw new AppError(400, ErrorCode.VALIDATION_FAILED, 'Dữ liệu số đo không hợp lệ.', details);
      }

      const data = parsed.data;
      const saved = await measurementsRepository.saveSnapshot({
        userId,
        ipAddress: req.ip || 'unknown',
        biometric: data.biometric,
        measurement: data.measurement,
        mesh: data.mesh || {
          base_gender_mesh: data.biometric.gender,
          scale_chest: 1,
          scale_waist: 1,
          scale_hips: 1,
          morph_payload: null,
        },
        garmentRec: data.garmentRec ?? null,
        source: data.source,
        isLiveBackend: data.isLiveBackend,
        executionTimeSeconds: data.executionTime,
      });

      sendSuccess(res, saved, 201);
    } catch (err) {
      next(err);
    }
  },

  async getLatest(req: Request, res: Response, next: NextFunction) {
    try {
      const userId = req.user?.sub;
      if (!userId || !UUID_REGEX.test(userId)) {
        throw new AppError(401, ErrorCode.AUTH_UNAUTHORIZED, 'Phiên đăng nhập không hợp lệ.');
      }

      const latest = await measurementsRepository.getLatestByUser(userId);
      sendSuccess(res, latest);
    } catch (err) {
      next(err);
    }
  },

  async getHistory(req: Request, res: Response, next: NextFunction) {
    try {
      const userId = req.user?.sub;
      if (!userId || !UUID_REGEX.test(userId)) {
        throw new AppError(401, ErrorCode.AUTH_UNAUTHORIZED, 'Phiên đăng nhập không hợp lệ.');
      }

      const limit = Number(req.query.limit) || 20;
      const history = await measurementsRepository.listByUser(userId, limit);
      sendSuccess(res, history);
    } catch (err) {
      next(err);
    }
  },

  async remove(req: Request, res: Response, next: NextFunction) {
    try {
      const userId = req.user?.sub;
      const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
      if (!userId || !UUID_REGEX.test(userId)) {
        throw new AppError(401, ErrorCode.AUTH_UNAUTHORIZED, 'Phiên đăng nhập không hợp lệ.');
      }
      if (!id || !UUID_REGEX.test(id)) {
        throw new AppError(400, ErrorCode.VALIDATION_FAILED, 'Mã số đo không hợp lệ.');
      }

      const deleted = await measurementsRepository.deleteById(userId, id);
      if (!deleted) {
        throw new AppError(404, ErrorCode.RESOURCE_NOT_FOUND, 'Không tìm thấy bản ghi số đo.');
      }
      sendSuccess(res, { deleted: true, id });
    } catch (err) {
      next(err);
    }
  },

  async analyzeAsync(req: Request, res: Response, next: NextFunction) {
    try {
      const contentType = String(req.headers['content-type'] || '');
      if (!contentType.includes('multipart/form-data')) {
        throw new AppError(400, ErrorCode.VALIDATION_FAILED, 'Yêu cầu gửi ảnh định dạng multipart/form-data.');
      }

      // Kiểm tra cấu hình Admin: nếu tắt Model AI 3D (SMPLer-X), chặn đẩy job xuống ai-worker
      if (env.COMMERCE_SERVICE_URL && env.INTERNAL_SERVICE_API_KEY) {
        try {
          const ctrl = new AbortController();
          const t = setTimeout(() => ctrl.abort(), 1500);
          const cfgRes = await fetch(`${env.COMMERCE_SERVICE_URL}/internal/commerce/system-settings`, {
            headers: { 'x-internal-service-key': env.INTERNAL_SERVICE_API_KEY },
            signal: ctrl.signal,
          });
          clearTimeout(t);
          if (cfgRes.ok) {
            const cfgJson = (await cfgRes.json()) as { data?: { ai_measurement_enabled?: boolean } };
            if (cfgJson?.data?.ai_measurement_enabled === false) {
              throw new AppError(
                503,
                ErrorCode.INTERNAL_SERVER_ERROR,
                'Model AI 3D (SMPLer-X) đang được Quản trị viên tắt — vui lòng sử dụng công thức ISO 8559-1.'
              );
            }
          }
        } catch (err) {
          if (err instanceof AppError) throw err;
        }
      }

      const rawBody = await readMultipartBuffer(req);
      if (rawBody.length === 0) {
        throw new AppError(400, ErrorCode.VALIDATION_FAILED, 'Payload hình ảnh trống.');
      }

      const job = await enqueueAiMeasurementJob({
        userId: req.user?.sub ?? null,
        contentType,
        rawBody,
        ipAddress: req.ip || 'unknown',
      });

      sendSuccess(res, job, 202);
    } catch (err) {
      next(err);
    }
  },

  async getAnalyzeJobStatus(req: Request, res: Response, next: NextFunction) {
    try {
      const jobId = Array.isArray(req.params.jobId) ? req.params.jobId[0] : req.params.jobId;
      if (!jobId || !UUID_REGEX.test(jobId)) {
        throw new AppError(400, ErrorCode.VALIDATION_FAILED, 'Mã tác vụ AI không hợp lệ.');
      }

      const job = await getMeasurementJob(jobId);
      if (!job) {
        throw new AppError(404, ErrorCode.RESOURCE_NOT_FOUND, 'Không tìm thấy tác vụ xử lý 3D.');
      }

      if (job.userId && req.user?.role !== 'ADMIN' && req.user?.sub !== job.userId) {
        throw new AppError(403, ErrorCode.FORBIDDEN_INSUFFICIENT_PERMISSIONS, 'Bạn không có quyền truy cập kết quả đo này.');
      }

      sendSuccess(res, job);
    } catch (err) {
      next(err);
    }
  },

  async getAiWorkerInfo(_req: Request, res: Response, next: NextFunction) {
    try {
      const upstream = await fetch(`${env.AI_WORKER_URL}/api/v1/info`);
      const data = await upstream.json().catch(() => null);
      if (!upstream.ok || !data) {
        throw new AppError(503, ErrorCode.INTERNAL_SERVER_ERROR, 'AI Worker hiện không khả dụng.');
      }
      sendSuccess(res, data);
    } catch (err) {
      next(err);
    }
  },

  async tryOn2D(req: Request, res: Response, next: NextFunction) {
    let rawBody: Buffer | null = null;
    try {
      const contentType = req.headers['content-type'] || '';
      if (!contentType.includes('multipart/form-data')) {
        throw new AppError(400, ErrorCode.VALIDATION_FAILED, 'Yêu cầu tải lên ảnh dạng multipart/form-data.');
      }

      rawBody = await readMultipartBuffer(req);
      const controller = new AbortController();
      const timeoutMs = Number(process.env.AI_WORKER_TIMEOUT_MS || 180000);
      const timer = setTimeout(() => controller.abort(), timeoutMs);

      try {
        const upstream = await fetch(`${env.AI_WORKER_URL}/api/v1/try-on-2d`, {
          method: 'POST',
          headers: { 'content-type': contentType },
          body: new Uint8Array(rawBody),
          signal: controller.signal,
        });
        const payload: any = await upstream.json().catch(() => null);
        if (!upstream.ok || !payload?.result_data_url) {
          throw new AppError(
            upstream.status >= 400 && upstream.status < 600 ? upstream.status : 502,
            ErrorCode.INTERNAL_SERVER_ERROR,
            payload?.detail || 'AI Try-On 2D hiện đang bận. Vui lòng thử lại sau giây lát.'
          );
        }

        sendSuccess(res, {
          resultDataUrl: payload.result_data_url,
          provider: payload.provider || 'catvton',
          clothType: payload.cloth_type || 'upper',
          executionTimeMs: payload.execution_time_ms || 0,
        });
      } finally {
        clearTimeout(timer);
      }
    } catch (err) {
      next(err);
    } finally {
      if (rawBody) {
        rawBody.fill(0);
      }
    }
  },
};
