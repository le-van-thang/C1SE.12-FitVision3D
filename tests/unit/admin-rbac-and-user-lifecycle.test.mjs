/**
 * Comprehensive Admin RBAC & User Lifecycle Scenarios (Full-Project Audit)
 *
 * Covers:
 * - User status state machine (anti PENDING_VERIFY/PENDING_APPROVAL -> LOCKED -> ACTIVE bypass)
 * - Role escalation & demotion protection
 * - Admin Delete User RBAC & active-escrow protection
 * - Full-project route guard matrix across auth-service & commerce-service
 * - Frontend AdminPortal lock/unlock & delete UI safety
 */

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..', '..');

const read = (relPath) => fs.readFileSync(path.join(ROOT, relPath), 'utf8');

describe('Admin RBAC, User Lifecycle State Machine & Delete Guards', async () => {
  const rbac = await import('../../services/commerce-service/src/modules/admin/admin.rbac.ts');

  const adminId = '00000000-0000-4000-8000-000000000001';
  const otherAdmin = {
    id: '00000000-0000-4000-8000-000000000002',
    email: 'admin2@fitvision3d.com',
    role: 'ADMIN',
    status: 'ACTIVE',
  };
  const superAdmin = {
    id: '00000000-0000-4000-8000-000000000003',
    email: 'levanthang0166@gmail.com',
    role: 'USER', // Even if role were ever misconfigured, super admin email is protected
    status: 'ACTIVE',
  };

  it('SC-RBAC-01: blocks direct PENDING_VERIFY -> ACTIVE activation (prevents OTP verification bypass)', () => {
    const pendingUser = {
      id: '11111111-1111-4111-8111-111111111111',
      email: 'kazuto2005az@gmail.com',
      role: 'USER',
      status: 'PENDING_VERIFY',
      status_before_lock: null,
      last_login_at: null,
    };

    assert.throws(
      () => rbac.resolveNextUserStatusOnAdminUpdate(pendingUser, 'ACTIVE', adminId),
      (err) => err.statusCode === 400 && /PENDING_VERIFY/.test(err.message)
    );
  });

  it('SC-RBAC-02: blocks direct PENDING_APPROVAL -> ACTIVE activation (must use Store Approval workflow)', () => {
    const pendingShop = {
      id: '22222222-2222-4222-8222-222222222222',
      email: 'newshop@gmail.com',
      role: 'SHOP_OWNER',
      status: 'PENDING_APPROVAL',
      status_before_lock: null,
      last_login_at: null,
    };

    assert.throws(
      () => rbac.resolveNextUserStatusOnAdminUpdate(pendingShop, 'ACTIVE', adminId),
      (err) => err.statusCode === 400 && /PENDING_APPROVAL/.test(err.message)
    );
  });

  it('SC-RBAC-03: LOCK then UNLOCK on PENDING_VERIFY user restores PENDING_VERIFY (never escalates to ACTIVE)', () => {
    const pendingUser = {
      id: '11111111-1111-4111-8111-111111111111',
      email: 'kazuto2005az@gmail.com',
      role: 'USER',
      status: 'PENDING_VERIFY',
      status_before_lock: null,
      last_login_at: null,
    };

    const lockedStatus = rbac.resolveNextUserStatusOnAdminUpdate(pendingUser, 'LOCKED', adminId);
    assert.equal(lockedStatus, 'LOCKED');

    // Simulate DB after locking (status_before_lock captured 'PENDING_VERIFY')
    const afterLock = { ...pendingUser, status: 'LOCKED', status_before_lock: 'PENDING_VERIFY' };
    const unlockedStatus = rbac.resolveNextUserStatusOnAdminUpdate(afterLock, 'ACTIVE', adminId);
    assert.equal(unlockedStatus, 'PENDING_VERIFY');
  });

  it('SC-RBAC-04: LOCK then UNLOCK on PENDING_APPROVAL shop restores PENDING_APPROVAL', () => {
    const lockedShop = {
      id: '22222222-2222-4222-8222-222222222222',
      email: 'newshop@gmail.com',
      role: 'SHOP_OWNER',
      status: 'LOCKED',
      status_before_lock: 'PENDING_APPROVAL',
      last_login_at: null,
    };

    const unlockedStatus = rbac.resolveNextUserStatusOnAdminUpdate(lockedShop, 'ACTIVE', adminId);
    assert.equal(unlockedStatus, 'PENDING_APPROVAL');
  });

  it('SC-RBAC-05: legacy LOCKED USER without status_before_lock and never logged in restores to PENDING_VERIFY conservatively', () => {
    const legacyLockedUnverified = {
      id: '33333333-3333-4333-8333-333333333333',
      email: 'neververified@gmail.com',
      role: 'USER',
      status: 'LOCKED',
      status_before_lock: null,
      last_login_at: null,
    };

    const unlockedStatus = rbac.resolveNextUserStatusOnAdminUpdate(legacyLockedUnverified, 'ACTIVE', adminId);
    assert.equal(unlockedStatus, 'PENDING_VERIFY');
  });

  it('SC-RBAC-06: verified ACTIVE user LOCK then UNLOCK cleanly restores ACTIVE', () => {
    const activeUser = {
      id: '44444444-4444-4444-8444-444444444444',
      email: 'verified.buyer@gmail.com',
      role: 'USER',
      status: 'ACTIVE',
      status_before_lock: null,
      last_login_at: '2026-12-14T10:00:00.000Z',
    };

    assert.equal(rbac.resolveNextUserStatusOnAdminUpdate(activeUser, 'LOCKED', adminId), 'LOCKED');

    const afterLock = { ...activeUser, status: 'LOCKED', status_before_lock: 'ACTIVE' };
    assert.equal(rbac.resolveNextUserStatusOnAdminUpdate(afterLock, 'ACTIVE', adminId), 'ACTIVE');
  });

  it('SC-RBAC-07: blocks self-lock, locking other ADMINs/SuperAdmin, invalid statuses, and missing users', () => {
    assert.throws(
      () => rbac.resolveNextUserStatusOnAdminUpdate(null, 'LOCKED', adminId),
      (err) => err.statusCode === 404
    );
    assert.throws(
      () =>
        rbac.resolveNextUserStatusOnAdminUpdate(
          { id: adminId, email: 'me@fitvision3d.com', role: 'ADMIN', status: 'ACTIVE' },
          'LOCKED',
          adminId
        ),
      (err) => err.statusCode === 403
    );
    assert.throws(
      () => rbac.resolveNextUserStatusOnAdminUpdate(otherAdmin, 'LOCKED', adminId),
      (err) => err.statusCode === 403
    );
    assert.throws(
      () => rbac.resolveNextUserStatusOnAdminUpdate(superAdmin, 'BANNED', adminId),
      (err) => err.statusCode === 403
    );
    assert.throws(
      () =>
        rbac.resolveNextUserStatusOnAdminUpdate(
          { id: '5555', email: 'u@gmail.com', role: 'USER', status: 'ACTIVE' },
          'SUPER_ACTIVE',
          adminId
        ),
      (err) => err.statusCode === 400
    );
  });

  it('SC-RBAC-08 & 09 & 10: blocks ADMIN escalation, blocks promoting unverified/locked users to SHOP_OWNER, allows ACTIVE USER <-> SHOP_OWNER', () => {
    const activeUser = { id: 'u1', email: 'buyer@gmail.com', role: 'USER', status: 'ACTIVE' };
    const pendingUser = { id: 'u2', email: 'pending@gmail.com', role: 'USER', status: 'PENDING_VERIFY' };
    const lockedUser = { id: 'u3', email: 'locked@gmail.com', role: 'USER', status: 'LOCKED' };
    const shopOwner = { id: 's1', email: 'shop@gmail.com', role: 'SHOP_OWNER', status: 'ACTIVE' };

    // Cannot escalate anyone to ADMIN
    assert.throws(
      () => rbac.assertAdminCanModifyUserRole(activeUser, 'ADMIN', adminId),
      (err) => err.statusCode === 403
    );
    // Cannot demote or touch other ADMIN
    assert.throws(
      () => rbac.assertAdminCanModifyUserRole(otherAdmin, 'USER', adminId),
      (err) => err.statusCode === 403
    );
    // Cannot promote PENDING_VERIFY or LOCKED to SHOP_OWNER
    assert.throws(
      () => rbac.assertAdminCanModifyUserRole(pendingUser, 'SHOP_OWNER', adminId),
      (err) => err.statusCode === 400
    );
    assert.throws(
      () => rbac.assertAdminCanModifyUserRole(lockedUser, 'SHOP_OWNER', adminId),
      (err) => err.statusCode === 400
    );
    // Cannot PROMOTE_CURRENT unverified/locked user in Shop Provisioning
    assert.throws(
      () => rbac.assertAdminCanProvisionShop(pendingUser, 'PROMOTE_CURRENT', adminId),
      (err) => err.statusCode === 400
    );
    assert.throws(
      () => rbac.assertAdminCanProvisionShop(lockedUser, 'PROMOTE_CURRENT', adminId),
      (err) => err.statusCode === 400
    );
    // SEPARATE_ACCOUNT provisioning is still allowed for any existing user
    assert.doesNotThrow(() => rbac.assertAdminCanProvisionShop(pendingUser, 'SEPARATE_ACCOUNT', adminId));
    // Valid ACTIVE USER <-> SHOP_OWNER transitions pass
    assert.doesNotThrow(() => rbac.assertAdminCanModifyUserRole(activeUser, 'SHOP_OWNER', adminId));
    assert.doesNotThrow(() => rbac.assertAdminCanModifyUserRole(shopOwner, 'USER', adminId));
  });

  it('SC-RBAC-11: assertAdminCanDeleteUser blocks self-delete and ADMIN/SuperAdmin delete, allows deleting USER/SHOP_OWNER', () => {
    assert.throws(
      () => rbac.assertAdminCanDeleteUser(null, adminId),
      (err) => err.statusCode === 404
    );
    assert.throws(
      () =>
        rbac.assertAdminCanDeleteUser(
          { id: adminId, email: 'self@fitvision3d.com', role: 'ADMIN', status: 'ACTIVE' },
          adminId
        ),
      (err) => err.statusCode === 403
    );
    assert.throws(
      () => rbac.assertAdminCanDeleteUser(otherAdmin, adminId),
      (err) => err.statusCode === 403
    );
    assert.throws(
      () => rbac.assertAdminCanDeleteUser(superAdmin, adminId),
      (err) => err.statusCode === 403
    );

    assert.doesNotThrow(() =>
      rbac.assertAdminCanDeleteUser(
        { id: 'u-pending', email: 'spam@gmail.com', role: 'USER', status: 'PENDING_VERIFY' },
        adminId
      )
    );
    assert.doesNotThrow(() =>
      rbac.assertAdminCanDeleteUser(
        { id: 's-idle', email: 'idle.shop@gmail.com', role: 'SHOP_OWNER', status: 'LOCKED' },
        adminId
      )
    );
  });

  it('SC-RBAC-12: backend revokes refresh tokens on lock/role-change/delete and protects active shop escrow orders before deleting SHOP_OWNER', () => {
    const authInternal = read('services/auth-service/src/modules/auth/auth.internal.routes.ts');
    const adminSvc = read('services/commerce-service/src/modules/admin/admin.service.ts');
    const migration = read('database/migrations/20261215_auth_user_status_before_lock.sql');

    assert.match(migration, /ADD COLUMN IF NOT EXISTS status_before_lock/);
    assert.match(authInternal, /SET status_before_lock = CASE/);
    assert.match(authInternal, /authInternalRouter\.delete\('\/users\/:id'/);
    // Refresh tokens revoked in status lock, role change, and delete handlers
    const revokeMatches = authInternal.match(/UPDATE refresh_tokens SET is_revoked = TRUE/g) || [];
    assert.ok(revokeMatches.length >= 3, `Expected >=3 refresh token revocations, found ${revokeMatches.length}`);

    assert.match(adminSvc, /resolveNextUserStatusOnAdminUpdate\(target, status, adminUserId\)/);
    assert.match(adminSvc, /assertAdminCanDeleteUser\(target, adminUserId\)/);
    assert.match(adminSvc, /COALESCE\(o\.payout_status, 'PENDING_DELIVERY'\) NOT IN \('PAID_OUT', 'EXCLUDED'\)/);
    assert.doesNotMatch(adminSvc, /o\.payout_status IN \('READY', 'PROCESSING', 'ESCROW_HOLD'\)/);
    assert.match(adminSvc, /UPDATE products\s+SET is_hidden = TRUE/);
    assert.match(adminSvc, /UPDATE shops\s+SET status = 'SUSPENDED'/);
    assert.match(adminSvc, /actionType: 'USER_DELETED'/);
  });

  it('SC-RBAC-13: every Admin route across admin.routes.ts, commerce.routes.ts, and auth.routes.ts enforces requireAuth + requireRole(ADMIN)', () => {
    const adminRoutes = read('services/commerce-service/src/modules/admin/admin.routes.ts');
    const commerceRoutes = read('services/commerce-service/src/modules/commerce/commerce.routes.ts');
    const authRoutes = read('services/auth-service/src/modules/auth/auth.routes.ts');
    const authInternal = read('services/auth-service/src/modules/auth/auth.internal.routes.ts');

    // Delete user route registered with ADMIN guard
    assert.match(adminRoutes, /adminRouter\.delete\('\/users\/:id',\s*requireAuth,\s*requireRole\('ADMIN'\),\s*adminController\.deleteUser\)/);

    // Every route containing '/admin/' in commerce.routes.ts must include requireRole('ADMIN')
    const commerceAdminLines = commerceRoutes
      .split(/\r?\n/)
      .filter((line) => line.includes("'/admin/") && line.includes('commerceRouter.'));
    assert.ok(commerceAdminLines.length >= 10, 'Expected >=10 admin routes in commerce.routes.ts');
    for (const line of commerceAdminLines) {
      assert.match(line, /requireAuth/, `Missing requireAuth on: ${line}`);
      assert.match(line, /requireRole\('ADMIN'\)/, `Missing requireRole('ADMIN') on: ${line}`);
    }

    // Every route containing '/admin' in auth.routes.ts must include requireRole('ADMIN')
    const authAdminLines = authRoutes
      .split(/\r?\n/)
      .filter((line) => line.includes("'/admin") && line.includes('authRouter.'));
    assert.ok(authAdminLines.length >= 3, 'Expected >=3 admin routes in auth.routes.ts');
    for (const line of authAdminLines) {
      assert.match(line, /requireAuth/, `Missing requireAuth on: ${line}`);
      assert.match(line, /requireRole\('ADMIN'\)/, `Missing requireRole('ADMIN') on: ${line}`);
    }

    // Internal router must enforce requireInternalServiceKey
    assert.match(authInternal, /authInternalRouter\.use\(requireInternalServiceKey\)/);
  });

  it('SC-RBAC-14: AdminPortal never toggles PENDING_VERIFY to ACTIVE and exposes Delete User button + confirmation modal', () => {
    const adminPortal = read('apps/web/src/pages/AdminPortal.tsx');
    const adminApi = read('apps/web/src/services/adminApi.ts');

    assert.doesNotMatch(adminPortal, /const newStatus = user\.status === 'ACTIVE' \? 'LOCKED' : 'ACTIVE'/);
    assert.match(adminPortal, /const isCurrentlyLocked = user\.status === 'LOCKED' \|\| user\.status === 'BANNED'/);
    assert.match(adminPortal, /setDeleteUserTarget\(user\)/);
    assert.match(adminPortal, /handleConfirmDeleteUser/);
    assert.match(adminPortal, /Xác Nhận Xóa Tài Khoản Người Dùng/);
    assert.match(adminApi, /async deleteUser\(userId: string\)/);
  });
});
