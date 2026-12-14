/**
 * Comprehensive Unit Tests & Scenarios for:
 * 1. OTP Delivery Reliability across Register / Resend / Forgot / Admin 2FA
 * 2. Ephemeral Pending Registration Buffer (15-min TTL — zero DB pollution before OTP verification)
 * 3. Google OAuth Isolation from unverified/abandoned registrations
 * 4. Exact VND Revenue Reporting (no rounding) & Transparent Platform GMV Breakdown
 */

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '../..');
const read = (relPath) => fs.readFileSync(path.join(ROOT, relPath), 'utf8');

describe('OTP Delivery, Pending Registration TTL, Google Isolation & Exact Revenue Audit', () => {
  it('TC-OTP-01: registerUser sends OTP email BEFORE saving anything and throws 503 on SMTP failure (zero DB pollution)', () => {
    const authSvc = read('services/auth-service/src/modules/auth/auth.service.ts');
    const regUserSlice = authSvc.slice(authSvc.indexOf('async registerUser('), authSvc.indexOf('async registerShop('));

    const sendIdx = regUserSlice.indexOf('emailService.sendActivationEmail(');
    const savePendingIdx = regUserSlice.indexOf('authRepository.savePendingRegistration(');
    assert.ok(sendIdx > 0, 'registerUser must call emailService.sendActivationEmail');
    assert.ok(savePendingIdx > sendIdx, 'registerUser must send OTP email BEFORE saving pending registration');
    assert.match(regUserSlice, /if \(!emailSent\)\s*\{\s*throw new AppError\(\s*503,/);
    // Must NEVER write directly to auth.users during registerUser (only after verifyEmail succeeds)
    assert.doesNotMatch(regUserSlice, /authRepository\.createUser\(/);
    assert.match(regUserSlice, /REGISTRATION_TTL_MS = 15 \* 60 \* 1000/);
  });

  it('TC-OTP-02: registerUser and registerShop detect existing Google OAuth accounts and return 409 AUTH_EMAIL_ALREADY_EXISTS', () => {
    const authSvc = read('services/auth-service/src/modules/auth/auth.service.ts');
    const regUserSlice = authSvc.slice(authSvc.indexOf('async registerUser('), authSvc.indexOf('async registerShop('));
    const regShopSlice = authSvc.slice(authSvc.indexOf('async registerShop('), authSvc.indexOf('async login('));

    assert.match(regUserSlice, /isGoogleOAuthHash\(existing\.password_hash\)/);
    assert.match(regUserSlice, /Email này đã được kích hoạt trong hệ thống qua Google/);
    assert.match(regUserSlice, /ErrorCode\.AUTH_EMAIL_ALREADY_EXISTS/);

    assert.match(regShopSlice, /isGoogleOAuthHash\(existing\.password_hash\)/);
    assert.match(regShopSlice, /Email này đã được sử dụng cho tài khoản Google/);
    assert.match(regShopSlice, /ErrorCode\.AUTH_EMAIL_ALREADY_EXISTS/);
  });

  it('TC-OTP-03: verifyEmail checks canonical Gmail uniqueness, throws 409 on alias/status conflict, creates ACTIVE user ONLY after OTP verify, and cleans up pending registration', () => {
    const authSvc = read('services/auth-service/src/modules/auth/auth.service.ts');
    const verifySlice = authSvc.slice(authSvc.indexOf('async verifyEmail('), authSvc.indexOf('async resendVerification('));

    assert.match(verifySlice, /authRepository\.findPendingRegistration\(cleanEmail\)/);
    assert.match(verifySlice, /emailService\.verifyOtp\(cleanEmail, dto\.otp \|\| '', 'VERIFY'\)/);
    assert.match(verifySlice, /authRepository\.findUserByEmailOrCanonical\(cleanEmail\)/);
    assert.match(verifySlice, /isExactEmail/);
    assert.match(verifySlice, /ErrorCode\.AUTH_EMAIL_ALREADY_EXISTS/);
    assert.match(verifySlice, /status: 'ACTIVE'/);
    assert.match(verifySlice, /authRepository\.deletePendingRegistration\(cleanEmail\)/);
  });

  it('TC-OTP-04: resendVerification supports pending_registrations and awaits SMTP delivery (throws 503 on failure)', () => {
    const authSvc = read('services/auth-service/src/modules/auth/auth.service.ts');
    const resendSlice = authSvc.slice(authSvc.indexOf('async resendVerification('), authSvc.indexOf('async getProfile('));

    assert.match(resendSlice, /authRepository\.findPendingRegistration\(cleanEmail\)/);
    assert.match(resendSlice, /const emailSent = await emailService\.sendActivationEmail\(/);
    assert.match(resendSlice, /if \(!emailSent\)\s*\{\s*throw new AppError\(\s*503,/);
  });

  it('TC-OTP-05: Google OAuth login is isolated from abandoned pending registrations and never inherits unverified form names', () => {
    const authRepo = read('services/auth-service/src/modules/auth/auth.repository.ts');
    const googleFn = authRepo.slice(
      authRepo.indexOf('async findOrCreateGoogleUser('),
      authRepo.indexOf('async resetLoginAttempts(')
    );

    assert.match(googleFn, /await this\.deletePendingRegistration\(cleanEmail\)/);
    assert.match(googleFn, /full_name = \$2/);
    assert.match(googleFn, /password_hash = \$3/);
    assert.match(googleFn, /google_oauth_no_direct_password_/);
  });

  it('TC-OTP-06: AuthModal never hijacks SMTP errors into AUTH_OTP_INVALID and preserves Google-activated email message', () => {
    const modalSrc = read('apps/web/src/components/auth/AuthModal.tsx');
    assert.doesNotMatch(modalSrc, /if \(lower\.includes\('mã otp'\) \|\| lower\.includes\('otp'\)\)/);
    assert.match(modalSrc, /không thể gửi\.\*otp\|máy chủ gửi thư\|smtp/i);
    assert.match(modalSrc, /already activated via Google in our system/);
    assert.match(modalSrc, /lower\.includes\('đã được kích hoạt'\)/);
  });

  it('TC-OTP-07: migration, bootstrap, and docker-compose mount auth.pending_registrations with expires_at index', () => {
    const mig = read('database/migrations/20261215_auth_pending_registrations.sql');
    const boot = read('services/auth-service/src/modules/auth/auth.bootstrap.ts');
    const compose = read('infra/docker-compose.yml');

    assert.match(mig, /CREATE TABLE IF NOT EXISTS auth\.pending_registrations/);
    assert.match(mig, /expires_at TIMESTAMPTZ NOT NULL/);
    assert.match(boot, /CREATE TABLE IF NOT EXISTS pending_registrations/);
    assert.match(compose, /20261215_auth_pending_registrations\.sql/);
  });

  it('TC-REV-01: Shop 6-month revenue chart shows exact VND amounts without k/tr rounding, and Admin GMV card shows transparent dynamic fee breakdown', () => {
    const shopPortal = read('apps/web/src/pages/ShopPortal.tsx');
    const adminOps = read('apps/web/src/components/admin/AdminOperationsTabs.tsx');
    const viJson = read('apps/web/src/i18n/vi.json');

    // No rounded '530k' / '1.2tr' labels in ShopPortal 6-month chart
    assert.doesNotMatch(shopPortal, /Math\.round\(bucket\.netVnd \/ 1_000\)/);
    assert.match(shopPortal, /const exactAmt = bucket\.netVnd > 0 \? formatCurrency\(bucket\.netVnd\) : '0 ₫'/);

    // Admin GMV card clearly labeled as GMV with dynamic platformFeePct, PayPal fee & Shop Net breakdown
    assert.match(viJson, /"kpiGmv":\s*"Tổng Giá Trị Giao Dịch \(GMV\)"/);
    assert.match(adminOps, /const platformFeePct = Math\.round\(\(config\.paypalPlatformFeeRate \?\? 0\.05\) \* 100\)/);
    assert.match(adminOps, /Hoa hồng sàn \(\$\{platformFeePct\}%\):/);
    assert.match(adminOps, /Phí cổng PayPal:/);
    assert.match(adminOps, /Thực nhận Gian hàng:/);
  });
});
