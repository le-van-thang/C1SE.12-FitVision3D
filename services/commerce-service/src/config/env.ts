import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getSharedEnv, loadEnvFiles } from '@fitvision3d/service-kit';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
loadEnvFiles(path.resolve(__dirname, '../..'));

const shared = getSharedEnv();

export const env = {
  NODE_ENV: shared.NODE_ENV,
  isProduction: shared.NODE_ENV === 'production',
  PORT: parseInt(process.env.COMMERCE_PORT || process.env.PORT || '5002', 10),
  API_PREFIX: process.env.API_PREFIX || '/api/v1',
  CLIENT_ORIGIN: shared.CLIENT_ORIGIN,

  DB_HOST: shared.DB_HOST,
  DB_PORT: shared.DB_PORT,
  DB_USER: shared.DB_USER,
  DB_PASSWORD: shared.DB_PASSWORD,
  DB_NAME: shared.DB_NAME,

  JWT_ACCESS_SECRET: shared.JWT_ACCESS_SECRET,
  INTERNAL_SERVICE_API_KEY: shared.INTERNAL_SERVICE_API_KEY,
  AUTH_SERVICE_URL: shared.AUTH_SERVICE_URL,
  MEASUREMENT_SERVICE_URL: shared.MEASUREMENT_SERVICE_URL,

  GEMINI_API_KEY: (process.env.GEMINI_API_KEY || '').trim(),
  SEED_SHOP_PASSWORD: (process.env.SEED_SHOP_PASSWORD || 'ShopFitVision@2026').trim(),

  PAYPAL_MODE:
    (process.env.PAYPAL_MODE || process.env.PAYPAL_ENV || 'sandbox').trim().toLowerCase() === 'live'
      ? ('live' as const)
      : ('sandbox' as const),
  PAYPAL_CLIENT_ID: (process.env.PAYPAL_CLIENT_ID || process.env.VITE_PAYPAL_CLIENT_ID || '').trim(),
  PAYPAL_CLIENT_SECRET: (process.env.PAYPAL_CLIENT_SECRET || process.env.PAYPAL_SECRET || '').trim(),
  PAYPAL_WEBHOOK_ID: (process.env.PAYPAL_WEBHOOK_ID || '').trim(),
  PAYPAL_VND_RATE: (() => {
    const r = Number(process.env.PAYPAL_VND_RATE || process.env.PAYPAL_EXCHANGE_RATE || 25400);
    return Number.isFinite(r) && r >= 1000 ? r : 25400;
  })(),
  PAYPAL_PLATFORM_FEE_RATE: (() => {
    const f = Number(process.env.PAYPAL_PLATFORM_FEE_RATE?.trim() || 0.05);
    return Number.isFinite(f) && f >= 0 && f <= 0.5 ? f : 0.05;
  })(),
  PAYPAL_HOLD_DAYS: (() => {
    const d = Number(process.env.PAYPAL_HOLD_DAYS?.trim() || 0);
    return Number.isFinite(d) && d >= 0 ? Math.floor(d) : 0;
  })(),
  get PAYPAL_API_BASE() {
    return this.PAYPAL_MODE === 'live'
      ? 'https://api-m.paypal.com'
      : 'https://api-m.sandbox.paypal.com';
  },
};

