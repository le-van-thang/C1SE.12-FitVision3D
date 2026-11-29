import { createRequireAuth, requireRole } from '@fitvision3d/service-kit';
import { authRepository } from '../modules/auth/auth.repository.js';

export const requireAuth = createRequireAuth(async (userId: string) => {
  const user = await authRepository.findUserById(userId);
  return user?.status;
});

export { requireRole };
