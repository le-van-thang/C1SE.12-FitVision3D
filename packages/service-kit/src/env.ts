import dotenv from 'dotenv';
import path from 'node:path';

let envLoaded = false;

export function loadEnvFiles(serviceRoot?: string): void {
  if (envLoaded) return;
  envLoaded = true;
  if (serviceRoot) {
    dotenv.config({ path: path.resolve(serviceRoot, '.env') });
  }
  dotenv.config();
}

loadEnvFiles();

const IS_PROD = process.env.NODE_ENV === 'production';

function getSecret(name: string, devDefault: string): string {
  const val = process.env[name];
  if (val && val.trim().length > 0) return val;
  if (IS_PROD) {
    throw new Error(`[FATAL SECURITY ERROR]: Missing required secret env var "${name}" in production!`);
  }
  return devDefault;
}

export function getSharedEnv() {
  return {
    NODE_ENV: process.env.NODE_ENV || 'development',
    CLIENT_ORIGIN: process.env.CLIENT_ORIGIN || 'http://localhost:5173',
    DB_HOST: process.env.DB_HOST || 'localhost',
    DB_PORT: parseInt(process.env.DB_PORT || '5432', 10),
    DB_USER: process.env.DB_USER || 'postgres',
    DB_PASSWORD: process.env.DB_PASSWORD || 'postgres',
    DB_NAME: process.env.DB_NAME || 'fitvision3d',
    JWT_ACCESS_SECRET: getSecret('JWT_ACCESS_SECRET', 'dev_fitvision_access_secret_key_change_in_prod'),
    JWT_ACCESS_EXPIRES_IN: process.env.JWT_ACCESS_EXPIRES_IN || '15m',
    JWT_REFRESH_SECRET: getSecret('JWT_REFRESH_SECRET', 'dev_fitvision_refresh_secret_key_change_in_prod'),
    JWT_REFRESH_EXPIRES_IN: process.env.JWT_REFRESH_EXPIRES_IN || '1d',
    JWT_REFRESH_EXPIRES_IN_REMEMBER: process.env.JWT_REFRESH_EXPIRES_IN_REMEMBER || '30d',
    INTERNAL_SERVICE_API_KEY: getSecret('INTERNAL_SERVICE_API_KEY', 'fitvision_internal_mesh_dev_key_2026'),
    AUTH_SERVICE_URL: (process.env.AUTH_SERVICE_URL || 'http://127.0.0.1:5001').replace(/\/$/, ''),
    COMMERCE_SERVICE_URL: (process.env.COMMERCE_SERVICE_URL || 'http://127.0.0.1:5002').replace(/\/$/, ''),
    MEASUREMENT_SERVICE_URL: (process.env.MEASUREMENT_SERVICE_URL || 'http://127.0.0.1:5003').replace(/\/$/, ''),
    AI_WORKER_URL: (process.env.AI_WORKER_URL || process.env.AI_TAILOR_SERVICE_URL || 'http://127.0.0.1:8000').replace(/\/$/, ''),
  };
}

