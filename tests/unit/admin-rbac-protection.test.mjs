import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  assertAdminCanModifyUserRole,
  assertAdminCanModifyUserStatus,
  assertAdminCanProvisionShop,
  isProtectedAdminAccount,
  isSuperAdminEmail,
} from '../../services/commerce-service/src/modules/admin/admin.rbac.ts';

const ROOT = process.cwd();
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

const SUPER_ADMIN_THANG = {
  id: '11111111-1111-4111-8111-111111111111',
  email: 'levanthang0166@gmail.com',
  role: 'ADMIN',
  status: 'ACTIVE',
};

const SEEDED_ADMIN = {
  id: '22222222-2222-4222-8222-222222222222',
  email: 'admin@fitvision3d.com',
  role: 'ADMIN',
  status: 'ACTIVE',
};

const OTHER_ADMIN = {
  id: '33333333-3333-4333-8333-333333333333',
  email: 'ops.admin@fitvision3d.com',
  role: 'ADMIN',
  status: 'ACTIVE',
};

const CUSTOMER_USER = {
  id: '44444444-4444-4444-8444-444444444444',
  email: 'customer@fitvision3d.com',
  role: 'USER',
  status: 'ACTIVE',
};

const SHOP_OWNER_USER = {
  id: '55555555-5555-4555-8555-555555555555',
  email: 'shop@fitvision3d.com',
  role: 'SHOP_OWNER',
  status: 'ACTIVE',
};

describe('Admin RBAC Protection — Prevent Self-Lock, Peer-Admin Lock & Admin Demotion', () => {
  it('TC-RBAC-ADMIN-01: blocks any Admin from locking, banning, or mutating status of their own account', () => {
    for (const admin of [SUPER_ADMIN_THANG, SEEDED_ADMIN, OTHER_ADMIN]) {
      for (const nextStatus of ['LOCKED', 'BANNED', 'ACTIVE', 'PENDING_VERIFY']) {
        assert.throws(
          () => assertAdminCanModifyUserStatus(admin, nextStatus, admin.id),
          (err) => err?.statusCode === 403 && err?.code === 'FORBIDDEN_INSUFFICIENT_PERMISSIONS',
          `Expected 403 when ${admin.email} tries to set own status to ${nextStatus}`
        );
      }
    }
  });

  it('TC-RBAC-ADMIN-02: blocks any Admin (including Super Admin) from locking or banning another ADMIN account', () => {
    const pairs = [
      [SUPER_ADMIN_THANG, SEEDED_ADMIN],
      [SUPER_ADMIN_THANG, OTHER_ADMIN],
      [SEEDED_ADMIN, SUPER_ADMIN_THANG],
      [SEEDED_ADMIN, OTHER_ADMIN],
      [OTHER_ADMIN, SEEDED_ADMIN],
      [OTHER_ADMIN, SUPER_ADMIN_THANG],
    ];

    for (const [actor, target] of pairs) {
      for (const nextStatus of ['LOCKED', 'BANNED', 'ACTIVE']) {
        assert.throws(
          () => assertAdminCanModifyUserStatus(target, nextStatus, actor.id),
          (err) => err?.statusCode === 403 && err?.code === 'FORBIDDEN_INSUFFICIENT_PERMISSIONS',
          `Expected 403 when ${actor.email} tries to set ${target.email} status to ${nextStatus}`
        );
      }
    }

    // Case-insensitive email protection check
    assert.equal(isSuperAdminEmail('  LeVanThang0166@GMAIL.COM  '), true);
    assert.equal(isSuperAdminEmail('ADMIN@FITVISION3D.COM'), true);
    assert.equal(isProtectedAdminAccount({ email: 'ADMIN@FITVISION3D.COM', role: 'USER' }), true);
    assert.equal(isProtectedAdminAccount(OTHER_ADMIN), true);
    assert.equal(isProtectedAdminAccount(CUSTOMER_USER), false);
    assert.equal(isProtectedAdminAccount(SHOP_OWNER_USER), false);
  });

  it('TC-RBAC-ADMIN-03: blocks any Admin from changing their own role or demoting another ADMIN account', () => {
    for (const admin of [SUPER_ADMIN_THANG, SEEDED_ADMIN, OTHER_ADMIN]) {
      assert.throws(
        () => assertAdminCanModifyUserRole(admin, 'USER', admin.id),
        (err) => err?.statusCode === 403 && err?.code === 'FORBIDDEN_INSUFFICIENT_PERMISSIONS'
      );
    }

    assert.throws(
      () => assertAdminCanModifyUserRole(SEEDED_ADMIN, 'USER', SUPER_ADMIN_THANG.id),
      (err) => err?.statusCode === 403 && err?.code === 'FORBIDDEN_INSUFFICIENT_PERMISSIONS'
    );
    assert.throws(
      () => assertAdminCanModifyUserRole(OTHER_ADMIN, 'SHOP_OWNER', SEEDED_ADMIN.id),
      (err) => err?.statusCode === 403 && err?.code === 'FORBIDDEN_INSUFFICIENT_PERMISSIONS'
    );
    assert.throws(
      () => assertAdminCanModifyUserRole(SUPER_ADMIN_THANG, 'USER', OTHER_ADMIN.id),
      (err) => err?.statusCode === 403 && err?.code === 'FORBIDDEN_INSUFFICIENT_PERMISSIONS'
    );
  });

  it('TC-RBAC-ADMIN-04: blocks PROMOTE_CURRENT shop provisioning on ADMIN/self while allowing SEPARATE_ACCOUNT and normal users', () => {
    assert.throws(
      () => assertAdminCanProvisionShop(SEEDED_ADMIN, 'PROMOTE_CURRENT', SEEDED_ADMIN.id),
      (err) => err?.statusCode === 403 && err?.code === 'FORBIDDEN_INSUFFICIENT_PERMISSIONS'
    );
    assert.throws(
      () => assertAdminCanProvisionShop(OTHER_ADMIN, 'PROMOTE_CURRENT', SUPER_ADMIN_THANG.id),
      (err) => err?.statusCode === 403 && err?.code === 'FORBIDDEN_INSUFFICIENT_PERMISSIONS'
    );

    // SEPARATE_ACCOUNT does not demote the admin's own role
    assert.doesNotThrow(() =>
      assertAdminCanProvisionShop(SEEDED_ADMIN, 'SEPARATE_ACCOUNT', SUPER_ADMIN_THANG.id)
    );
    // Normal USER can be promoted to SHOP_OWNER
    assert.doesNotThrow(() =>
      assertAdminCanProvisionShop(CUSTOMER_USER, 'PROMOTE_CURRENT', SEEDED_ADMIN.id)
    );
  });

  it('TC-RBAC-ADMIN-05: still allows Admin to lock, unlock, and update role of USER and SHOP_OWNER accounts', () => {
    assert.doesNotThrow(() => assertAdminCanModifyUserStatus(CUSTOMER_USER, 'LOCKED', SEEDED_ADMIN.id));
    assert.doesNotThrow(() => assertAdminCanModifyUserStatus(CUSTOMER_USER, 'ACTIVE', SEEDED_ADMIN.id));
    assert.doesNotThrow(() => assertAdminCanModifyUserStatus(SHOP_OWNER_USER, 'LOCKED', SUPER_ADMIN_THANG.id));
    assert.doesNotThrow(() => assertAdminCanModifyUserRole(CUSTOMER_USER, 'SHOP_OWNER', SEEDED_ADMIN.id));
    assert.doesNotThrow(() => assertAdminCanModifyUserRole(SHOP_OWNER_USER, 'USER', SUPER_ADMIN_THANG.id));
  });

  it('TC-RBAC-ADMIN-06: returns 404 for unknown user and 400 for invalid status or role', () => {
    assert.throws(
      () => assertAdminCanModifyUserStatus(null, 'LOCKED', SEEDED_ADMIN.id),
      (err) => err?.statusCode === 404 && err?.code === 'RESOURCE_NOT_FOUND'
    );
    assert.throws(
      () => assertAdminCanModifyUserRole(undefined, 'USER', SEEDED_ADMIN.id),
      (err) => err?.statusCode === 404 && err?.code === 'RESOURCE_NOT_FOUND'
    );
    assert.throws(
      () => assertAdminCanModifyUserStatus(CUSTOMER_USER, 'DELETED', SEEDED_ADMIN.id),
      (err) => err?.statusCode === 400 && err?.code === 'VALIDATION_FAILED'
    );
    assert.throws(
      () => assertAdminCanModifyUserRole(CUSTOMER_USER, 'ROOT', SEEDED_ADMIN.id),
      (err) => err?.statusCode === 400 && err?.code === 'VALIDATION_FAILED'
    );
  });

  it('TC-RBAC-ADMIN-07: backend service/repository and AdminPortal UI are wired to protect all ADMIN and self accounts', () => {
    const adminServiceSrc = read('services/commerce-service/src/modules/admin/admin.service.ts');
    const adminRepoSrc = read('services/commerce-service/src/modules/admin/admin.repository.ts');
    const adminPortalSrc = read('apps/web/src/pages/AdminPortal.tsx');

    assert.match(adminServiceSrc, /assertAdminCanModifyUserStatus\(target,\s*normalizedStatus,\s*adminUserId\)/);
    assert.match(adminServiceSrc, /assertAdminCanModifyUserRole\(target,\s*normalizedRole,\s*adminUserId\)/);
    assert.match(adminRepoSrc, /assertAdminCanProvisionShop\(targetUser,\s*mode,\s*adminUserId\)/);

    assert.match(adminPortalSrc, /user\.role === 'ADMIN'/);
    assert.match(adminPortalSrc, /user\.id === currentUser\?\.id/);
    assert.match(adminPortalSrc, /if \(isProtectedAdminUser\(user\)\)/);
    assert.match(adminPortalSrc, /\{!isProtectedAccount \?/);
  });
});
