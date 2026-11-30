import { createBaseExpressApp } from '@fitvision3d/service-kit';
import { env } from './config/env.js';
import { measurementsRouter } from './modules/measurements/measurements.routes.js';
import { measurementsInternalRouter } from './modules/measurements/measurements.internal.routes.js';
import { aiRouter } from './modules/ai/ai.routes.js';

const { app, mountFinalHandlers } = createBaseExpressApp({
  serviceName: 'measurement-assistant-service',
});

app.use(`${env.API_PREFIX}/measurements`, measurementsRouter);
app.use(`${env.API_PREFIX}/ai`, aiRouter);
app.use('/internal', measurementsInternalRouter);

mountFinalHandlers();

export default app;

