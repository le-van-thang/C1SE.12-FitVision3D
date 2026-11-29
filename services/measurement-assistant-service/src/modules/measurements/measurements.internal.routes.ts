import { Router } from 'express';
import { requireInternalServiceKey, sendSuccess } from '@fitvision3d/service-kit';
import { query } from '../../config/database.js';
import { ensureMeasurementsSchema } from './measurements.bootstrap.js';

export const measurementsInternalRouter = Router();

measurementsInternalRouter.use(requireInternalServiceKey);

measurementsInternalRouter.get('/stats', async (_req, res, next) => {
  try {
    await ensureMeasurementsSchema();
    const rows = await query<{ count: string }>('SELECT COUNT(*) as count FROM measurements');
    sendSuccess(res, { totalMeasurements: parseInt(rows[0]?.count || '0', 10) });
  } catch (err) {
    next(err);
  }
});

