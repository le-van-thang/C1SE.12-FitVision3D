import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getSharedEnv, loadEnvFiles } from '@fitvision3d/service-kit';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
loadEnvFiles(path.resolve(__dirname, '../..'));

const shared = getSharedEnv();

export const env = {
  NODE_ENV: shared.NODE_ENV,
  isProduction: shared.NODE_ENV === 'production',
  PORT: parseInt(process.env.MEASUREMENT_PORT || process.env.PORT || '5003', 10),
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
  COMMERCE_SERVICE_URL: shared.COMMERCE_SERVICE_URL,
  AI_WORKER_URL: shared.AI_WORKER_URL,

  GEMINI_API_KEY: (process.env.GEMINI_API_KEY || '').trim(),
  GEMINI_FALLBACK_API_KEYS: (process.env.GEMINI_FALLBACK_API_KEYS || '')
    .split(',')
    .map((k) => k.trim())
    .filter(Boolean),
  GEMINI_MODEL: (process.env.GEMINI_MODEL || 'gemini-3.1-flash-lite').trim(),
  GEMINI_FALLBACK_MODELS: (
    process.env.GEMINI_FALLBACK_MODELS ??
    'gemini-flash-lite-latest,gemini-3.5-flash-lite,gemini-3-flash-preview'
  )
    .split(',')
    .map((m) => m.trim())
    .filter(Boolean),
  NVIDIA_API_KEY: (process.env.NVIDIA_API_KEY || '').trim(),
  NVIDIA_MODEL: (process.env.NVIDIA_MODEL || 'z-ai/glm-5.3-flash').trim(),
  NVIDIA_FALLBACK_MODELS: (
    process.env.NVIDIA_FALLBACK_MODELS ?? 'meta/llama-3.3-70b-instruct,qwen/qwen2.5-72b-instruct'
  )
    .split(',')
    .map((m) => m.trim())
    .filter(Boolean),
};

