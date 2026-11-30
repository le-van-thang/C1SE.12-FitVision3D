import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getSharedEnv, loadEnvFiles } from '@fitvision3d/service-kit';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
loadEnvFiles(path.resolve(__dirname, '../..'));

const shared = getSharedEnv();

export const env = {
  NODE_ENV: shared.NODE_ENV,
  isProduction: shared.NODE_ENV === 'production',
  PORT: parseInt(process.env.AUTH_PORT || process.env.PORT || '5001', 10),
  API_PREFIX: process.env.API_PREFIX || '/api/v1',
  CLIENT_ORIGIN: shared.CLIENT_ORIGIN,

  DB_HOST: shared.DB_HOST,
  DB_PORT: shared.DB_PORT,
  DB_USER: shared.DB_USER,
  DB_PASSWORD: shared.DB_PASSWORD,
  DB_NAME: shared.DB_NAME,

  JWT_ACCESS_SECRET: shared.JWT_ACCESS_SECRET,
  JWT_ACCESS_EXPIRES_IN: shared.JWT_ACCESS_EXPIRES_IN,
  JWT_REFRESH_SECRET: shared.JWT_REFRESH_SECRET,
  JWT_REFRESH_EXPIRES_IN: shared.JWT_REFRESH_EXPIRES_IN,
  JWT_REFRESH_EXPIRES_IN_REMEMBER: shared.JWT_REFRESH_EXPIRES_IN_REMEMBER,

  INTERNAL_SERVICE_API_KEY: shared.INTERNAL_SERVICE_API_KEY,
  COMMERCE_SERVICE_URL: shared.COMMERCE_SERVICE_URL,
  MEASUREMENT_SERVICE_URL: shared.MEASUREMENT_SERVICE_URL,

  GOOGLE_CLIENT_ID: process.env.GOOGLE_CLIENT_ID || '',
  GOOGLE_CLIENT_SECRET: process.env.GOOGLE_CLIENT_SECRET || '',
  TURNSTILE_SECRET_KEY: process.env.TURNSTILE_SECRET_KEY || '',

  SMTP_HOST: process.env.SMTP_HOST || '',
  SMTP_PORT: parseInt(process.env.SMTP_PORT || '587', 10),
  SMTP_USER: process.env.SMTP_USER || '',
  SMTP_PASS: process.env.SMTP_PASS || '',
  EMAIL_FROM: process.env.EMAIL_FROM || '"FitVision 3D Support" <no-reply@fitvision3d.com>',
};
