import { Router } from 'express';
import { userSettingsController } from './userSettings.controller.js';
import { requireAuth } from '../../middlewares/authGuard.js';
import { userSettingsRateLimiter } from '../../middlewares/rateLimiter.js';

export const userSettingsRouter = Router();

userSettingsRouter.use(requireAuth, userSettingsRateLimiter);

userSettingsRouter.get('/', userSettingsController.getAll);
userSettingsRouter.put('/profile', userSettingsController.saveProfile);

userSettingsRouter.post('/addresses', userSettingsController.createAddress);
userSettingsRouter.put('/addresses/:id', userSettingsController.updateAddress);
userSettingsRouter.post('/addresses/:id/default', userSettingsController.setDefaultAddress);
userSettingsRouter.delete('/addresses/:id', userSettingsController.deleteAddress);

userSettingsRouter.put('/refund-bank', userSettingsController.saveRefundBank);
userSettingsRouter.delete('/refund-bank', userSettingsController.deleteRefundBank);

userSettingsRouter.put('/paypal-account', userSettingsController.savePayPalAccount);
userSettingsRouter.delete('/paypal-account', userSettingsController.deletePayPalAccount);

userSettingsRouter.put('/preferences', userSettingsController.savePreferences);
