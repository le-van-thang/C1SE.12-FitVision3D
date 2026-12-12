import { Router } from 'express';
import { measurementsController } from './measurements.controller.js';
import { optionalAuth, requireAuth } from '../../middlewares/authGuard.js';
import { createAiRateLimiterMiddleware } from '../../middlewares/aiRateLimiter.js';

export const measurementsRouter = Router();

const measureScanRateLimiter = createAiRateLimiterMiddleware({
  bucket: 'measure-scan',
  guestPerMin: 3,
  userPerMin: 6,
});

// Asynchronous AI Measurement Queue endpoints (GEMINI Rule #8 — Zero-Retention in-RAM dispatch)
measurementsRouter.post('/analyze', optionalAuth, measureScanRateLimiter, measurementsController.analyzeAsync);
measurementsRouter.post('/try-on-2d', optionalAuth, measureScanRateLimiter, measurementsController.tryOn2D);
measurementsRouter.get('/jobs/:jobId', optionalAuth, measurementsController.getAnalyzeJobStatus);
measurementsRouter.get('/info', measurementsController.getAiWorkerInfo);

// Persisted ISO 8559-1 body measurement endpoints (authenticated JWT user)
measurementsRouter.get('/latest', requireAuth, measurementsController.getLatest);
measurementsRouter.get('/history', requireAuth, measurementsController.getHistory);
measurementsRouter.post('/', requireAuth, measurementsController.saveSnapshot);
measurementsRouter.delete('/:id', requireAuth, measurementsController.remove);
