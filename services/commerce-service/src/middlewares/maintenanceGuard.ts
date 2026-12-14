import type { NextFunction, Request, Response } from 'express';
import { AppError, ErrorCode, verifyAccessToken } from '@fitvision3d/service-kit';
import { query } from '../config/database.js';

interface MaintenanceSnapshot {
  maintenanceMode: boolean;
  messageVi: string;
  fetchedAt: number;
}

const CACHE_TTL_MS = 5_000;
let cachedSnapshot: MaintenanceSnapshot | null = null;

export function invalidateMaintenanceCache(): void {
  cachedSnapshot = null;
}

async function getMaintenanceSnapshot(): Promise<MaintenanceSnapshot> {
  const now = Date.now();
  if (cachedSnapshot && now - cachedSnapshot.fetchedAt < CACHE_TTL_MS) {
    return cachedSnapshot;
  }
  try {
    const rows = await query<{ maintenance_mode: boolean; maintenance_message_vi: string }>(
      `SELECT COALESCE(maintenance_mode, FALSE) AS maintenance_mode,
              COALESCE(maintenance_message_vi, 'Hệ thống đang bảo trì định kỳ. Vui lòng thử lại sau ít phút.') AS maintenance_message_vi
       FROM platform_settings
       WHERE id = 'default'
       LIMIT 1`
    );
    cachedSnapshot = {
      maintenanceMode: Boolean(rows[0]?.maintenance_mode),
      messageVi:
        rows[0]?.maintenance_message_vi ||
        'Hệ thống FitVision 3D đang nâng cấp định kỳ để phục vụ bạn tốt hơn. Vui lòng quay lại sau ít phút!',
      fetchedAt: now,
    };
  } catch {
    cachedSnapshot = {
      maintenanceMode: false,
      messageVi: 'Hệ thống đang bảo trì định kỳ.',
      fetchedAt: now,
    };
  }
  return cachedSnapshot;
}

/**
 * Pure helper for unit testing maintenance-mode bypass protection.
 */
export function shouldBlockForMaintenance(input: {
  maintenanceMode: boolean;
  method: string;
  path: string;
  actorRole?: string | null;
}): boolean {
  if (!input.maintenanceMode) return false;
  const method = String(input.method || 'GET').toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') return false;
  const cleanPath = String(input.path || '');
  if (cleanPath.startsWith('/admin') || cleanPath.startsWith('/paypal/webhook')) return false;
  if (String(input.actorRole || '').toUpperCase() === 'ADMIN') return false;
  return true;
}

export async function enforceMaintenanceMode(req: Request, _res: Response, next: NextFunction): Promise<void> {
  try {
    const method = String(req.method || 'GET').toUpperCase();
    if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') {
      return next();
    }
    const reqPath = req.path || '';
    if (reqPath.startsWith('/admin') || reqPath.startsWith('/paypal/webhook')) {
      return next();
    }

    let role: string | null = (req as any).user?.role || null;
    if (!role) {
      const authHeader = req.headers.authorization;
      if (authHeader && authHeader.startsWith('Bearer ')) {
        try {
          const decoded = verifyAccessToken(authHeader.split(' ')[1]);
          role = decoded?.role || null;
        } catch {
          // ignore invalid token here; downstream requireAuth will handle it
        }
      }
    }

    const snap = await getMaintenanceSnapshot();
    if (shouldBlockForMaintenance({ maintenanceMode: snap.maintenanceMode, method, path: reqPath, actorRole: role })) {
      return next(new AppError(503, ErrorCode.INTERNAL_SERVER_ERROR, snap.messageVi));
    }
    next();
  } catch {
    next();
  }
}
