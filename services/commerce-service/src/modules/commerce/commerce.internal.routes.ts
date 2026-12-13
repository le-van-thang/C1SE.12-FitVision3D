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
    const products = await commerceRepository.listProducts(false).catch(() => []);

    if (!userId) {
      sendSuccess(res, { products, orders: [], wallet: null, myShop: null });
      return;
    }

    const [ordersRes, walletRes, myShopRes] = await Promise.allSettled([
      commerceRepository.listOrdersForActor({ sub: userId, role: 'USER' }),
      commerceRepository.getMembershipWallet(userId),
      adminRepository.getShopByOwnerId(userId),
    ]);

    sendSuccess(res, {
      products,
      orders: ordersRes.status === 'fulfilled' ? ordersRes.value : [],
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
    sendSuccess(res, dashboard);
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
    const [statsRes, shopsRes, vouchersRes, logsRes, productsRes, ordersRes] = await Promise.allSettled([
      adminRepository.getStats(),
      adminRepository.getAllShops(),
      commerceRepository.listVouchers(),
      adminRepository.getAuditLogs(10),
      commerceRepository.listProducts(true),
      commerceRepository.listOrdersForActor({ sub: 'system-admin-ai', role: 'ADMIN' }),
    ]);

    sendSuccess(res, {
      stats: statsRes.status === 'fulfilled' ? statsRes.value : null,
      shops: shopsRes.status === 'fulfilled' ? shopsRes.value : [],
      vouchers: vouchersRes.status === 'fulfilled' ? vouchersRes.value : [],
      logs: logsRes.status === 'fulfilled' ? logsRes.value : [],
      products: productsRes.status === 'fulfilled' ? productsRes.value : [],
      orders: ordersRes.status === 'fulfilled' ? ordersRes.value : [],
    });
  } catch (err) {
    next(err);
  }
});

