import { createBaseExpressApp } from '@fitvision3d/service-kit';
import { env } from './config/env.js';
import { commerceRouter } from './modules/commerce/commerce.routes.js';
import { commerceInternalRouter } from './modules/commerce/commerce.internal.routes.js';
import { adminRouter } from './modules/admin/admin.routes.js';

const { app, mountFinalHandlers } = createBaseExpressApp({
  serviceName: 'commerce-service',
  captureRawBody: true,
});

app.use(`${env.API_PREFIX}/commerce`, commerceRouter);
app.use(`${env.API_PREFIX}/admin`, adminRouter);
app.use('/internal', commerceInternalRouter);

mountFinalHandlers();

export default app;

