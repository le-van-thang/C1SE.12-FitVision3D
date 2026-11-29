import { createRequireAuth, requireRole } from '@fitvision3d/service-kit';
import { authInternalClient } from '../services/internalClients.js';

const STATUS_CACHE_TTL_MS = 15_000;
const userStatusCache = new Map<string, { status: string; expiresAt: number }>();

/**
 * Enforces live account status (LOCKED/BANNED) across commerce-service routes
 * using a short 15s TTL cache over internal auth lookup.
 */
export const requireAuth = createRequireAuth(async (userId: string) => {
  const now = Date.now();
  const cached = userStatusCache.get(userId);
  if (cached && cached.expiresAt > now && cached.status === 'ACTIVE') {
    return cached.status;
  }
  const info = await authInternalClient.getUserAuthInfo(userId);
  if (info?.status) {
    userStatusCache.set(userId, { status: info.status, expiresAt: now + STATUS_CACHE_TTL_MS });
  }
  return info?.status;
});

export { requireRole };

