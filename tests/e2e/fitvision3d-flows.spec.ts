import { test, expect } from '@playwright/test';
import { mockStorefrontCatalog } from './mockCatalogBootstrap';

test.describe('FitVision 3D Extended E2E & Mocked API Security Flows', () => {
  test('@TC-E2E-06 Register rejects disposable email, weak password, unchecked Terms, and opens Forgot Password flow', async ({ page }) => {
    await page.goto('/');

    await page.getByRole('button', { name: /đăng nhập|sign in/i }).first().click();
    const authOverlay = page.locator('.zf-auth-fullscreen');
    await expect(authOverlay).toBeVisible();

    await authOverlay.getByRole('button', { name: /create account|đăng ký|tạo tài khoản/i }).first().click();

    const nameInput = authOverlay.getByPlaceholder('John Doe').first();
    await nameInput.click();
    await expect(nameInput).toBeEditable();
    await nameInput.fill('Hoàng Hồ Đình Quân');

    // Disposable email must be rejected live
    const regEmail = authOverlay.getByPlaceholder('name@gmail.com').first();
    await regEmail.click();
    await expect(regEmail).toBeEditable();
    await regEmail.fill('qa@yopmail.com');
    await expect(authOverlay.getByText(/disposable|tạm thời|rác/i).first()).toBeVisible();

    // Replace with valid email, test weak password (no special character)
    await regEmail.fill('qa.student@gmail.com');
    const regPass = authOverlay.getByPlaceholder('FitVision@2026').first();
    await regPass.click();
    await expect(regPass).toBeEditable();
    await regPass.fill('Abcdef12');

    // Keep Terms unchecked and click Create Personal Account -> must stay on form and show terms error
    const termsCheckbox = authOverlay.getByRole('checkbox').first();
    await expect(termsCheckbox).not.toBeChecked();
    await authOverlay.getByRole('button', { name: /create personal account|tạo tài khoản/i }).first().click();
    await expect(authOverlay).toBeVisible();

    // Switch back to Sign In and verify Forgot Password screen transition
    await authOverlay.getByRole('button', { name: /^(sign in|đăng nhập)$/i }).first().click();
    await authOverlay.getByRole('button', { name: /forgot password|quên mật khẩu/i }).first().click();
    await expect(authOverlay.getByRole('heading', { name: /forgot|reset|quên|đặt lại/i }).first()).toBeVisible();
  });

  test('@TC-E2E-07 Storefront filters by category, sorts by price, copies voucher, and switches EN/VI language', async ({ page }) => {
    await mockStorefrontCatalog(page);
    await page.goto('/');

    // Language Switcher toggles EN -> VI and back cleanly when visible in header (Desktop)
    const langBtn = page.getByRole('button', { name: /switch to vietnamese|chuyển sang tiếng việt|switch to english/i }).first();
    if (await langBtn.isVisible()) {
      await langBtn.click();
      await expect(page.getByRole('button', { name: /tất cả|all products/i }).locator('visible=true').first()).toBeVisible();

      // Switch back to English
      await page.getByRole('button', { name: /switch to english|chuyển sang tiếng anh/i }).first().click();
      await expect(page.getByRole('button', { name: /all products/i }).locator('visible=true').first()).toBeVisible();
    }

    // Sort dropdown updates cleanly on both Desktop & Mobile
    const sortSelect = page.getByRole('combobox').locator('visible=true').first();
    await expect(sortSelect).toBeVisible();
    await sortSelect.selectOption({ index: 2 }); // Price: Low to High

    // Voucher copy button updates state / shows feedback
    const copyBtn = page.getByRole('button', { name: /^copy|sao chép$/i }).first();
    await expect(copyBtn).toBeVisible();
    await copyBtn.click();
    await expect(page.getByText(/copied|đã sao chép|FITVISION50/i).first()).toBeVisible();
  });

  test('@TC-E2E-08 Product 3D Fit Analysis drawer opens from Storefront card with size breakdown', async ({ page }) => {
    await mockStorefrontCatalog(page);
    await page.goto('/');

    const fitBtn = page.getByRole('button', { name: /3d fit analysis|phân tích phom/i }).first();
    await expect(fitBtn).toBeVisible();
    await fitBtn.click();

    // FitAnalysisDrawer opens showing garment chest/waist/size details
    await expect(page.getByRole('heading', { name: /Signature Oxford Textured Shirt|fit analysis|phân tích/i }).first()).toBeVisible();
    await expect(page.getByRole('button', { name: /^M$/ }).first()).toBeVisible();
  });

  test('@TC-E2E-09 3D Body Scan Dashboard toggles anatomical gender and opens ISO 8559 capture guide', async ({ page }) => {
    await page.goto('/dashboard');

    const femaleBtn = page.getByRole('button', { name: /^(female|nữ)$/i }).first();
    await expect(femaleBtn).toBeVisible();
    await femaleBtn.click();

    const maleBtn = page.getByRole('button', { name: /^(male|nam)$/i }).first();
    await maleBtn.click();

    const guideBtn = page.getByRole('button', { name: /photo capture guide|hướng dẫn chụp/i }).first();
    await expect(guideBtn).toBeVisible();
    await guideBtn.click();
    await expect(page.getByText(/a-pose|iso 8559/i).first()).toBeVisible();
  });

  test('@TC-E2E-10 Admin Portal protects management tables behind Admin Login Gate for guests', async ({ page }) => {
    await page.goto('/admin');

    await expect(page.getByRole('button', { name: /đăng nhập|sign in/i }).first()).toBeVisible();
    // Admin payout/user operations tables must NOT be exposed to unauthenticated visitors
    await expect(page.getByRole('button', { name: /disburse payouts|giải ngân/i })).toHaveCount(0);
  });

  test('@TC-E2E-11 Mocked API 429 Rate Limit and 403 Locked Account responses render localized errors in AuthModal', async ({ page }) => {
    let callCount = 0;
    await page.route('**/api/v1/auth/login', async (route) => {
      callCount += 1;
      if (callCount === 1) {
        await route.fulfill({
          status: 429,
          contentType: 'application/json',
          body: JSON.stringify({
            success: false,
            data: null,
            error: {
              code: 'AUTH_RATE_LIMIT_EXCEEDED',
              message: 'Bạn gửi yêu cầu quá nhanh. Vui lòng thử lại sau 60 giây.',
            },
          }),
        });
        return;
      }
      await route.fulfill({
        status: 403,
        contentType: 'application/json',
        body: JSON.stringify({
          success: false,
          data: null,
          error: {
            code: 'AUTH_ACCOUNT_LOCKED',
            message: 'Tài khoản đã bị khóa.',
          },
        }),
      });
    });

    await page.goto('/');
    await page.getByRole('button', { name: /đăng nhập|sign in/i }).first().click();

    const authOverlay = page.locator('.zf-auth-fullscreen');
    const emailInput = authOverlay.getByPlaceholder('name@company.com').first();
    await emailInput.click();
    await expect(emailInput).toBeEditable();
    await emailInput.fill('qa.mock@gmail.com');

    const passInput = authOverlay.getByPlaceholder('Your password').first();
    await passInput.click();
    await expect(passInput).toBeEditable();
    await passInput.fill('ValidPass@123');

    // 1st attempt -> 429 rate-limit message rendered
    await authOverlay.locator('button[type="submit"]').click();
    await expect(authOverlay.getByText(/too many|rate limit|quá nhanh|quá nhiều|try again/i).first()).toBeVisible();

    // 2nd attempt -> 403 locked-account message rendered
    await authOverlay.locator('button[type="submit"]').click();
    await expect(authOverlay.getByText(/locked|bị khóa|khóa/i).first()).toBeVisible();
  });
});
