import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createBaseExpressApp } from '@fitvision3d/service-kit';
import { env } from './config/env.js';
import { authRouter } from './modules/auth/auth.routes.js';
import { authInternalRouter } from './modules/auth/auth.internal.routes.js';
import { userSettingsRouter } from './modules/userSettings/userSettings.routes.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const { app, mountFinalHandlers } = createBaseExpressApp({
  serviceName: 'auth-service',
});

if (!env.isProduction) {
  app.use(express.static(path.resolve(__dirname, '../public')));
}

app.use(`${env.API_PREFIX}/auth`, authRouter);
app.use(`${env.API_PREFIX}/user-settings`, userSettingsRouter);
app.use('/internal', authInternalRouter);

mountFinalHandlers();

export default app;

