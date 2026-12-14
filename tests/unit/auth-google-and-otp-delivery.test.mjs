/**
 * Unit tests for Auth OTP Delivery Reliability & Google-Email Duplicate Registration Guard
 */

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '../..');
const read = (relPath) => fs.readFileSync(path.join(ROOT, relPath), 'utf8');

describe('Auth OTP Delivery & Google Email Duplicate Registration Protection', () => {
  it('TC-OTP-01: registerUser awaits sendActivationEmail and throws 503 instead of silently claiming OTP was sent when SMTP fails', () => {
    const authSvc = read('services/auth-service/src/modules/auth/auth.service.ts');
    assert.match(authSvc, /const emailSent = await emailService\.sendActivationEmail\(user\.email, user\.full_name, otpCode\);/);
    assert.match(authSvc, /if \(!emailSent\)\s*\{\s*throw new AppError\(\s*503,/);
  });

  it('TC-OTP-02: registerUser and registerShop explicitly detect existing Google OAuth accounts and return 409 AUTH_EMAIL_ALREADY_EXISTS with clear Google guidance', () => {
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

  it('TC-OTP-03: loginWithGoogle blocks duplicate registration when mode === register and account already exists', () => {
    const authSvc = read('services/auth-service/src/modules/auth/auth.service.ts');
    assert.match(authSvc, /if \(existingAccount && dto\.mode === 'register'\)/);
    assert.match(authSvc, /ErrorCode\.AUTH_EMAIL_ALREADY_EXISTS/);
  });

  it('TC-OTP-04: AuthModal never hijacks SMTP errors into AUTH_OTP_INVALID and preserves Google-activated email message', () => {
    const modalSrc = read('apps/web/src/components/auth/AuthModal.tsx');
    // Must not blindly map any rawMsg containing "otp" to AUTH_OTP_INVALID
    assert.doesNotMatch(modalSrc, /if \(lower\.includes\('mã otp'\) \|\| lower\.includes\('otp'\)\)/);
    // Must check SMTP / INTERNAL_SERVER_ERROR before OTP invalid matching
    assert.match(modalSrc, /không thể gửi\.\*otp\|máy chủ gửi thư\|smtp/i);
    // Must preserve Google-activated duplicate email message
    assert.match(modalSrc, /already activated via Google in our system/);
    assert.match(modalSrc, /lower\.includes\('đã được kích hoạt'\)/);
  });
});
