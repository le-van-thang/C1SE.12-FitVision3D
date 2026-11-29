import { Router } from 'express';
import { measurementsController } from './measurements.controller.js';
import { optionalAuth, requireAuth } from '@fitvision3d/service-kit';

export const measurementsRouter = Router();

// Asynchronous AI Measurement Queue endpoints (GEMINI Rule #8 — Zero-Retention in-RAM dispatch)
measurementsRouter.post('/analyze', optionalAuth, measurementsController.analyzeAsync);
measurementsRouter.get('/jobs/:jobId', optionalAuth, measurementsController.getAnalyzeJobStatus);
measurementsRouter.get('/info', measurementsController.getAiWorkerInfo);

// Persisted ISO 8559-1 body measurement endpoints (authenticated JWT user)
measurementsRouter.get('/latest', requireAuth, measurementsController.getLatest);
measurementsRouter.get('/history', requireAuth, measurementsController.getHistory);
measurementsRouter.post('/', requireAuth, measurementsController.saveSnapshot);
measurementsRouter.delete('/:id', requireAuth, measurementsController.remove);
