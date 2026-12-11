import { AppError, ErrorCode } from '@fitvision3d/service-kit';

export const PROTECTED_SUPER_ADMIN_EMAILS = new Set([
  'levanthang0166@gmail.com',
  'admin@fitvision3d.com',
]);

export const VALID_ADMIN_USER_STATUSES = new Set([
  'ACTIVE',
  'LOCKED',
  'BANNED',
  'PENDING_VERIFY',
  'PENDING_APPROVAL',
]);

export const VALID_ADMIN_USER_ROLES = new Set(['USER', 'SHOP_OWNER', 'ADMIN']);

export interface AdminRbacTargetUser {
  id: string;
  email: string;
  role: string;
  status?: string;
}

export function isSuperAdminEmail(email?: string | null): boolean {
  return PROTECTED_SUPER_ADMIN_EMAILS.has(String(email || '').trim().toLowerCase());
}

export function isProtectedAdminAccount(target?: Pick<AdminRbacTargetUser, 'email' | 'role'> | null): boolean {
  if (!target) return false;
  return String(target.role || '').toUpperCase() === 'ADMIN' || isSuperAdminEmail(target.email);
}

/**
 * Prevents:
 * 1. An Admin from locking, banning, or mutating the status of their own account.
 * 2. Any Admin from locking, banning, or mutating the status of another ADMIN account.
 * 3. Invalid status values.
 */
export function assertAdminCanModifyUserStatus(
  target: AdminRbacTargetUser | null | undefined,
  status: string,
  actorAdminId?: string
): void {
  if (!target) {
    throw new AppError(404, ErrorCode.RESOURCE_NOT_FOUND, 'Không tìm thấy người dùng.');
  }

  const normalizedStatus = String(status || '').trim().toUpperCase();
  if (!VALID_ADMIN_USER_STATUSES.has(normalizedStatus)) {
    throw new AppError(400, ErrorCode.VALIDATION_FAILED, 'Trạng thái tài khoản không hợp lệ.');
  }

  if (actorAdminId && actorAdminId !== 'system' && target.id === actorAdminId) {
    throw new AppError(
      403,
      ErrorCode.FORBIDDEN_INSUFFICIENT_PERMISSIONS,
      'Không thể tự khóa hoặc thay đổi trạng thái tài khoản của chính mình.'
    );
  }

  if (isProtectedAdminAccount(target)) {
    throw new AppError(
      403,
      ErrorCode.FORBIDDEN_INSUFFICIENT_PERMISSIONS,
      'Không thể khóa hoặc thay đổi trạng thái tài khoản Quản trị viên (ADMIN).'
    );
  }
}

/**
 * Prevents:
 * 1. An Admin from mutating their own role.
 * 2. Any Admin from demoting or mutating the role of another ADMIN account.
 * 3. Invalid role values.
 */
export function assertAdminCanModifyUserRole(
  target: AdminRbacTargetUser | null | undefined,
  nextRole: string,
  actorAdminId?: string
): void {
  if (!target) {
    throw new AppError(404, ErrorCode.RESOURCE_NOT_FOUND, 'Không tìm thấy người dùng.');
  }

  const normalizedRole = String(nextRole || '').trim().toUpperCase();
  if (!VALID_ADMIN_USER_ROLES.has(normalizedRole)) {
    throw new AppError(400, ErrorCode.VALIDATION_FAILED, 'Vai trò tài khoản không hợp lệ.');
  }

  if (actorAdminId && actorAdminId !== 'system' && target.id === actorAdminId) {
    throw new AppError(
      403,
      ErrorCode.FORBIDDEN_INSUFFICIENT_PERMISSIONS,
      'Không thể tự thay đổi vai trò tài khoản của chính mình.'
    );
  }

  if (isProtectedAdminAccount(target)) {
    throw new AppError(
      403,
      ErrorCode.FORBIDDEN_INSUFFICIENT_PERMISSIONS,
      'Không thể thay đổi vai trò tài khoản Quản trị viên (ADMIN).'
    );
  }
}

/**
 * Prevents an Admin from demoting themselves or another ADMIN via PROMOTE_CURRENT shop provisioning.
 */
export function assertAdminCanProvisionShop(
  target: AdminRbacTargetUser | null | undefined,
  mode: 'SEPARATE_ACCOUNT' | 'PROMOTE_CURRENT',
  actorAdminId?: string
): void {
  if (!target) {
    throw new AppError(404, ErrorCode.RESOURCE_NOT_FOUND, 'Không tìm thấy người dùng mục tiêu.');
  }

  if (mode !== 'PROMOTE_CURRENT') {
    return;
  }

  if (actorAdminId && actorAdminId !== 'system' && target.id === actorAdminId) {
    throw new AppError(
      403,
      ErrorCode.FORBIDDEN_INSUFFICIENT_PERMISSIONS,
      'Không thể tự chuyển đổi tài khoản Quản trị viên của chính mình sang Chủ Shop.'
    );
  }

  if (isProtectedAdminAccount(target)) {
    throw new AppError(
      403,
      ErrorCode.FORBIDDEN_INSUFFICIENT_PERMISSIONS,
      'Không thể chuyển đổi tài khoản Quản trị viên (ADMIN) sang Chủ Shop.'
    );
  }
}
