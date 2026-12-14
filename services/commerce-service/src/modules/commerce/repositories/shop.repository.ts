import { pool, query } from '../../../config/database.js';
import { ensureCommerceTablesAndSeed } from '../commerce.bootstrap.js';
import { AppError, ErrorCode } from '@fitvision3d/service-kit';
import { authInternalClient } from '../../../services/internalClients.js';
import {
  isValidShopImageUrl,
  normalizePrepTimeCode,
  resolveShopSizeSpec,
  sanitizeAndValidateSizeSpecs,
} from './commerce.shared.js';
import { hydrateOrderItemsImages } from './order.repository.js';
import {
  assertAdminCanReviewMall,
  evaluateShopTierAndProgress,
  resolveProductQuotaForTier,
  validateMallApplicationInput,
  type MallApplicationPayload,
} from '../shopTier.helpers.js';

export const shopRepository = {
  async ensureShopForUser(userId: string) {
    await ensureCommerceTablesAndSeed();
    const shopRows = await query(
      `SELECT id, owner_id, shop_name, brand_slug, phone_number, contact_email, shop_address,
              paypal_payout_email, status, rejection_reason, is_verified,
              COALESCE(is_mall, FALSE) AS is_mall,
              COALESCE(operational_mode, 'ACTIVE') AS operational_mode,
              vacation_note, vacation_until, banner_url, logo_url, tagline, description,
              COALESCE(prep_time_days, '1_2_DAYS') AS prep_time_days,
              COALESCE(pickup_address, shop_address) AS pickup_address,
              COALESCE(return_address, shop_address) AS return_address,
              COALESCE(return_same_as_pickup, TRUE) AS return_same_as_pickup,
              quick_reply_template,
              COALESCE(notify_new_order_email, TRUE) AS notify_new_order_email,
              COALESCE(notify_low_stock_email, TRUE) AS notify_low_stock_email,
              size_specs,
              COALESCE(mall_application_status, 'NONE') AS mall_application_status,
              mall_business_name, mall_tax_code, mall_license_url,
              COALESCE(mall_commitment_accepted, FALSE) AS mall_commitment_accepted,
              mall_applied_at, mall_reviewed_at, mall_rejection_reason,
              approved_at, created_at
       FROM shops
       WHERE owner_id = $1
       LIMIT 1`,
      [userId]
    );
    return shopRows[0] || null;
  },

  async computeShopReputation(shopId: string, shopName: string, isMall: boolean) {
    const [revStats, prodStats, orderStats, settingsRows] = await Promise.all([
      query<{
        avg_rating: string | null;
        total_reviews: string;
        replied_reviews: string;
      }>(
        `SELECT ROUND(AVG(r.rating)::numeric, 1)::text AS avg_rating,
                COUNT(r.id)::text AS total_reviews,
                COUNT(CASE WHEN r.shop_reply IS NOT NULL AND LENGTH(TRIM(r.shop_reply)) > 0 THEN 1 END)::text AS replied_reviews
         FROM product_reviews r
         INNER JOIN products p ON p.id = r.product_id
         WHERE p.shop_id = $1 OR LOWER(p.brand_name) = LOWER($2)`,
        [shopId, shopName]
      ),
      query<{ cnt: string }>(
        `SELECT COUNT(*)::text AS cnt
         FROM products
         WHERE (shop_id = $1 OR LOWER(brand_name) = LOWER($2)) AND is_hidden = FALSE`,
        [shopId, shopName]
      ),
      query<{
        completed_orders: string;
        tracked_orders: string;
        issue_orders: string;
      }>(
        `SELECT
           COUNT(*) FILTER (WHERE status = 'completed')::text AS completed_orders,
           COUNT(*) FILTER (WHERE payment_status IN ('paid', 'refunded') OR status = 'completed')::text AS tracked_orders,
           COUNT(*) FILTER (
             WHERE payment_status = 'refunded'
                OR COALESCE(return_status, 'NONE') IN ('SHOP_APPROVED', 'REFUNDED')
           )::text AS issue_orders
         FROM orders
         WHERE shop_id = $1 OR LOWER(COALESCE(store_name, '')) = LOWER($2)`,
        [shopId, shopName]
      ),
      query<{ shop_max_products_quota: number }>(
        `SELECT COALESCE(shop_max_products_quota, 50) AS shop_max_products_quota
         FROM platform_settings WHERE id = 'default' LIMIT 1`
      ).catch(() => [] as Array<{ shop_max_products_quota: number }>),
    ]);

    const row = revStats[0];
    const totalReviews = parseInt(row?.total_reviews || '0', 10);
    const repliedReviews = parseInt(row?.replied_reviews || '0', 10);
    const avgRating = totalReviews > 0 ? parseFloat(row?.avg_rating || '0') : 0;
    const responseRate = totalReviews > 0 ? Math.round((repliedReviews / totalReviews) * 100) : 0;
    const activeProductsCount = parseInt(prodStats[0]?.cnt || '0', 10);

    const ordRow = orderStats[0];
    const completedOrdersCount = parseInt(ordRow?.completed_orders || '0', 10);
    const totalTrackedOrdersCount = parseInt(ordRow?.tracked_orders || '0', 10);
    const issueOrdersCount = parseInt(ordRow?.issue_orders || '0', 10);

    const evaluation = evaluateShopTierAndProgress({
      isMall,
      completedOrdersCount,
      totalTrackedOrdersCount,
      issueOrdersCount,
      avgRating,
      totalReviews,
      responseRatePct: responseRate,
    });

    const baseQuota = Math.max(1, Number(settingsRows[0]?.shop_max_products_quota || 50));
    const productQuota = resolveProductQuotaForTier(baseQuota, evaluation.tier);

    return {
      ratingAvg: avgRating,
      ratingCount: totalReviews,
      responseRate,
      activeProductsCount,
      completedOrdersCount: evaluation.completedOrdersCount,
      issueRatePct: evaluation.issueRatePct,
      preferredProgress: evaluation.preferredProgress,
      productQuota,
      tier: evaluation.tier,
    };
  },

  async computeShopReputationsBatch(
    shops: Array<{ id: string; shop_name: string; is_mall?: boolean }>
  ): Promise<Map<string, any>> {
    const result = new Map<string, any>();
    if (shops.length === 0) return result;

    const shopIds = shops.map((s) => s.id);
    const lowerNames = shops.map((s) => String(s.shop_name || '').trim().toLowerCase());

    const [revRows, prodRows, orderRows, settingsRows] = await Promise.all([
      query<{ shop_id: string | null; brand_lower: string; total_reviews: string; avg_rating: string; replied_reviews: string }>(
        `SELECT p.shop_id,
                LOWER(COALESCE(p.brand_name, '')) AS brand_lower,
                COUNT(r.id)::text AS total_reviews,
                COALESCE(ROUND(AVG(r.rating)::numeric, 2), 0)::text AS avg_rating,
                COUNT(r.id) FILTER (WHERE r.shop_reply IS NOT NULL AND LENGTH(TRIM(r.shop_reply)) > 0)::text AS replied_reviews
         FROM product_reviews r
         INNER JOIN products p ON p.id = r.product_id
         WHERE p.shop_id = ANY($1::uuid[]) OR LOWER(COALESCE(p.brand_name, '')) = ANY($2::text[])
         GROUP BY p.shop_id, LOWER(COALESCE(p.brand_name, ''))`,
        [shopIds, lowerNames]
      ),
      query<{ shop_id: string | null; brand_lower: string; cnt: string }>(
        `SELECT shop_id, LOWER(COALESCE(brand_name, '')) AS brand_lower, COUNT(*)::text AS cnt
         FROM products
         WHERE is_hidden = FALSE
           AND (shop_id = ANY($1::uuid[]) OR LOWER(COALESCE(brand_name, '')) = ANY($2::text[]))
         GROUP BY shop_id, LOWER(COALESCE(brand_name, ''))`,
        [shopIds, lowerNames]
      ),
      query<{ shop_id: string | null; store_lower: string; completed_orders: string; tracked_orders: string; issue_orders: string }>(
        `SELECT shop_id,
                LOWER(COALESCE(store_name, '')) AS store_lower,
                COUNT(*) FILTER (WHERE status = 'completed')::text AS completed_orders,
                COUNT(*) FILTER (WHERE payment_status IN ('paid', 'refunded') OR status = 'completed')::text AS tracked_orders,
                COUNT(*) FILTER (
                  WHERE payment_status = 'refunded'
                     OR COALESCE(return_status, 'NONE') IN ('SHOP_APPROVED', 'REFUNDED')
                )::text AS issue_orders
         FROM orders
         WHERE shop_id = ANY($1::uuid[]) OR LOWER(COALESCE(store_name, '')) = ANY($2::text[])
         GROUP BY shop_id, LOWER(COALESCE(store_name, ''))`,
        [shopIds, lowerNames]
      ),
      query<{ shop_max_products_quota: number }>(
        `SELECT COALESCE(shop_max_products_quota, 50) AS shop_max_products_quota
         FROM platform_settings WHERE id = 'default' LIMIT 1`
      ).catch(() => [] as Array<{ shop_max_products_quota: number }>),
    ]);

    const baseQuota = Math.max(1, Number(settingsRows[0]?.shop_max_products_quota || 50));

    for (const s of shops) {
      const sNameLower = String(s.shop_name || '').trim().toLowerCase();

      let totalReviews = 0;
      let repliedReviews = 0;
      let weightedRatingSum = 0;
      for (const r of revRows) {
        if (r.shop_id === s.id || (!r.shop_id && r.brand_lower === sNameLower)) {
          const cnt = parseInt(r.total_reviews || '0', 10);
          totalReviews += cnt;
          repliedReviews += parseInt(r.replied_reviews || '0', 10);
          weightedRatingSum += parseFloat(r.avg_rating || '0') * cnt;
        }
      }
      const avgRating = totalReviews > 0 ? Number((weightedRatingSum / totalReviews).toFixed(2)) : 0;
      const responseRate = totalReviews > 0 ? Math.round((repliedReviews / totalReviews) * 100) : 0;

      let activeProductsCount = 0;
      for (const p of prodRows) {
        if (p.shop_id === s.id || (!p.shop_id && p.brand_lower === sNameLower)) {
          activeProductsCount += parseInt(p.cnt || '0', 10);
        }
      }

      let completedOrdersCount = 0;
      let totalTrackedOrdersCount = 0;
      let issueOrdersCount = 0;
      for (const o of orderRows) {
        if (o.shop_id === s.id || (!o.shop_id && o.store_lower === sNameLower)) {
          completedOrdersCount += parseInt(o.completed_orders || '0', 10);
          totalTrackedOrdersCount += parseInt(o.tracked_orders || '0', 10);
          issueOrdersCount += parseInt(o.issue_orders || '0', 10);
        }
      }

      const evaluation = evaluateShopTierAndProgress({
        isMall: Boolean(s.is_mall),
        completedOrdersCount,
        totalTrackedOrdersCount,
        issueOrdersCount,
        avgRating,
        totalReviews,
        responseRatePct: responseRate,
      });

      result.set(s.id, {
        ratingAvg: avgRating,
        ratingCount: totalReviews,
        responseRate,
        activeProductsCount,
        completedOrdersCount: evaluation.completedOrdersCount,
        issueRatePct: evaluation.issueRatePct,
        preferredProgress: evaluation.preferredProgress,
        productQuota: resolveProductQuotaForTier(baseQuota, evaluation.tier),
        tier: evaluation.tier,
      });
    }

    return result;
  },

  async listPublicStores() {
    await ensureCommerceTablesAndSeed();
    const shops = await query<any>(
      `SELECT id, shop_name, brand_slug, shop_address, city,
              COALESCE(is_mall, FALSE) AS is_mall,
              COALESCE(operational_mode, 'ACTIVE') AS operational_mode,
              vacation_note, vacation_until, banner_url, logo_url, tagline, description,
              COALESCE(prep_time_days, '1_2_DAYS') AS prep_time_days,
              size_specs,
              created_at
       FROM shops
       WHERE status = 'APPROVED'
       ORDER BY is_mall DESC, created_at DESC`
    );

    const repMap = await shopRepository.computeShopReputationsBatch(shops);
    return shops.map((s: any) => ({
      ...s,
      reputation: repMap.get(s.id),
    }));
  },

  async getPublicStorefrontBySlug(slugOrBrand: string) {
    await ensureCommerceTablesAndSeed();
    const target = String(slugOrBrand || '').trim();
    const shops = await query<any>(
      `SELECT id, shop_name, brand_slug, phone_number, shop_address, city,
              COALESCE(is_mall, FALSE) AS is_mall,
              COALESCE(operational_mode, 'ACTIVE') AS operational_mode,
              vacation_note, vacation_until, banner_url, logo_url, tagline, description,
              COALESCE(prep_time_days, '1_2_DAYS') AS prep_time_days,
              size_specs,
              created_at
       FROM shops
       WHERE status = 'APPROVED'
         AND (LOWER(brand_slug) = LOWER($1) OR LOWER(shop_name) = LOWER($1) OR id::text = $1)
       LIMIT 1`,
      [target]
    );

    const shop = shops[0];
    if (!shop) {
      const seedProds = await query(
        `SELECT p.id, p.brand_name, p.shop_id, COALESCE(p.is_mall, FALSE) AS is_mall, p.name, p.name_en, p.slug, p.category, p.gender_target,
                p.price, p.sale_price,
                COALESCE(rev.avg_rating, 0)::float AS rating,
                COALESCE(rev.reviews_count, 0)::int AS reviews_count,
                p.fabric_material, p.fabric_material_en,
                p.stretch_type, p.image_url, p.secondary_image_url, p.video_url, p.description, p.description_en,
                p.is_bestseller, p.is_hidden, p.variants, p.created_at, p.updated_at
         FROM products p
         LEFT JOIN (
           SELECT product_id, ROUND(AVG(rating)::numeric, 2)::float AS avg_rating, COUNT(*)::int AS reviews_count
           FROM product_reviews
           GROUP BY product_id
         ) rev ON rev.product_id = p.id
         WHERE (LOWER(p.brand_name) = LOWER($1) OR LOWER(REPLACE(p.brand_name, ' ', '-')) = LOWER($1))
           AND p.is_hidden = FALSE
         ORDER BY p.created_at DESC`,
        [target]
      );
      if (seedProds.length === 0) return null;
      const brandName = seedProds[0].brand_name;
      const reputation = await shopRepository.computeShopReputation('00000000-0000-0000-0000-000000000000', brandName, Boolean(seedProds[0].is_mall));
      return {
        shop: {
          id: seedProds[0].shop_id || brandName,
          shop_name: brandName,
          brand_slug: brandName.toLowerCase().replace(/\s+/g, '-'),
          shop_address: 'Việt Nam',
          is_mall: Boolean(seedProds[0].is_mall),
          operational_mode: 'ACTIVE',
          tagline: 'Thương hiệu đối tác FitVision 3D Atelier',
        },
        reputation,
        products: seedProds,
        reviews: [],
      };
    }

    const [reputation, products, reviews] = await Promise.all([
      shopRepository.computeShopReputation(shop.id, shop.shop_name, Boolean(shop.is_mall)),
      query(
        `SELECT p.id, p.brand_name, p.shop_id, COALESCE(p.is_mall, FALSE) AS is_mall, p.name, p.name_en, p.slug, p.category, p.gender_target,
                p.price, p.sale_price,
                COALESCE(rev.avg_rating, 0)::float AS rating,
                COALESCE(rev.reviews_count, 0)::int AS reviews_count,
                p.fabric_material, p.fabric_material_en,
                p.stretch_type, p.image_url, p.secondary_image_url, p.video_url, p.description, p.description_en,
                p.is_bestseller, p.is_hidden, p.variants, p.created_at, p.updated_at
         FROM products p
         LEFT JOIN (
           SELECT product_id, ROUND(AVG(rating)::numeric, 2)::float AS avg_rating, COUNT(*)::int AS reviews_count
           FROM product_reviews
           GROUP BY product_id
         ) rev ON rev.product_id = p.id
         WHERE (p.shop_id = $1 OR LOWER(p.brand_name) = LOWER($2)) AND p.is_hidden = FALSE
         ORDER BY p.created_at DESC`,
        [shop.id, shop.shop_name]
      ),
      query(
        `SELECT r.id, r.product_id, r.user_name, r.rating, r.comment, r.is_verified_purchase, r.shop_reply, r.created_at, p.name AS product_name
         FROM product_reviews r
         INNER JOIN products p ON p.id = r.product_id
         WHERE p.shop_id = $1 OR LOWER(p.brand_name) = LOWER($2)
         ORDER BY r.created_at DESC
         LIMIT 20`,
        [shop.id, shop.shop_name]
      ),
    ]);

    return { shop, reputation, products, reviews };
  },

  async verifyShopOwnerPasswordForPayoutChange(
    userId: string,
    currentPassword?: string,
    otpCode?: string
  ) {
    const authInfo = await authInternalClient.getUserAuthInfo(userId).catch(() => null);
    if (authInfo?.authProvider === 'google') {
      const cleanOtp = String(otpCode || '').trim();
      if (!/^\d{6}$/.test(cleanOtp)) {
        throw new AppError(
          400,
          ErrorCode.AUTH_OTP_INVALID,
          'Tài khoản Google: vui lòng bấm "Gửi mã OTP" và nhập mã xác nhận 6 chữ số đã gửi về Email của bạn để đổi Email PayPal.'
        );
      }
      const { valid } = await authInternalClient.verifyShopPayoutOtp(userId, cleanOtp);
      if (!valid) {
        throw new AppError(
          400,
          ErrorCode.AUTH_OTP_INVALID,
          'Mã OTP xác nhận không chính xác hoặc đã hết hạn (5 phút). Vui lòng yêu cầu mã mới.'
        );
      }
      return;
    }

    const cleanPass = String(currentPassword || '');
    if (!cleanPass) {
      throw new AppError(
        400,
        ErrorCode.VALIDATION_FAILED,
        'Vui lòng nhập mật khẩu đăng nhập hiện tại để xác nhận thay đổi Email PayPal nhận tiền.'
      );
    }
    const { valid } = await authInternalClient.verifyPassword(userId, cleanPass);
    if (!valid) {
      throw new AppError(401, ErrorCode.AUTH_INVALID_CREDENTIALS, 'Mật khẩu xác nhận không chính xác.');
    }
  },

  async requestShopBankChangeOtp(userId: string) {
    const shop = await shopRepository.ensureShopForUser(userId);
    if (!shop) {
      throw new AppError(404, ErrorCode.RESOURCE_NOT_FOUND, 'Không tìm thấy hồ sơ Shop.');
    }
    return authInternalClient.sendShopPayoutOtp(userId);
  },

  async logPayPalEmailAudit(userId: string, shopId: string, newEmail: string) {
    await authInternalClient
      .writeAuditLog({
        userId,
        actionType: `SHOP_PAYPAL_EMAIL_UPDATED:${shopId}:${newEmail}`.slice(0, 120),
        executionTimeMs: 0,
        ipAddressHash: 'shop-portal',
      })
      .catch(() => undefined);
  },

  async updateShopProfile(
    userId: string,
    payload: {
      shopName?: string;
      phoneNumber?: string;
      contactEmail?: string;
      shopAddress?: string;
      pickupAddress?: string;
      returnAddress?: string;
      returnSameAsPickup?: boolean;
      paypalPayoutEmail?: string;
      currentPassword?: string;
      otpCode?: string;
      tagline?: string;
      description?: string;
      bannerUrl?: string;
      logoUrl?: string;
      operationalMode?: 'ACTIVE' | 'VACATION';
      vacationNote?: string;
      vacationUntil?: string | null;
      prepTimeDays?: string;
      quickReplyTemplate?: string;
      notifyNewOrderEmail?: boolean;
      notifyLowStockEmail?: boolean;
      sizeSpecs?: Record<string, any[]> | null;
    }
  ) {
    const shop = await shopRepository.ensureShopForUser(userId);
    if (!shop) {
      throw new Error('Không tìm thấy hồ sơ Shop.');
    }
    const cleanName = String(payload.shopName || shop.shop_name).trim();
    const cleanPhone = String(payload.phoneNumber || shop.phone_number).trim().slice(0, 15);
    const cleanContactEmail =
      payload.contactEmail !== undefined
        ? String(payload.contactEmail || '').trim().slice(0, 255)
        : shop.contact_email || '';
    const cleanAddr = String(payload.shopAddress || shop.shop_address).trim().slice(0, 255);
    const cleanPickup =
      payload.pickupAddress !== undefined
        ? String(payload.pickupAddress || '').trim().slice(0, 255)
        : shop.pickup_address || cleanAddr;
    const returnSame =
      payload.returnSameAsPickup !== undefined
        ? Boolean(payload.returnSameAsPickup)
        : Boolean(shop.return_same_as_pickup ?? true);
    const cleanReturn = returnSame
      ? cleanPickup || cleanAddr
      : payload.returnAddress !== undefined
        ? String(payload.returnAddress || '').trim().slice(0, 255)
        : shop.return_address || cleanAddr;
    const cleanPaypal =
      payload.paypalPayoutEmail !== undefined
        ? String(payload.paypalPayoutEmail || '').trim().toLowerCase()
        : (shop.paypal_payout_email || '');
    if (cleanPaypal && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanPaypal)) {
      throw new Error('Email PayPal nhận giải ngân không đúng định dạng.');
    }
    const prevEmail = String(shop.paypal_payout_email || '').trim().toLowerCase();
    const paypalEmailChanged = payload.paypalPayoutEmail !== undefined && cleanPaypal !== prevEmail;
    if (paypalEmailChanged) {
      await shopRepository.verifyShopOwnerPasswordForPayoutChange(
        userId,
        payload.currentPassword,
        payload.otpCode
      );
    }
    const cleanTagline = payload.tagline !== undefined ? String(payload.tagline).trim().slice(0, 255) : shop.tagline;
    const cleanDesc = payload.description !== undefined ? String(payload.description).trim() : shop.description;
    const cleanBanner = payload.bannerUrl !== undefined ? String(payload.bannerUrl).trim() : shop.banner_url;
    const cleanLogo = payload.logoUrl !== undefined ? String(payload.logoUrl).trim() : shop.logo_url;
    const opMode =
      payload.operationalMode === 'VACATION' || payload.operationalMode === 'ACTIVE'
        ? payload.operationalMode
        : shop.operational_mode || 'ACTIVE';
    const vacNote =
      payload.vacationNote !== undefined ? String(payload.vacationNote).trim() : shop.vacation_note;
    const vacUntil =
      payload.vacationUntil !== undefined
        ? payload.vacationUntil
          ? new Date(payload.vacationUntil)
          : null
        : shop.vacation_until;
    const prepTime =
      payload.prepTimeDays !== undefined
        ? normalizePrepTimeCode(payload.prepTimeDays)
        : normalizePrepTimeCode(shop.prep_time_days);
    const quickReply =
      payload.quickReplyTemplate !== undefined
        ? String(payload.quickReplyTemplate || '').trim()
        : shop.quick_reply_template;
    const notifyNewOrder =
      payload.notifyNewOrderEmail !== undefined
        ? Boolean(payload.notifyNewOrderEmail)
        : Boolean(shop.notify_new_order_email ?? true);
    const notifyLowStock =
      payload.notifyLowStockEmail !== undefined
        ? Boolean(payload.notifyLowStockEmail)
        : Boolean(shop.notify_low_stock_email ?? true);
    const nextSizeSpecs =
      payload.sizeSpecs !== undefined
        ? sanitizeAndValidateSizeSpecs(payload.sizeSpecs)
        : shop.size_specs || null;

    if (cleanName.length < 2) throw new Error('Tên Shop phải có tối thiểu 2 ký tự.');
    if (cleanPhone.length < 8) throw new Error('Số điện thoại Shop không hợp lệ.');
    if (cleanContactEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanContactEmail)) {
      throw new Error('Email liên hệ gian hàng không đúng định dạng.');
    }
    if (cleanLogo && !isValidShopImageUrl(cleanLogo)) {
      throw new Error('Ảnh Logo không hợp lệ (chỉ chấp nhận URL http/https hoặc ảnh JPG/PNG/WebP tối đa 500KB).');
    }
    if (cleanBanner && !isValidShopImageUrl(cleanBanner)) {
      throw new Error('Ảnh bìa Banner không hợp lệ (chỉ chấp nhận URL http/https hoặc ảnh JPG/PNG/WebP tối đa 500KB).');
    }

    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const updatedRes = await client.query(
        `UPDATE shops
         SET shop_name = $2, phone_number = $3, contact_email = $4, shop_address = $5,
             pickup_address = $6, return_address = $7, return_same_as_pickup = $8,
             tagline = $9, description = $10, banner_url = $11, logo_url = $12,
             operational_mode = $13, vacation_note = $14, vacation_until = $15,
             prep_time_days = $16, quick_reply_template = $17,
             notify_new_order_email = $18, notify_low_stock_email = $19,
             size_specs = $20::jsonb,
             paypal_payout_email = NULLIF($21, ''),
             updated_at = NOW()
         WHERE id = $1
         RETURNING id, owner_id, shop_name, brand_slug, phone_number, contact_email, shop_address,
                   paypal_payout_email, pickup_address, return_address, return_same_as_pickup,
                   status, is_verified, COALESCE(is_mall, FALSE) AS is_mall,
                   COALESCE(operational_mode, 'ACTIVE') AS operational_mode,
                   vacation_note, vacation_until, banner_url, logo_url, tagline, description,
                   prep_time_days, quick_reply_template, notify_new_order_email, notify_low_stock_email, size_specs`,
        [
          shop.id,
          cleanName,
          cleanPhone,
          cleanContactEmail || null,
          cleanAddr,
          cleanPickup || cleanAddr,
          cleanReturn || cleanAddr,
          returnSame,
          cleanTagline || null,
          cleanDesc || null,
          cleanBanner || null,
          cleanLogo || null,
          opMode,
          vacNote || null,
          vacUntil,
          prepTime,
          quickReply || null,
          notifyNewOrder,
          notifyLowStock,
          nextSizeSpecs ? JSON.stringify(nextSizeSpecs) : null,
          cleanPaypal,
        ]
      );

      if (payload.sizeSpecs !== undefined && nextSizeSpecs) {
        const shopProductsRes = await client.query<any>(
          `SELECT id, category, variants FROM products WHERE shop_id = $1 OR LOWER(brand_name) = LOWER($2)`,
          [shop.id, cleanName]
        );
        for (const prod of shopProductsRes.rows) {
          const syncedVariants = (prod.variants || []).map((v: any) => ({
            ...v,
            spec: resolveShopSizeSpec(nextSizeSpecs, prod.category, v.size_label, v.spec || {}),
          }));
          await client.query(`UPDATE products SET variants = $2::jsonb, updated_at = NOW() WHERE id = $1`, [
            prod.id,
            JSON.stringify(syncedVariants),
          ]);
        }
      }

      if (cleanName !== shop.shop_name) {
        await client.query(
          `UPDATE products SET brand_name = $2, updated_at = NOW() WHERE shop_id = $1`,
          [shop.id, cleanName]
        );
      }

      await client.query('COMMIT');
      if (paypalEmailChanged) {
        await shopRepository.logPayPalEmailAudit(userId, shop.id, cleanPaypal);
      }
      return updatedRes.rows[0];
    } catch (err) {
      await client.query('ROLLBACK').catch(() => undefined);
      throw err;
    } finally {
      client.release();
    }
  },

  async updateShopPayPalAccount(
    userId: string,
    paypalPayoutEmail: string,
    currentPassword?: string,
    otpCode?: string
  ) {
    await ensureCommerceTablesAndSeed();
    const shop = await shopRepository.ensureShopForUser(userId);
    if (!shop) {
      throw new AppError(404, ErrorCode.RESOURCE_NOT_FOUND, 'Không tìm thấy hồ sơ Shop.');
    }
    const cleanEmail = String(paypalPayoutEmail || '').trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      throw new AppError(400, ErrorCode.VALIDATION_FAILED, 'Vui lòng nhập Email PayPal hợp lệ.');
    }
    await shopRepository.verifyShopOwnerPasswordForPayoutChange(userId, currentPassword, otpCode);

    const rows = await query(
      `UPDATE shops SET paypal_payout_email = $2, updated_at = NOW()
       WHERE id = $1
       RETURNING id, shop_name, paypal_payout_email`,
      [shop.id, cleanEmail]
    );
    await shopRepository.logPayPalEmailAudit(userId, shop.id, cleanEmail);
    return rows[0];
  },

  async getShopDashboard(userId: string) {
    const [shop, userInfo] = await Promise.all([
      shopRepository.ensureShopForUser(userId),
      authInternalClient.getUserAuthInfo(userId).catch(() => null),
    ]);
    const authProvider = userInfo?.authProvider || 'password';
    if (!shop) {
      return {
        shop: null,
        authProvider,
        reputation: null,
        products: [],
        orders: [],
        reviews: [],
      };
    }

    const reputation = await shopRepository.computeShopReputation(shop.id, shop.shop_name, Boolean(shop.is_mall));

    if (shop.status !== 'APPROVED') {
      return {
        shop,
        authProvider,
        reputation,
        products: [],
        orders: [],
        reviews: [],
      };
    }

    const [products, orders, reviews] = await Promise.all([
      query(
        `SELECT id, brand_name, shop_id, COALESCE(is_mall, FALSE) AS is_mall, name, name_en, slug, category, gender_target,
                price, sale_price, rating::float, reviews_count, fabric_material, fabric_material_en,
                stretch_type, image_url, secondary_image_url, video_url, description, description_en,
                is_bestseller, is_hidden, variants, created_at, updated_at
         FROM products
         WHERE shop_id = $1 OR LOWER(brand_name) = LOWER($2)
         ORDER BY created_at DESC`,
        [shop.id, shop.shop_name]
      ),
      query(
        `SELECT id, customer_id, customer_name, recipient, items,
                subtotal, shipping_fee, discount_amount, total_amount,
                payment_method, payment_status, status, store_name, shop_id,
                measurement_snapshot,
                payment_group_id, paypal_order_id, paypal_capture_id,
                exchange_rate_vnd, paid_amount_usd::float, paypal_fee_usd::float,
                platform_fee_rate::float, completed_at, payout_status,
                shipping_carrier, tracking_code, shipped_at, buyer_confirmed_at,
                COALESCE(return_status, 'NONE') AS return_status,
                return_reason, return_requested_at, return_resolved_at,
                estimated_delivery, created_at, updated_at
         FROM orders
         WHERE shop_id = $1
            OR LOWER(COALESCE(store_name, '')) = LOWER($2)
            OR EXISTS (
              SELECT 1 FROM jsonb_array_elements(items) AS el
              WHERE LOWER(COALESCE(el->'product'->>'brand_name', '')) = LOWER($2)
                 OR el->'product'->>'shop_id' = $3
            )
         ORDER BY created_at DESC`,
        [shop.id, shop.shop_name, String(shop.id)]
      ),
      query(
        `SELECT r.id, r.product_id, r.user_id, r.user_name, r.rating, r.comment,
                r.is_verified_purchase, r.shop_reply, r.created_at, p.name AS product_name
         FROM product_reviews r
         INNER JOIN products p ON p.id = r.product_id
         WHERE p.shop_id = $1 OR LOWER(p.brand_name) = LOWER($2)
         ORDER BY r.created_at DESC
         LIMIT 30`,
        [shop.id, shop.shop_name]
      ),
    ]);

    const hydratedOrders = await hydrateOrderItemsImages(orders);

    return {
      shop,
      authProvider,
      reputation,
      products,
      orders: hydratedOrders,
      reviews,
    };
  },

  async submitMallApplication(userId: string, rawPayload: Partial<MallApplicationPayload>) {
    await ensureCommerceTablesAndSeed();
    const shop = await shopRepository.ensureShopForUser(userId);
    if (!shop) {
      throw new AppError(404, ErrorCode.RESOURCE_NOT_FOUND, 'Không tìm thấy hồ sơ gian hàng.');
    }
    const clean = validateMallApplicationInput(shop, rawPayload);
    const rows = await query(
      `UPDATE shops
       SET mall_application_status = 'PENDING_MALL',
           mall_business_name = $2,
           mall_tax_code = $3,
           mall_license_url = $4,
           mall_commitment_accepted = $5,
           mall_applied_at = NOW(),
           mall_rejection_reason = NULL,
           updated_at = NOW()
       WHERE id = $1
       RETURNING id, owner_id, shop_name, brand_slug, status, COALESCE(is_mall, FALSE) AS is_mall,
                 COALESCE(mall_application_status, 'NONE') AS mall_application_status,
                 mall_business_name, mall_tax_code, mall_license_url,
                 COALESCE(mall_commitment_accepted, FALSE) AS mall_commitment_accepted,
                 mall_applied_at, mall_reviewed_at, mall_rejection_reason`,
      [shop.id, clean.businessName, clean.taxCode, clean.licenseUrl, clean.commitmentAccepted]
    );
    return rows[0];
  },

  async listAdminMallApplications() {
    await ensureCommerceTablesAndSeed();
    const shops = await query<any>(
      `SELECT id, owner_id, shop_name, brand_slug, contact_email, phone_number, status,
              COALESCE(is_mall, FALSE) AS is_mall,
              COALESCE(mall_application_status, 'NONE') AS mall_application_status,
              mall_business_name, mall_tax_code, mall_license_url,
              COALESCE(mall_commitment_accepted, FALSE) AS mall_commitment_accepted,
              mall_applied_at, mall_reviewed_at, mall_rejection_reason,
              paypal_payout_email, created_at
       FROM shops
       WHERE status = 'APPROVED'
       ORDER BY
         CASE COALESCE(mall_application_status, 'NONE')
           WHEN 'PENDING_MALL' THEN 0
           WHEN 'APPROVED' THEN 1
           WHEN 'REJECTED' THEN 2
           ELSE 3
         END,
         mall_applied_at DESC NULLS LAST,
         created_at DESC`
    );

    const repMap = await shopRepository.computeShopReputationsBatch(shops);
    return shops.map((s) => ({
      ...s,
      reputation: repMap.get(s.id),
    }));
  },

  async adminReviewMallApplication(
    shopId: string,
    adminUserId: string,
    action: 'APPROVE' | 'REJECT' | 'REVOKE',
    reason?: string
  ) {
    await ensureCommerceTablesAndSeed();
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const found = await client.query<any>(
        `SELECT id, shop_name, status, COALESCE(is_mall, FALSE) AS is_mall,
                COALESCE(mall_application_status, 'NONE') AS mall_application_status
         FROM shops
         WHERE id = $1
         FOR UPDATE`,
        [shopId]
      );
      const shop = found.rows[0];
      if (!shop) {
        throw new AppError(404, ErrorCode.RESOURCE_NOT_FOUND, 'Không tìm thấy gian hàng.');
      }

      assertAdminCanReviewMall(shop, action, reason);
      const cleanReason = String(reason || '').trim().slice(0, 600);

      let nextIsMall = Boolean(shop.is_mall);
      let nextStatus = String(shop.mall_application_status || 'NONE');
      let nextRejection: string | null = null;

      if (action === 'APPROVE') {
        nextIsMall = true;
        nextStatus = 'APPROVED';
        nextRejection = null;
      } else if (action === 'REJECT') {
        nextIsMall = false;
        nextStatus = 'REJECTED';
        nextRejection = cleanReason;
      } else if (action === 'REVOKE') {
        nextIsMall = false;
        nextStatus = 'REJECTED';
        nextRejection = cleanReason;
      }

      const updatedShopRes = await client.query(
        `UPDATE shops
         SET is_mall = $2,
             mall_application_status = $3,
             mall_reviewed_at = NOW(),
             mall_reviewed_by = $4,
             mall_rejection_reason = $5,
             updated_at = NOW()
         WHERE id = $1
         RETURNING id, owner_id, shop_name, brand_slug, status, COALESCE(is_mall, FALSE) AS is_mall,
                   COALESCE(mall_application_status, 'NONE') AS mall_application_status,
                   mall_business_name, mall_tax_code, mall_license_url,
                   mall_applied_at, mall_reviewed_at, mall_rejection_reason`,
        [shop.id, nextIsMall, nextStatus, adminUserId, nextRejection]
      );

      // Keep all products of this shop synchronized with the shop's live Mall status
      await client.query(
        `UPDATE products
         SET is_mall = $2, updated_at = NOW()
         WHERE shop_id = $1 OR LOWER(brand_name) = LOWER($3)`,
        [shop.id, nextIsMall, shop.shop_name]
      );

      await client.query('COMMIT');
      return updatedShopRes.rows[0];
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  },
};

