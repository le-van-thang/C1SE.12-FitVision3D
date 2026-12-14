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
  status_before_lock?: string | null;
  last_login_at?: Date | string | null;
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
 * Resolves the safe, effective target status when an Admin updates a user's status.
 *
 * Security invariants enforced:
 * 1. NEVER allow direct PENDING_VERIFY -> ACTIVE (bypasses OTP email verification).
 * 2. NEVER allow direct PENDING_APPROVAL -> ACTIVE (bypasses Store Approval workflow).
 * 3. When unlocking (LOCKED/BANNED -> ACTIVE), restore `status_before_lock` if it was
 *    PENDING_VERIFY or PENDING_APPROVAL so LOCK -> UNLOCK cannot escalate unverified users to ACTIVE.
 * 4. Legacy locked USER accounts with no `status_before_lock` and no `last_login_at` restore to
 *    PENDING_VERIFY conservatively rather than ACTIVE.
 */
export function resolveNextUserStatusOnAdminUpdate(
  target: AdminRbacTargetUser | null | undefined,
  requestedStatus: string,
  actorAdminId?: string
): 'ACTIVE' | 'LOCKED' | 'BANNED' | 'PENDING_VERIFY' | 'PENDING_APPROVAL' {
  assertAdminCanModifyUserStatus(target, requestedStatus, actorAdminId);

  const currentStatus = String(target!.status || '').trim().toUpperCase();
  const nextStatus = String(requestedStatus || '').trim().toUpperCase();

  if (currentStatus === 'PENDING_VERIFY' && nextStatus === 'ACTIVE') {
    throw new AppError(
      400,
      ErrorCode.VALIDATION_FAILED,
      'Không thể kích hoạt thủ công tài khoản đang chờ xác thực Email (PENDING_VERIFY). Người dùng phải tự xác thực mã OTP hoặc Admin chỉ có thể Khóa / Xóa tài khoản.'
    );
  }

  if (currentStatus === 'PENDING_APPROVAL' && nextStatus === 'ACTIVE') {
    throw new AppError(
      400,
      ErrorCode.VALIDATION_FAILED,
      'Tài khoản đang chờ duyệt gian hàng (PENDING_APPROVAL) phải được phê duyệt qua mục Quản lý Gian hàng, không thể bật ACTIVE trực tiếp.'
    );
  }

  if ((currentStatus === 'LOCKED' || currentStatus === 'BANNED') && nextStatus === 'ACTIVE') {
    const preLock = String(target!.status_before_lock || '').trim().toUpperCase();
    if (preLock === 'PENDING_VERIFY' || preLock === 'PENDING_APPROVAL') {
      return preLock;
    }
    if (!preLock && target!.last_login_at == null && String(target!.role || '').toUpperCase() === 'USER') {
      return 'PENDING_VERIFY';
    }
    return 'ACTIVE';
  }

  return nextStatus as 'ACTIVE' | 'LOCKED' | 'BANNED' | 'PENDING_VERIFY' | 'PENDING_APPROVAL';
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

  if (normalizedRole === 'ADMIN') {
    throw new AppError(
      403,
      ErrorCode.FORBIDDEN_INSUFFICIENT_PERMISSIONS,
      'Không được phép cấp quyền Quản trị viên (ADMIN) qua API đổi vai trò người dùng.'
    );
  }

  const currentStatus = String(target.status || '').trim().toUpperCase();
  if (
    normalizedRole === 'SHOP_OWNER' &&
    currentStatus &&
    currentStatus !== 'ACTIVE'
  ) {
    throw new AppError(
      400,
      ErrorCode.VALIDATION_FAILED,
      'Chỉ có thể cấp vai trò Chủ Gian Hàng cho tài khoản đã xác thực và đang hoạt động (ACTIVE).'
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

  const currentStatus = String(target.status || '').trim().toUpperCase();
  if (currentStatus && currentStatus !== 'ACTIVE') {
    throw new AppError(
      400,
      ErrorCode.VALIDATION_FAILED,
      'Không thể nâng cấp tài khoản chưa xác thực Email hoặc đang bị khóa thành Chủ Gian Hàng. Hãy tạo tài khoản Shop riêng hoặc yêu cầu người dùng xác thực trước.'
    );
  }
}

/**
 * Prevents:
 * 1. Deleting a non-existent user (404).
 * 2. An Admin from deleting their own account (403).
 * 3. Any Admin from deleting another ADMIN or Super Admin account (403).
 */
export function assertAdminCanDeleteUser(
  target: AdminRbacTargetUser | null | undefined,
  actorAdminId?: string
): void {
  if (!target) {
    throw new AppError(404, ErrorCode.RESOURCE_NOT_FOUND, 'Không tìm thấy người dùng cần xóa.');
  }

  if (actorAdminId && actorAdminId !== 'system' && target.id === actorAdminId) {
    throw new AppError(
      403,
      ErrorCode.FORBIDDEN_INSUFFICIENT_PERMISSIONS,
      'Không thể tự xóa tài khoản Quản trị viên của chính mình.'
    );
  }

  if (isProtectedAdminAccount(target)) {
    throw new AppError(
      403,
      ErrorCode.FORBIDDEN_INSUFFICIENT_PERMISSIONS,
      'Không thể xóa tài khoản Quản trị viên (ADMIN).'
    );
  }
}
