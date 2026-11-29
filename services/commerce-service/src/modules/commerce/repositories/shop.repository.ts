import { query } from '../../../config/database.js';
import { ensureCommerceTablesAndSeed } from '../commerce.bootstrap.js';
import { AppError } from '@fitvision3d/service-kit';
import { ErrorCode } from '@fitvision3d/service-kit';
import { authInternalClient } from '../../../services/internalClients.js';

export const shopRepository = {
  async ensureShopForUser(userId: string) {
    await ensureCommerceTablesAndSeed();
    const shopRows = await query(
      `SELECT id, owner_id, shop_name, brand_slug, phone_number, shop_address,
              paypal_payout_email, status, rejection_reason, is_verified,
              COALESCE(is_mall, FALSE) AS is_mall,
              COALESCE(operational_mode, 'ACTIVE') AS operational_mode,
              vacation_note, vacation_until, banner_url, logo_url, tagline, description,
              approved_at, created_at
       FROM shops
       WHERE owner_id = $1
       LIMIT 1`,
      [userId]
    );
    return shopRows[0] || null;
  },

  async computeShopReputation(shopId: string, shopName: string, isMall: boolean) {
    const revStats = await query<{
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
    );

    const row = revStats[0];
    const totalReviews = parseInt(row?.total_reviews || '0', 10);
    const repliedReviews = parseInt(row?.replied_reviews || '0', 10);
    const avgRating = totalReviews > 0 ? parseFloat(row?.avg_rating || '5.0') : 5.0;
    const responseRate = totalReviews > 0 ? Math.round((repliedReviews / totalReviews) * 100) : 100;

    const prodStats = await query<{ cnt: string }>(
      `SELECT COUNT(*)::text AS cnt
       FROM products
       WHERE (shop_id = $1 OR LOWER(brand_name) = LOWER($2)) AND is_hidden = FALSE`,
      [shopId, shopName]
    );
    const activeProductsCount = parseInt(prodStats[0]?.cnt || '0', 10);

    const tier: 'MALL' | 'PREFERRED' | 'REGULAR' = isMall
      ? 'MALL'
      : avgRating >= 4.7 && responseRate >= 80 && totalReviews >= 1
        ? 'PREFERRED'
        : 'REGULAR';

    return {
      ratingAvg: avgRating,
      ratingCount: totalReviews,
      responseRate,
      activeProductsCount,
      tier,
    };
  },

  async listPublicStores() {
    await ensureCommerceTablesAndSeed();
    const shops = await query<any>(
      `SELECT id, shop_name, brand_slug, shop_address, city,
              COALESCE(is_mall, FALSE) AS is_mall,
              COALESCE(operational_mode, 'ACTIVE') AS operational_mode,
              vacation_note, vacation_until, banner_url, logo_url, tagline, description, created_at
       FROM shops
       WHERE status = 'APPROVED'
       ORDER BY is_mall DESC, created_at DESC`
    );

    return Promise.all(
      shops.map(async (s: any) => ({
        ...s,
        reputation: await shopRepository.computeShopReputation(s.id, s.shop_name, Boolean(s.is_mall)),
      }))
    );
  },

  async getPublicStorefrontBySlug(slugOrBrand: string) {
    await ensureCommerceTablesAndSeed();
    const target = String(slugOrBrand || '').trim();
    const shops = await query<any>(
      `SELECT id, shop_name, brand_slug, phone_number, shop_address, city,
              COALESCE(is_mall, FALSE) AS is_mall,
              COALESCE(operational_mode, 'ACTIVE') AS operational_mode,
              vacation_note, vacation_until, banner_url, logo_url, tagline, description, created_at
       FROM shops
       WHERE status = 'APPROVED'
         AND (LOWER(brand_slug) = LOWER($1) OR LOWER(shop_name) = LOWER($1) OR id::text = $1)
       LIMIT 1`,
      [target]
    );

    const shop = shops[0];
    if (!shop) {
      const seedProds = await query(
        `SELECT id, brand_name, shop_id, COALESCE(is_mall, FALSE) AS is_mall, name, name_en, slug, category, gender_target,
                price, sale_price, rating::float, reviews_count, fabric_material, fabric_material_en,
                stretch_type, image_url, secondary_image_url, video_url, description, description_en,
                is_bestseller, is_bespoke, is_hidden, variants, created_at, updated_at
         FROM products
         WHERE (LOWER(brand_name) = LOWER($1) OR LOWER(REPLACE(brand_name, ' ', '-')) = LOWER($1))
           AND is_hidden = FALSE
         ORDER BY created_at DESC`,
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
        `SELECT id, brand_name, shop_id, COALESCE(is_mall, FALSE) AS is_mall, name, name_en, slug, category, gender_target,
                price, sale_price, rating::float, reviews_count, fabric_material, fabric_material_en,
                stretch_type, image_url, secondary_image_url, video_url, description, description_en,
                is_bestseller, is_bespoke, is_hidden, variants, created_at, updated_at
         FROM products
         WHERE (shop_id = $1 OR LOWER(brand_name) = LOWER($2)) AND is_hidden = FALSE
         ORDER BY created_at DESC`,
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

  async verifyShopOwnerPasswordForPayoutChange(userId: string, currentPassword?: string) {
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
      shopAddress?: string;
      paypalPayoutEmail?: string;
      currentPassword?: string;
      tagline?: string;
      description?: string;
      bannerUrl?: string;
      logoUrl?: string;
      operationalMode?: 'ACTIVE' | 'VACATION';
      vacationNote?: string;
      vacationUntil?: string | null;
    }
  ) {
    const shop = await shopRepository.ensureShopForUser(userId);
    if (!shop) {
      throw new Error('Không tìm thấy hồ sơ Shop.');
    }
    const cleanName = String(payload.shopName || shop.shop_name).trim();
    const cleanPhone = String(payload.phoneNumber || shop.phone_number).trim().slice(0, 15);
    const cleanAddr = String(payload.shopAddress || shop.shop_address).trim().slice(0, 255);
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
      await shopRepository.verifyShopOwnerPasswordForPayoutChange(userId, payload.currentPassword);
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

    if (cleanName.length < 2) throw new Error('Tên Shop phải có tối thiểu 2 ký tự.');
    if (cleanPhone.length < 8) throw new Error('Số điện thoại Shop không hợp lệ.');

    const updated = await query(
      `UPDATE shops
       SET shop_name = $2, phone_number = $3, shop_address = $4,
           paypal_payout_email = NULLIF($5, ''),
           tagline = $6, description = $7, banner_url = $8, logo_url = $9,
           operational_mode = $10, vacation_note = $11, vacation_until = $12,
           updated_at = NOW()
       WHERE id = $1
       RETURNING id, owner_id, shop_name, brand_slug, phone_number, shop_address,
                 paypal_payout_email, status, is_verified,
                 COALESCE(is_mall, FALSE) AS is_mall,
                 COALESCE(operational_mode, 'ACTIVE') AS operational_mode,
                 vacation_note, vacation_until, banner_url, logo_url, tagline, description`,
      [
        shop.id,
        cleanName,
        cleanPhone,
        cleanAddr,
        cleanPaypal,
        cleanTagline || null,
        cleanDesc || null,
        cleanBanner || null,
        cleanLogo || null,
        opMode,
        vacNote || null,
        vacUntil,
      ]
    );
    if (paypalEmailChanged) {
      await shopRepository.logPayPalEmailAudit(userId, shop.id, cleanPaypal);
    }
    if (cleanName !== shop.shop_name) {
      await query(
        `UPDATE products SET brand_name = $2, updated_at = NOW() WHERE shop_id = $1`,
        [shop.id, cleanName]
      ).catch(() => undefined);
    }
    return updated[0];
  },

  async updateShopPayPalAccount(userId: string, paypalPayoutEmail: string, currentPassword?: string) {
    await ensureCommerceTablesAndSeed();
    const shop = await shopRepository.ensureShopForUser(userId);
    if (!shop) {
      throw new AppError(404, ErrorCode.RESOURCE_NOT_FOUND, 'Không tìm thấy hồ sơ Shop.');
    }
    const cleanEmail = String(paypalPayoutEmail || '').trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      throw new AppError(400, ErrorCode.VALIDATION_FAILED, 'Vui lòng nhập Email PayPal hợp lệ.');
    }
    await shopRepository.verifyShopOwnerPasswordForPayoutChange(userId, currentPassword);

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
    const shop = await shopRepository.ensureShopForUser(userId);
    if (!shop) {
      return {
        shop: null,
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
                is_bestseller, is_bespoke, is_hidden, variants, created_at, updated_at
         FROM products
         WHERE shop_id = $1 OR LOWER(brand_name) = LOWER($2)
         ORDER BY created_at DESC`,
        [shop.id, shop.shop_name]
      ),
      query(
        `SELECT id, customer_id, customer_name, recipient, items,
                subtotal, shipping_fee, discount_amount, total_amount,
                payment_method, payment_status, status, store_name, shop_id,
                has_bespoke_items, measurement_snapshot,
                payment_group_id, paypal_order_id, paypal_capture_id,
                exchange_rate_vnd, paid_amount_usd::float, paypal_fee_usd::float,
                platform_fee_rate::float, completed_at, payout_status,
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

    return {
      shop,
      reputation,
      products,
      orders,
      reviews,
    };
  },
};

