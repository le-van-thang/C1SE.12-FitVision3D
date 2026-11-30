import dotenv from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, '../../.env') });
dotenv.config();

export const env = {
  NODE_ENV: process.env.NODE_ENV || 'development',
  PORT: parseInt(process.env.GATEWAY_PORT || process.env.PORT || '5000', 10),
  API_PREFIX: process.env.API_PREFIX || '/api/v1',
  CLIENT_ORIGIN: process.env.CLIENT_ORIGIN || 'http://localhost:5173',

  AUTH_SERVICE_URL: (process.env.AUTH_SERVICE_URL || 'http://127.0.0.1:5001').replace(/\/$/, ''),
  COMMERCE_SERVICE_URL: (process.env.COMMERCE_SERVICE_URL || 'http://127.0.0.1:5002').replace(/\/$/, ''),
  MEASUREMENT_SERVICE_URL: (process.env.MEASUREMENT_SERVICE_URL || 'http://127.0.0.1:5003').replace(/\/$/, ''),
  AI_WORKER_URL: (process.env.AI_WORKER_URL || 'http://127.0.0.1:8000').replace(/\/$/, ''),
};

