import { Router } from 'express';
import { commerceController } from './commerce.controller.js';
import { verifyAccessToken } from '@fitvision3d/service-kit';
import { requireAuth, requireRole } from '../../middlewares/authGuard.js';
import { requireApprovedShop } from '../../middlewares/approvedShopGuard.js';
import { enforceMaintenanceMode } from '../../middlewares/maintenanceGuard.js';
import {
  cartSyncRateLimiter,
  checkoutRateLimiter,
  membershipRateLimiter,
  registerRateLimiter,
  reviewRateLimiter,
  shopWriteRateLimiter,
} from '../../middlewares/rateLimiter.js';

export const commerceRouter = Router();
commerceRouter.use(enforceMaintenanceMode);

// Attach req.user when a valid Bearer token is present, without blocking anonymous storefront visitors
function optionalAuth(req: any, _res: any, next: any) {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    try {
      req.user = verifyAccessToken(authHeader.split(' ')[1]);
    } catch {
      // ignore invalid optional token
    }
  }
  next();
}

// Public Storefront Bootstrap & Brand Storefronts (Settings + Vouchers + Pre-seeded Products + Shop Ratings)
commerceRouter.get('/bootstrap', commerceController.getBootstrap);
commerceRouter.get('/combos', commerceController.listPublicCombos);
commerceRouter.get('/vouchers', commerceController.listPublicVouchers);
commerceRouter.post('/vouchers/validate', optionalAuth, commerceController.validateVoucher);
commerceRouter.post('/checkout/preview', requireAuth, checkoutRateLimiter, commerceController.previewCheckout);
commerceRouter.get('/stores', commerceController.listPublicStores);
commerceRouter.get('/stores/:slug', commerceController.getPublicStorefront);

// Orders & PayPal Checkout (Orders v2 + Webhook)
commerceRouter.get('/paypal/config', commerceController.getPayPalConfig);
commerceRouter.post('/paypal/create-order', requireAuth, checkoutRateLimiter, commerceController.createPayPalOrder);
commerceRouter.post('/paypal/capture-order', requireAuth, checkoutRateLimiter, commerceController.capturePayPalOrder);
commerceRouter.post('/paypal/cancel-pending', requireAuth, checkoutRateLimiter, commerceController.cancelPendingPayPalOrder);
commerceRouter.post('/paypal/webhook', commerceController.handlePayPalWebhook);

commerceRouter.get('/orders', requireAuth, commerceController.getOrders);
commerceRouter.get(
  '/orders/:id/refund-bank',
  requireAuth,
  requireRole('ADMIN', 'SHOP_OWNER'),
  requireApprovedShop,
  commerceController.getOrderRefundBank
);
commerceRouter.post('/orders', requireAuth, requireRole('ADMIN'), commerceController.createOrder);
commerceRouter.patch(
  '/orders/:id/status',
  requireAuth,
  shopWriteRateLimiter,
  commerceController.updateOrderStatus
);
commerceRouter.post('/orders/:id/confirm-delivery', requireAuth, commerceController.confirmOrderDelivery);
commerceRouter.post('/orders/:id/request-return', requireAuth, commerceController.requestOrderReturn);
commerceRouter.post('/orders/:id/review-return', requireAuth, requireRole('SHOP_OWNER'), requireApprovedShop, commerceController.reviewOrderReturn);
commerceRouter.post('/orders/:id/admin-refund', requireAuth, requireRole('ADMIN'), commerceController.adminRefundOrder);
commerceRouter.post('/orders/:id/retry-auto-refund', requireAuth, requireRole('ADMIN'), commerceController.adminRetryAutoRefund);
commerceRouter.patch('/orders/:id/pay', requireAuth, requireRole('ADMIN'), commerceController.markOrderPaid);

// Real PostgreSQL Membership & Cart Endpoints (Authenticated user)
commerceRouter.get('/cart', requireAuth, commerceController.getCart);
commerceRouter.put('/cart', requireAuth, cartSyncRateLimiter, commerceController.syncCart);
commerceRouter.get('/membership', requireAuth, commerceController.getMembership);
commerceRouter.post('/membership/check-in', requireAuth, membershipRateLimiter, commerceController.checkInMembership);
commerceRouter.post('/membership/redeem', requireAuth, membershipRateLimiter, commerceController.redeemMembershipVoucher);

// Admin CMS, Catalog, System Settings & Escrow Payout Endpoints
commerceRouter.put('/admin/settings', requireAuth, requireRole('ADMIN'), commerceController.saveSettings);
commerceRouter.get('/admin/system-settings', requireAuth, requireRole('ADMIN'), commerceController.getSystemSettings);
commerceRouter.put('/admin/system-settings', requireAuth, requireRole('ADMIN'), commerceController.saveSystemSettings);
commerceRouter.get('/admin/exchange-rate/live', requireAuth, requireRole('ADMIN'), commerceController.getLiveExchangeRate);
commerceRouter.get('/admin/paypal/verify-wallets', requireAuth, requireRole('ADMIN'), commerceController.verifyAdminPayPalWallets);
commerceRouter.post('/admin/vouchers', requireAuth, requireRole('ADMIN'), commerceController.createVoucher);
commerceRouter.patch('/admin/vouchers/:code', requireAuth, requireRole('ADMIN'), commerceController.updateVoucher);
commerceRouter.post('/admin/vouchers/:code/approve', requireAuth, requireRole('ADMIN'), commerceController.approveVoucher);
commerceRouter.post('/admin/vouchers/:code/reject', requireAuth, requireRole('ADMIN'), commerceController.rejectVoucher);
commerceRouter.delete('/admin/vouchers/:code', requireAuth, requireRole('ADMIN'), commerceController.deleteVoucher);
commerceRouter.patch('/admin/products/:id', requireAuth, requireRole('ADMIN'), commerceController.moderateProduct);
commerceRouter.get('/admin/payouts', requireAuth, requireRole('ADMIN'), commerceController.getAdminPayouts);
commerceRouter.post('/admin/payouts/disburse', requireAuth, requireRole('ADMIN'), commerceController.disburseAdminPayouts);
commerceRouter.post('/admin/payouts/:id/sync', requireAuth, requireRole('ADMIN'), commerceController.syncAdminPayoutBatch);
commerceRouter.get('/admin/mall-applications', requireAuth, requireRole('ADMIN'), commerceController.listAdminMallApplications);
commerceRouter.post('/admin/shops/:shopId/mall-review', requireAuth, requireRole('ADMIN'), commerceController.reviewAdminMallApplication);

// Shop Owner Seller Center Endpoints (Kênh Người Bán - khóa cứng khi Shop chưa APPROVED)
commerceRouter.get('/shop/dashboard', requireAuth, requireRole('SHOP_OWNER', 'ADMIN'), commerceController.getShopDashboard);
commerceRouter.get('/shop/payouts', requireAuth, requireRole('SHOP_OWNER', 'ADMIN'), requireApprovedShop, commerceController.getShopPayouts);
commerceRouter.put('/shop/paypal-account', requireAuth, requireRole('SHOP_OWNER', 'ADMIN'), requireApprovedShop, commerceController.updateShopPayPalAccount);
commerceRouter.post('/shop/paypal-account/verify', requireAuth, requireRole('SHOP_OWNER', 'ADMIN'), requireApprovedShop, shopWriteRateLimiter, commerceController.verifyShopPayPalWallet);
commerceRouter.post('/shop/bank-account/request-otp', requireAuth, requireRole('SHOP_OWNER', 'ADMIN'), requireApprovedShop, registerRateLimiter, commerceController.requestShopBankOtp);
commerceRouter.patch('/shop/profile', requireAuth, requireRole('SHOP_OWNER', 'ADMIN'), requireApprovedShop, shopWriteRateLimiter, commerceController.updateShopProfile);
commerceRouter.post('/shop/mall-application', requireAuth, requireRole('SHOP_OWNER', 'ADMIN'), requireApprovedShop, shopWriteRateLimiter, commerceController.submitShopMallApplication);
commerceRouter.post('/shop/suggest-description', requireAuth, requireRole('SHOP_OWNER', 'ADMIN'), requireApprovedShop, shopWriteRateLimiter, commerceController.suggestProductDescription);
commerceRouter.get('/shop/vouchers', requireAuth, requireRole('SHOP_OWNER', 'ADMIN'), requireApprovedShop, commerceController.listShopVouchers);
commerceRouter.post('/shop/vouchers', requireAuth, requireRole('SHOP_OWNER', 'ADMIN'), requireApprovedShop, shopWriteRateLimiter, commerceController.createShopVoucher);
commerceRouter.patch('/shop/vouchers/:code', requireAuth, requireRole('SHOP_OWNER', 'ADMIN'), requireApprovedShop, shopWriteRateLimiter, commerceController.updateShopVoucher);
commerceRouter.delete('/shop/vouchers/:code', requireAuth, requireRole('SHOP_OWNER', 'ADMIN'), requireApprovedShop, shopWriteRateLimiter, commerceController.deleteShopVoucher);
commerceRouter.post('/shop/products', requireAuth, requireRole('SHOP_OWNER', 'ADMIN'), requireApprovedShop, shopWriteRateLimiter, commerceController.createShopProduct);
commerceRouter.patch('/shop/products/:id', requireAuth, requireRole('SHOP_OWNER', 'ADMIN'), requireApprovedShop, shopWriteRateLimiter, commerceController.updateShopProduct);
commerceRouter.delete('/shop/products/:id', requireAuth, requireRole('SHOP_OWNER', 'ADMIN'), requireApprovedShop, shopWriteRateLimiter, commerceController.deleteShopProduct);

// Product Reviews & Star Ratings Endpoints
commerceRouter.get('/products/:id/reviews', commerceController.listProductReviews);
commerceRouter.post('/products/:id/reviews', requireAuth, reviewRateLimiter, commerceController.createProductReview);
commerceRouter.patch('/reviews/:reviewId/reply', requireAuth, requireRole('SHOP_OWNER', 'ADMIN'), requireApprovedShop, shopWriteRateLimiter, commerceController.replyProductReview);
