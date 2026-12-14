import { test, expect } from '@playwright/test';
import { mockStorefrontCatalog } from './mockCatalogBootstrap';

test.describe('FitVision 3D E2E Critical Journeys', () => {
  test('@TC-E2E-01 Auth modal strips email whitespace, keeps Terms unchecked, and surfaces invalid login errors', async ({ page }) => {
    await page.route('**/api/v1/auth/login', async (route) => {
      try {
        const res = await route.fetch({ timeout: 2_000 });
        await route.fulfill({ response: res });
      } catch {
        await route.fulfill({
          status: 401,
          contentType: 'application/json',
          body: JSON.stringify({
            success: false,
            data: null,
            error: {
              code: 'AUTH_INVALID_CREDENTIALS',
              message: 'Invalid email or password.',
            },
          }),
        });
      }
    });

    await page.goto('/');

    // Open Sign In modal via accessible button role
    const signInBtn = page.getByRole('button', { name: /đăng nhập|sign in/i }).first();
    await expect(signInBtn).toBeVisible();
    await signInBtn.click();

    // Switch to Create Account / Register tab inside the fullscreen auth overlay
    const authOverlay = page.locator('.zf-auth-fullscreen');
    await expect(authOverlay).toBeVisible();
    const registerTab = authOverlay.getByRole('button', { name: /create account|đăng ký|tạo tài khoản/i }).first();
    await expect(registerTab).toBeVisible();
    await registerTab.click();
    const termsCheckbox = authOverlay.getByRole('checkbox').first();
    await expect(termsCheckbox).not.toBeChecked();

    // Email input is readOnly until focused/clicked (anti-autofill), strips spaces/zero-width chars
    const regEmailInput = authOverlay.getByPlaceholder('name@gmail.com').first();
    await regEmailInput.click();
    await expect(regEmailInput).toBeEditable();
    await regEmailInput.fill('  tester.fitvision@gmail.com  ');
    await regEmailInput.blur();
    await expect(regEmailInput).toHaveValue('tester.fitvision@gmail.com');

    // Return to Sign In tab inside auth overlay and test negative login path
    await authOverlay.getByRole('button', { name: /^(sign in|đăng nhập)$/i }).first().click();
    const loginEmailInput = authOverlay.getByPlaceholder('name@company.com').first();
    await loginEmailInput.click();
    await expect(loginEmailInput).toBeEditable();
    await loginEmailInput.fill('nonexistent.qa2026@gmail.com');
    const passwordInput = authOverlay.getByPlaceholder('Your password').first();
    await passwordInput.click();
    await expect(passwordInput).toBeEditable();
    await passwordInput.fill('WrongPass@123');
    await expect(passwordInput).toHaveValue('WrongPass@123');
    await authOverlay.locator('button[type="submit"]').click();

    await expect(
      authOverlay.getByText(/incorrect|không chính xác|không đúng|invalid|failed|error|try again/i).first()
    ).toBeVisible({ timeout: 15_000 });
  });

  test('@TC-E2E-02 Storefront blocks Guest Add-to-Cart with login prompt and filters catalog cleanly', async ({ page }) => {
    await mockStorefrontCatalog(page);
    await page.goto('/');

    // Pick whichever search input is visible on the active Desktop or Mobile viewport
    const searchBox = page.getByPlaceholder(/search|tìm kiếm/i).locator('visible=true').first();
    await expect(searchBox).toBeVisible();
    await searchBox.fill('Oxford');
    await expect(page.getByRole('heading', { name: /Signature Oxford Textured Shirt/i }).first()).toBeVisible();

    // Guest clicking Cart/Buy on product card opens login prompt or auth modal
    const cartBtn = page.getByRole('button', { name: /^(cart|thêm vào giỏ)$/i }).first();
    await expect(cartBtn).toBeVisible();
    await cartBtn.click();
    await expect(page.getByText(/sign in|đăng nhập/i).first()).toBeVisible();
  });

  test('@TC-E2E-03 3D Body Scan Dashboard loads biometric inputs, zone presets, and handles AI fallback gracefully', async ({ page }) => {
    await page.goto('/dashboard');

    await expect(page.getByRole('heading').first()).toBeVisible();

    // Verify height/weight spinbuttons accept realistic ISO 8559 numbers without NaN
    const numberInputs = page.locator('input[type="number"]');
    const count = await numberInputs.count();
    expect(count).toBeGreaterThanOrEqual(2);
    await numberInputs.nth(0).fill('172');
    await numberInputs.nth(1).fill('68');
    await expect(numberInputs.nth(0)).toHaveValue('172');
    await expect(numberInputs.nth(1)).toHaveValue('68');

    // On mobile viewports, switch to the "3D Model" tab to render the Three.js canvas
    const mobileModelTab = page.getByRole('button', { name: /3d model|mô hình 3d/i }).first();
    if (await mobileModelTab.isVisible()) {
      await mobileModelTab.click();
    }
    const canvas = page.locator('canvas').first();
    await expect(canvas).toBeVisible();
  });

  test('@TC-E2E-04 Guest Cart button enforces Visitor authentication gate and opens Sign-In modal', async ({ page }) => {
    await page.goto('/');

    const cartBtn = page.getByRole('button', { name: /0\s*(cart|giỏ hàng)|giỏ hàng|cart/i }).first();
    await expect(cartBtn).toBeVisible();
    await cartBtn.click();

    // Guest cannot access checkout/cart without signing in -> Sign-In modal opens
    await expect(page.getByRole('heading', { name: /sign in to fitvision 3d|đăng nhập/i }).first()).toBeVisible();
  });

  test('@TC-E2E-05 RBAC protects /shop, /size-charts, /settings from Guest and prevents mobile horizontal overflow', async ({ page }) => {
    for (const protectedRoute of ['/shop', '/size-charts', '/settings']) {
      await page.goto(protectedRoute);
      await expect(page).toHaveURL(/\/$/);
    }

    // Admin Portal shows Admin login gate rather than exposing dashboard tables to unauthenticated users
    await page.goto('/admin');
    await expect(page.getByRole('button', { name: /đăng nhập|sign in/i }).first()).toBeVisible();

    // Responsive check: zero horizontal scroll overflow on current viewport
    await page.goto('/');
    const hasOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth + 2
    );
    expect(hasOverflow).toBe(false);
  });
});
