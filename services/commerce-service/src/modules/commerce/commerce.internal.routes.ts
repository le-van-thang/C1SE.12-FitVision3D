import { Router } from 'express';
import crypto from 'node:crypto';
import { requireInternalServiceKey, sendSuccess } from '@fitvision3d/service-kit';
import { query } from '../../config/database.js';
import { commerceRepository } from './commerce.repository.js';
import { settingsCatalogRepository } from './repositories/settingsCatalog.repository.js';
import { adminRepository } from '../admin/admin.repository.js';
import { ensureCommerceTablesAndSeed } from './commerce.bootstrap.js';

export const commerceInternalRouter = Router();

commerceInternalRouter.use(requireInternalServiceKey);

// Shop lifecycle RPC endpoints for auth-service
commerceInternalRouter.get('/shops/by-owner/:ownerId', async (req, res, next) => {
  try {
    await ensureCommerceTablesAndSeed();
    const rows = await query('SELECT * FROM shops WHERE owner_id = $1 LIMIT 1', [req.params.ownerId]);
    sendSuccess(res, rows[0] || null);
  } catch (err) {
    next(err);
  }
});

commerceInternalRouter.post('/shops/check-duplicate', async (req, res, next) => {
  try {
    await ensureCommerceTablesAndSeed();
    const shopName = typeof req.body?.shopName === 'string' ? req.body.shopName.trim() : '';
    const phoneNumber = typeof req.body?.phoneNumber === 'string' ? req.body.phoneNumber.trim() : '';

    if (shopName) {
      const rows = await query<{ id: string }>(
        'SELECT id FROM shops WHERE LOWER(shop_name) = LOWER($1) LIMIT 1',
        [shopName]
      );
      if (rows.length > 0) {
        sendSuccess(res, { field: 'shopName', value: shopName });
        return;
      }
    }
    if (phoneNumber) {
      const rows = await query<{ id: string }>(
        'SELECT id FROM shops WHERE phone_number = $1 LIMIT 1',
        [phoneNumber]
      );
      if (rows.length > 0) {
        sendSuccess(res, { field: 'phoneNumber', value: phoneNumber });
        return;
      }
    }
    sendSuccess(res, null);
  } catch (err) {
    next(err);
  }
});

commerceInternalRouter.post('/shops', async (req, res, next) => {
  try {
    await ensureCommerceTablesAndSeed();
    const id = crypto.randomUUID();
    const now = new Date();
    const ownerId = String(req.body?.ownerId || '');
    const shopName = String(req.body?.shopName || '').trim();
    const phoneNumber = String(req.body?.phoneNumber || '').trim();
    const shopAddress = String(req.body?.shopAddress || '').trim();
    const paypalPayoutEmail = req.body?.paypalPayoutEmail ? String(req.body.paypalPayoutEmail).trim() : null;
    const tagline = req.body?.tagline ? String(req.body.tagline).trim() : null;
    const brandSlugInput = req.body?.brandSlug ? String(req.body.brandSlug) : shopName;

    const baseSlug = brandSlugInput
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/đ/g, 'd')
      .replace(/Đ/g, 'D')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 60);
    const brandSlug = `${baseSlug || 'shop'}-${id.slice(0, 6)}`;

    const rows = await query(
      `INSERT INTO shops (
         id, owner_id, shop_name, brand_slug, phone_number, shop_address,
         paypal_payout_email, tagline, status, is_verified, operational_mode,
         created_at, updated_at
       ) VALUES (
         $1, $2, $3, $4, $5, $6,
         $7, $8, 'PENDING', FALSE, 'ACTIVE',
         $9, $10
       )
       RETURNING *`,
      [id, ownerId, shopName, brandSlug, phoneNumber, shopAddress, paypalPayoutEmail, tagline, now, now]
    );
    sendSuccess(res, rows[0], 201);
  } catch (err) {
    next(err);
  }
});

// AI Copilot context RPC endpoints for measurement-assistant-service
commerceInternalRouter.get('/ai-context/customer', async (req, res, next) => {
  try {
    await ensureCommerceTablesAndSeed();
    const userId = typeof req.query.userId === 'string' ? req.query.userId.trim() : '';

    const [productsRes, combosRes, vouchersRes, shopsRes] = await Promise.allSettled([
      commerceRepository.listProducts(false),
      commerceRepository.listPublicCombos(),
      commerceRepository.listVouchers(),
      query(
        `SELECT shop_name, brand_slug, shop_address, city, phone_number,
                COALESCE(is_mall, FALSE) AS is_mall,
                COALESCE(operational_mode, 'ACTIVE') AS operational_mode,
                COALESCE(prep_time_days, '1_2_DAYS') AS prep_time_days
         FROM shops
         WHERE status = 'APPROVED'
         ORDER BY shop_name ASC`
      ),
    ]);

    const products = productsRes.status === 'fulfilled' ? productsRes.value : [];
    const combos = combosRes.status === 'fulfilled' ? combosRes.value : [];
    const vouchers = vouchersRes.status === 'fulfilled' ? vouchersRes.value : [];
    const shops = shopsRes.status === 'fulfilled' ? shopsRes.value : [];

    if (!userId) {
      sendSuccess(res, {
        products,
        combos,
        vouchers,
        shops,
        orders: [],
        cartItems: [],
        wishlist: [],
        wallet: null,
        myShop: null,
      });
      return;
    }

    const [ordersRes, walletRes, myShopRes, cartRes, wishlistRes] = await Promise.allSettled([
      commerceRepository.listOrdersForActor({ sub: userId, role: 'USER' }),
      commerceRepository.getMembershipWallet(userId),
      adminRepository.getShopByOwnerId(userId),
      query(
        `SELECT c.product_id, c.size_label, c.color_name, c.quantity,
                p.name AS product_name, p.slug AS product_slug, p.brand_name,
                COALESCE(p.sale_price, p.price) AS unit_price
         FROM cart_items c
         JOIN products p ON p.id = c.product_id
         WHERE c.user_id = $1
         ORDER BY c.updated_at DESC
         LIMIT 20`,
        [userId]
      ),
      query(
        `SELECT w.product_id, p.name AS product_name, p.slug AS product_slug, p.brand_name,
                COALESCE(p.sale_price, p.price) AS unit_price
         FROM wishlists w
         JOIN products p ON p.id = w.product_id
         WHERE w.user_id = $1
         ORDER BY w.created_at DESC
         LIMIT 20`,
        [userId]
      ),
    ]);

    sendSuccess(res, {
      products,
      combos,
      vouchers,
      shops,
      orders: ordersRes.status === 'fulfilled' ? ordersRes.value : [],
      cartItems: cartRes.status === 'fulfilled' ? cartRes.value : [],
      wishlist: wishlistRes.status === 'fulfilled' ? wishlistRes.value : [],
      wallet: walletRes.status === 'fulfilled' ? walletRes.value : null,
      myShop: myShopRes.status === 'fulfilled' ? myShopRes.value : null,
    });
  } catch (err) {
    next(err);
  }
});

commerceInternalRouter.get('/ai-context/shop', async (req, res, next) => {
  try {
    await ensureCommerceTablesAndSeed();
    const ownerId = String(req.query.ownerId || '').trim();
    if (!ownerId) {
      sendSuccess(res, null);
      return;
    }
    const dashboard = await commerceRepository.getShopDashboard(ownerId);
    const shopId = dashboard?.shop?.id;
    if (!shopId) {
      sendSuccess(res, dashboard);
      return;
    }

    const [combosRes, shopVouchersRes, payoutRes] = await Promise.allSettled([
      query(
        `SELECT id, title_vi, title_en, discount_amount_vnd, is_active
         FROM shop_combos
         WHERE shop_id = $1
         ORDER BY created_at DESC`,
        [shopId]
      ),
      query(
        `SELECT code, discount_type, discount_value,
                COALESCE(approval_status, 'APPROVED') AS approval_status,
                is_active, used_count, usage_limit
         FROM vouchers
         WHERE shop_id = $1
         ORDER BY created_at DESC`,
        [shopId]
      ),
      query(
        `SELECT COALESCE(SUM(CASE WHEN payout_status = 'READY_FOR_PAYOUT' THEN COALESCE(shop_payout_vnd, 0) ELSE 0 END), 0)::bigint AS ready_vnd,
                COALESCE(SUM(CASE WHEN payout_status = 'PAID_OUT' THEN COALESCE(shop_payout_vnd, 0) ELSE 0 END), 0)::bigint AS paid_vnd,
                COUNT(*) FILTER (WHERE payout_status = 'READY_FOR_PAYOUT')::int AS ready_count
         FROM orders
         WHERE shop_id = $1`,
        [shopId]
      ),
    ]);

    sendSuccess(res, {
      ...dashboard,
      combos: combosRes.status === 'fulfilled' ? combosRes.value : [],
      shopVouchers: shopVouchersRes.status === 'fulfilled' ? shopVouchersRes.value : [],
      payoutSummary:
        payoutRes.status === 'fulfilled' && payoutRes.value[0]
          ? payoutRes.value[0]
          : { ready_vnd: 0, paid_vnd: 0, ready_count: 0 },
    });
  } catch (err) {
    next(err);
  }
});

commerceInternalRouter.get('/system-settings', async (_req, res, next) => {
  try {
    await ensureCommerceTablesAndSeed();
    const settings = await settingsCatalogRepository.getSettings();
    sendSuccess(res, settings);
  } catch (err) {
    next(err);
  }
});

commerceInternalRouter.get('/ai-context/admin', async (_req, res, next) => {
  try {
    await ensureCommerceTablesAndSeed();
    const [
      statsRes,
      shopsRes,
      vouchersRes,
      logsRes,
      productsRes,
      ordersRes,
      settingsRes,
      negReviewsRes,
      posReviewsRes,
    ] = await Promise.allSettled([
      adminRepository.getStats(),
      adminRepository.getAllShops(),
      commerceRepository.listVouchers(),
      adminRepository.getAuditLogs(10),
      commerceRepository.listProducts(true),
      commerceRepository.listOrdersForActor({ sub: 'system-admin-ai', role: 'ADMIN' }),
      settingsCatalogRepository.getSettings(),
      query(
        `SELECT r.product_id, p.name AS product_name, p.slug AS product_slug, p.brand_name,
                r.rating, r.comment, r.created_at
         FROM product_reviews r
         JOIN products p ON p.id = r.product_id
         WHERE r.rating <= 2
         ORDER BY r.rating ASC, r.created_at DESC
         LIMIT 10`
      ),
      query(
        `SELECT r.product_id, p.name AS product_name, p.slug AS product_slug, p.brand_name,
                r.rating, r.comment, r.created_at
         FROM product_reviews r
         JOIN products p ON p.id = r.product_id
         WHERE r.rating >= 4 AND LENGTH(TRIM(COALESCE(r.comment, ''))) > 0
         ORDER BY r.rating DESC, r.created_at DESC
         LIMIT 5`
      ),
    ]);

    sendSuccess(res, {
      stats: statsRes.status === 'fulfilled' ? statsRes.value : null,
      shops: shopsRes.status === 'fulfilled' ? shopsRes.value : [],
      vouchers: vouchersRes.status === 'fulfilled' ? vouchersRes.value : [],
      logs: logsRes.status === 'fulfilled' ? logsRes.value : [],
      products: productsRes.status === 'fulfilled' ? productsRes.value : [],
      orders: ordersRes.status === 'fulfilled' ? ordersRes.value : [],
      settings: settingsRes.status === 'fulfilled' ? settingsRes.value : null,
      negativeReviews: negReviewsRes.status === 'fulfilled' ? negReviewsRes.value : [],
      positiveReviews: posReviewsRes.status === 'fulfilled' ? posReviewsRes.value : [],
    });
  } catch (err) {
    next(err);
  }
});

