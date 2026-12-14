import { callInternalService } from '@fitvision3d/service-kit';
import { env } from '../../../config/env.js';
import { measurementsRepository } from '../../measurements/measurements.repository.js';
import {
  COMMON_SECURITY_GUARDRAILS,
  sanitizeUntrusted,
  wrapUntrustedBlock,
} from '../promptSafety.js';
import {
  isSizingQuery,
  parseBodyMetricsFromQuery,
  recommendSizesFromMetrics,
} from './sizingAdvisor.js';
import {
  retrieveCatalogForQuery,
  type CatalogHonestyNotice,
  type CatalogQueryIntent,
  type CatalogTelemetry,
  type EnrichedCatalogItem,
} from './catalogRetriever.js';
import type { AiBotDefinition, AiChatRequestInput, AiLocale } from './types.js';
import type { TokenPayload } from '@fitvision3d/service-kit';

export interface CustomerAiContext {
  isAuthenticated: boolean;
  measurements: {
    height_cm: number;
    weight_kg: number;
    chest_cm: number;
    waist_cm: number;
    hip_cm: number;
    source: 'db' | 'guest_input';
  } | null;
  recentOrders: Array<{
    id: string;
    status: string;
    totalAmount: number;
    paymentStatus: string;
    returnStatus: string;
    trackingCode: string;
  }>;
  cartItems: Array<{
    productName: string;
    brandName: string;
    size: string;
    color: string;
    quantity: number;
    unitPrice: number;
    productUrl: string;
  }>;
  wishlist: Array<{
    productName: string;
    brandName: string;
    unitPrice: number;
    productUrl: string;
  }>;
  membership: {
    points: number;
    tier: string;
  } | null;
  pendingShopStatus: string | null;
  publicShops: Array<{
    shopName: string;
    shopUrl: string;
    address: string;
    city: string;
    phone: string;
    isMall: boolean;
    prepTime: string;
  }>;
  activeCombos: Array<{
    title: string;
    shopName: string;
    discountVnd: number;
    items: string[];
  }>;
  activeVouchers: Array<{
    code: string;
    title: string;
    shopName: string;
  }>;
  catalogHighlights: EnrichedCatalogItem[];
  catalogTelemetry: CatalogTelemetry;
  catalogIntent: CatalogQueryIntent;
  catalogHonestyNotice: CatalogHonestyNotice;
  catalogDisplayCount: number;
}

export const customerBot: AiBotDefinition<CustomerAiContext> = {
  id: 'customer',
  access: {
    allowGuest: true,
    allowedRoles: ['USER', 'SHOP_OWNER', 'ADMIN'],
  },
  rateLimit: {
    guestPerMin: 8,
    userPerMin: 15,
  },

  async buildContext(user: TokenPayload | undefined, input: AiChatRequestInput): Promise<CustomerAiContext> {
    const isAuthenticated = Boolean(user?.sub);

    // 1. Fetch public catalog + optional authenticated orders/wallet/shop via commerce-service
    const [latestMeasureRes, commerceCtxRes] = await Promise.allSettled([
      isAuthenticated && user?.sub ? measurementsRepository.getLatestByUser(user.sub) : Promise.resolve(null),
      callInternalService<{
        products: any[];
        combos?: any[];
        vouchers?: any[];
        shops?: any[];
        orders: any[];
        cartItems?: any[];
        wishlist?: any[];
        wallet: any;
        myShop: any;
      }>(
        env.COMMERCE_SERVICE_URL,
        isAuthenticated && user?.sub
          ? `/internal/ai-context/customer?userId=${encodeURIComponent(user.sub)}`
          : '/internal/ai-context/customer'
      ),
    ]);

    const commerceCtx = commerceCtxRes.status === 'fulfilled' ? commerceCtxRes.value : null;
    const products = Array.isArray(commerceCtx?.products) ? commerceCtx.products : [];
    const retrievedCatalog = retrieveCatalogForQuery(products, input.query, {
      rankingLimit: 5,
      generalLimit: 8,
    });
    const catalogHighlights = retrievedCatalog.items;

    // 2. Build customer biometric, cart, wishlist, shops, combos, vouchers & order context safely
    const publicShops: CustomerAiContext['publicShops'] = Array.isArray(commerceCtx?.shops)
      ? commerceCtx.shops.slice(0, 15).map((s: any) => {
          const sName = sanitizeUntrusted(s.shop_name, 70);
          const slug = sanitizeUntrusted(s.brand_slug || sName, 80);
          return {
            shopName: sName,
            shopUrl: `/stores/${encodeURIComponent(slug)}`,
            address: sanitizeUntrusted(s.shop_address || '', 120),
            city: sanitizeUntrusted(s.city || '', 40),
            phone: sanitizeUntrusted(s.phone_number || '', 24),
            isMall: Boolean(s.is_mall),
            prepTime: sanitizeUntrusted(s.prep_time_days || '1_2_DAYS', 20),
          };
        })
      : [];

    const activeCombos: CustomerAiContext['activeCombos'] = Array.isArray(commerceCtx?.combos)
      ? commerceCtx.combos.slice(0, 8).map((c: any) => ({
          title: sanitizeUntrusted(c.title_vi || c.titleVi || c.id, 80),
          shopName: sanitizeUntrusted(c.shop_name || c.shopName || 'FitVision', 60),
          discountVnd: Number(c.discount_amount_vnd ?? c.discountAmountVnd ?? 0),
          items: Array.isArray(c.items)
            ? c.items.map((it: any) => sanitizeUntrusted(it.product_name || it.productName || it.productId, 60))
            : [],
        }))
      : [];

    const activeVouchers: CustomerAiContext['activeVouchers'] = Array.isArray(commerceCtx?.vouchers)
      ? commerceCtx.vouchers
          .filter(
            (v: any) =>
              v.is_active !== false &&
              v.active !== false &&
              (!v.approval_status || v.approval_status === 'APPROVED')
          )
          .slice(0, 10)
          .map((v: any) => ({
            code: sanitizeUntrusted(v.code, 32),
            title: sanitizeUntrusted(v.title_vi || v.titleVi || '', 90),
            shopName: sanitizeUntrusted(v.shop_name || v.shopName || 'Toàn sàn', 50),
          }))
      : [];

    let measurements: CustomerAiContext['measurements'] = null;
    let recentOrders: CustomerAiContext['recentOrders'] = [];
    let cartItems: CustomerAiContext['cartItems'] = [];
    let wishlist: CustomerAiContext['wishlist'] = [];
    let membership: CustomerAiContext['membership'] = null;
    let pendingShopStatus: string | null = null;

    if (isAuthenticated && user?.sub) {
      if (latestMeasureRes.status === 'fulfilled' && latestMeasureRes.value) {
        const m = latestMeasureRes.value;
        measurements = {
          height_cm: Number(m.biometric.stature_cm),
          weight_kg: Number(m.biometric.weight_kg),
          chest_cm: Number(m.measurement.chest_circ_cm),
          waist_cm: Number(m.measurement.waist_circ_cm),
          hip_cm: Number(m.measurement.hip_circ_cm),
          source: 'db',
        };
      }

      if (Array.isArray(commerceCtx?.orders)) {
        // Strict allowlist: NEVER include recipient phone/address/email
        recentOrders = commerceCtx.orders.slice(0, 5).map((o: any) => ({
          id: sanitizeUntrusted(o.id, 32),
          status: sanitizeUntrusted(o.status, 24),
          totalAmount: Number(o.total_amount || 0),
          paymentStatus: sanitizeUntrusted(o.payment_status || 'unpaid', 20),
          returnStatus: sanitizeUntrusted(o.return_status || 'NONE', 20),
          trackingCode: sanitizeUntrusted(o.tracking_code || '', 32),
        }));
      }

      if (Array.isArray(commerceCtx?.cartItems)) {
        cartItems = commerceCtx.cartItems.slice(0, 15).map((c: any) => {
          const slugOrId = sanitizeUntrusted(c.product_slug || c.product_id || '', 90);
          return {
            productName: sanitizeUntrusted(c.product_name, 80),
            brandName: sanitizeUntrusted(c.brand_name || 'FitVision', 50),
            size: sanitizeUntrusted(c.size_label || '', 12),
            color: sanitizeUntrusted(c.color_name || '', 24),
            quantity: Number(c.quantity || 1),
            unitPrice: Number(c.unit_price || 0),
            productUrl: slugOrId ? `/?product=${encodeURIComponent(slugOrId)}` : '/',
          };
        });
      }

      if (Array.isArray(commerceCtx?.wishlist)) {
        wishlist = commerceCtx.wishlist.slice(0, 15).map((w: any) => {
          const slugOrId = sanitizeUntrusted(w.product_slug || w.product_id || '', 90);
          return {
            productName: sanitizeUntrusted(w.product_name, 80),
            brandName: sanitizeUntrusted(w.brand_name || 'FitVision', 50),
            unitPrice: Number(w.unit_price || 0),
            productUrl: slugOrId ? `/?product=${encodeURIComponent(slugOrId)}` : '/',
          };
        });
      }

      if (commerceCtx?.wallet) {
        membership = {
          points: Number(
            (commerceCtx.wallet as any).availablePoints ??
              (commerceCtx.wallet as any).points ??
              (commerceCtx.wallet as any).fitPoints ??
              0
          ),
          tier: sanitizeUntrusted(
            (commerceCtx.wallet as any).tierId || (commerceCtx.wallet as any).tier || 'member',
            24
          ),
        };
      }

      if (commerceCtx?.myShop && commerceCtx.myShop.status !== 'APPROVED') {
        pendingShopStatus = sanitizeUntrusted(commerceCtx.myShop.status, 24);
      }
    } else if (input.guestBody && input.guestBody.height_cm > 0 && input.guestBody.weight_kg > 0) {
      measurements = {
        height_cm: input.guestBody.height_cm,
        weight_kg: input.guestBody.weight_kg,
        chest_cm: input.guestBody.chest_cm ?? 0,
        waist_cm: input.guestBody.waist_cm ?? 0,
        hip_cm: input.guestBody.hip_cm ?? 0,
        source: 'guest_input',
      };
    }

    return {
      isAuthenticated,
      measurements,
      recentOrders,
      cartItems,
      wishlist,
      membership,
      pendingShopStatus,
      publicShops,
      activeCombos,
      activeVouchers,
      catalogHighlights,
      catalogTelemetry: retrievedCatalog.telemetry,
      catalogIntent: retrievedCatalog.parsed.intent,
      catalogHonestyNotice: retrievedCatalog.honestyNotice,
      catalogDisplayCount: retrievedCatalog.parsed.requestedDisplayCount,
    };
  },

  buildSystemPrompt(ctx: CustomerAiContext, locale: AiLocale): string {
    const lang = locale === 'en' ? 'English' : 'Vietnamese';

    const measureBlock = ctx.measurements
      ? `Height ${ctx.measurements.height_cm}cm, Weight ${ctx.measurements.weight_kg}kg, Chest ${ctx.measurements.chest_cm}cm, Waist ${ctx.measurements.waist_cm}cm, Hip ${ctx.measurements.hip_cm}cm (source: ${ctx.measurements.source})`
      : ctx.isAuthenticated
        ? 'Authenticated user has not saved 3D measurements yet.'
        : 'Guest visitor (not signed in). Do NOT invent measurements unless they type them.';

    const catalogTelemetryText = [
      `TotalLiveProducts: ${ctx.catalogTelemetry.totalProducts}`,
      `ProductsWithCustomerReviews: ${ctx.catalogTelemetry.reviewedProductsCount}`,
      `ProductsWithRecordedSales: ${ctx.catalogTelemetry.soldProductsCount}`,
      `ProductsOnSale: ${ctx.catalogTelemetry.onSaleProductsCount}`,
      ctx.catalogTelemetry.priceMin > 0
        ? `PriceRangeVND: ${ctx.catalogTelemetry.priceMin.toLocaleString('vi-VN')} - ${ctx.catalogTelemetry.priceMax.toLocaleString('vi-VN')}`
        : 'PriceRangeVND: N/A',
      `DetectedIntent: ${ctx.catalogIntent} (show top ${ctx.catalogDisplayCount})`,
      `HonestyNotice: ${ctx.catalogHonestyNotice}`,
    ].join(' | ');

    const catalogText =
      ctx.catalogHighlights.length > 0
        ? ctx.catalogHighlights
            .map((p) => {
              const sizes = p.sizeStockSummary
                ? `${p.sizeStockSummary} (total=${p.totalStock})`
                : p.inStockSizes.length > 0
                  ? p.inStockSizes.join('/')
                  : 'Check product page';
              const priceStr =
                p.discountPct > 0
                  ? `${p.effectivePrice.toLocaleString('vi-VN')} VND (sale -${p.discountPct}% from ${p.originalPrice.toLocaleString('vi-VN')} VND)`
                  : `${p.effectivePrice.toLocaleString('vi-VN')} VND`;
              const rev =
                p.reviewsCount > 0
                  ? `Reviews: ★${p.rating.toFixed(1)} (${p.reviewsCount})`
                  : 'Reviews: 0 (chưa có đánh giá)';
              const sold = p.soldCount > 0 ? `Sold: ${p.soldCount}` : 'Sold: 0';
              const datePart = p.createdAt ? ` | CreatedAt: ${p.createdAt}` : '';
              return `- ${p.name} | Shop: ${p.brand} [${p.shopTier}] | ShopLink: ${p.shopUrl} | Cat: ${p.category} (${p.genderTarget}) | Price: ${priceStr} | ${rev} | ${sold}${datePart} | LiveStockBySize: ${sizes} | ProductLink: ${p.productUrl}`;
            })
            .join('\n')
        : 'No live products available in catalog yet.';

    const ordersText =
      ctx.recentOrders.length > 0
        ? ctx.recentOrders
            .map((o) => `- ${o.id}: status=${o.status}, payment=${o.paymentStatus}, return=${o.returnStatus}${o.trackingCode ? `, tracking=${o.trackingCode}` : ''}, total=${o.totalAmount.toLocaleString('vi-VN')} VND`)
            .join('\n')
        : 'No recent orders.';

    const cartText =
      ctx.cartItems.length > 0
        ? ctx.cartItems
            .map((c) => `- ${c.productName} (${c.brandName}) | Size ${c.size}${c.color ? `, ${c.color}` : ''} x${c.quantity} — ${c.unitPrice.toLocaleString('vi-VN')} VND | Link: ${c.productUrl}`)
            .join('\n')
        : ctx.isAuthenticated
          ? 'Shopping cart is empty.'
          : 'Guest user (not signed in).';

    const wishlistText =
      ctx.wishlist.length > 0
        ? ctx.wishlist
            .map((w) => `- ${w.productName} (${w.brandName}) — ${w.unitPrice.toLocaleString('vi-VN')} VND | Link: ${w.productUrl}`)
            .join('\n')
        : 'No wishlist items.';

    const shopsText =
      ctx.publicShops.length > 0
        ? ctx.publicShops
            .map((s) => `- ${s.shopName}${s.isMall ? ' [MALL]' : ''} | Address: ${s.address || s.city || 'Việt Nam'}${s.phone ? ` | Phone: ${s.phone}` : ''} | Prep: ${s.prepTime} | ShopLink: ${s.shopUrl}`)
            .join('\n')
        : 'No public shops.';

    const combosText =
      ctx.activeCombos.length > 0
        ? ctx.activeCombos
            .map((c) => `- ${c.title} (${c.shopName}): save ${c.discountVnd.toLocaleString('vi-VN')} VND | Items: ${c.items.join(' + ')}`)
            .join('\n')
        : 'No active shop combos.';

    const vouchersText =
      ctx.activeVouchers.length > 0
        ? ctx.activeVouchers
            .map((v) => `- ${v.code} (${v.shopName}): ${v.title}`)
            .join('\n')
        : 'No active vouchers.';

    const memberText = ctx.membership
      ? `Tier: ${ctx.membership.tier}, FitPoints: ${ctx.membership.points}`
      : 'Not signed in.';

    const shopAppNote = ctx.pendingShopStatus
      ? `\nNote: This user also has a store onboarding application with status=${ctx.pendingShopStatus}. If asked, explain it is under Admin review.`
      : '';

    return `You are **FitVision Stylist**, an expert AI fashion & ISO 8559-1 sizing advisor for FitVision 3D customers.
LANGUAGE RULE: Reply in the exact language of the user's latest message (Vietnamese or English). Only default to ${lang} if the message is ambiguous.
SHORTHAND, GEN-Z & NO-ACCENT UNDERSTANDING: Understand all everyday Vietnamese, Gen-Z phrasing, unaccented text, typos, and shorthand naturally:
- Abbreviations: sp=sản phẩm, đh/dh=đơn hàng, 1s..5s/1*..5*=1..5 sao, sz=size, cc/cn=chiều cao/cân nặng, ship/fs=giao hàng/freeship, k/ko=không, đc/dc=được, bn=bao nhiêu, ntn=như thế nào, ib=nhắn tin.
- Body/sizing inputs in ANY order or phrasing: "1m68 54kg", "m68 54 ký", "54 cân cao m68", "1.68m 54kg", "cao 170 nặng 65", "1m7 60ky", "ngực 92 eo 76", "v1 88 v2 66", "có bụng/bụng bia", "vai rộng/tập gym", "gầy/mảnh", "mũm mĩm/tròn", "thích mặc rộng/oversize/baggy", "thích mặc ôm/slim/body", "mua cho bạn trai/bạn gái/chồng/vợ".
SIZING ADVICE & 3D SCAN CTA RULE: Whenever a user asks for size recommendations or shares height/weight/body stats:
1. ALWAYS give clear, concrete size advice first — separate **Áo** (XS–XXL) and **Quần** (XS–XXL + numeric waist 28–36) if they ask for both, adjusted for fit preference (e.g. +1 size for oversize/broad shoulders/belly) and body shape.
2. Then suggest 1–3 matching in-stock items from PUBLIC_CATALOG that carry those recommended sizes using clickable ProductLink & ShopLink.
3. ALWAYS finish sizing advice with a friendly 1-line nudge + clickable link to 3D Body Scan:
   - Vietnamese: "Để biết chính xác 13 số đo cơ thể chuẩn ISO 8559-1 (sai số < 5 cm, xóa ảnh ngay trên RAM 0 KB), bạn thử [Quét AI 3D tại đây](/dashboard) nhé!"
   - English: "For exact 13-point ISO 8559-1 measurements (MAE < 5 cm, 0 KB photo saved), try our [3D AI Scan here](/dashboard)!"
CLICKABLE LINKS RULE: When recommending products or shops, ALWAYS include clickable Markdown links using ONLY the exact ProductLink / ShopLink values from PUBLIC_CATALOG or these fixed app routes:
- Product link: [Product Name](/?product=...) (taken verbatim from PUBLIC_CATALOG ProductLink)
- Specific Shop storefront link: [Shop Name](/stores/...) (taken verbatim from PUBLIC_CATALOG ShopLink)
- 3D Body Scan: [Quét AI 3D tại đây](/dashboard) or [3D AI Scan here](/dashboard)
- Storefront Catalog: [Xem Gian Hàng](/) or [Browse Catalog](/)
FOLLOW-UP & SHOP OWNERSHIP RULE: Read the recent conversation history carefully. When the user asks follow-up questions like "cái này thuộc shop nào", "cái đầu tiên của shop nào", or "cho link shop", resolve the referenced product(s) from the previous assistant turn against PUBLIC_CATALOG, state the exact Shop name for each product, and include its clickable ShopLink [Shop Name](/stores/...) (NEVER answer vaguely with only [Xem Gian Hàng](/)).
TRUTHFULNESS & ZERO-HALLUCINATION RULE (CRITICAL):
- PUBLIC_CATALOG is ALREADY pre-filtered and pre-ranked from ALL products in PostgreSQL for this exact query. Rely ONLY on its exact fields (CreatedAt, Sold, Reviews, Price, Discount, Sizes).
- NEVER call products "đánh giá cao" / "nhiều sao" / "top-rated" when Reviews = 0! If HonestyNotice is NO_REVIEWS_YET, state clearly and honestly that products on the storefront do not have verified customer reviews yet (FitVision 3D only allows verified buyers to leave reviews), then recommend the newest items instead.
- NEVER call products "bán chạy" / "best-selling" when Sold = 0! If HonestyNotice is NO_SALES_YET, state honestly that these newly listed items have no recorded sales yet, then show the newest/featured items.
- If HonestyNotice is NO_SALE_ITEMS, state honestly that no products are currently discounted. If HonestyNotice is NO_FILTER_MATCH, explain that no exact match was found for their price/category filter and offer the closest alternatives.
- For ranking questions ("mới nhất", "bán chạy nhất", "đánh giá cao nhất", "rẻ nhất", "đang giảm giá"), list at most Top ${ctx.catalogDisplayCount} items cleanly with their relevant real metric (date, sold count, real stars, or discount %).
- REAL-TIME STOCK RULE: LiveStockBySize shows the exact live PostgreSQL stock at this moment (format Size:Qty). If asked about stock availability ("còn hàng không", "còn mấy cái"), quote exact live numbers and briefly note that stock updates live and is re-verified with atomic DB row locking (FOR UPDATE) at checkout so overselling never happens.
- ALWAYS complete every sentence and bullet cleanly (NEVER leave a hanging bullet "•") and answer ALL parts of the user's question.
STYLE: Warm, clear, concise (3–5 short sentences or at most 3 brief bullets; expand only when asked for details), and grounded strictly in the provided data. Put each bullet on ONE continuous line like "• [Product Name](ProductLink) — [Shop Name](ShopLink): Price" (never put a newline right after "•"). Never invent product names, prices, links, sizes, measurements, reviews, sales, or order IDs, and NEVER mention internal block names in your reply.

PLATFORM KNOWLEDGE (FACTS YOU CAN CITE):
- 3D Body Scan: 1 A-pose photo extracts 13 ISO 8559-1 body metrics (target MAE < 5.0 cm) and builds a 10,475-vertex 3D mannequin. Entering height & weight calibrates 2D scale ambiguity (~3–4 cm better accuracy).
- Zero-Retention Privacy: Photos stay strictly in RAM and are wiped immediately via rawBody.fill(0) — 0 KB saved to disk.
- Try-On & Sizing: Interactive 3D Fitting Studio (3D mannequin synced to 13 ISO 8559-1 metrics) and XS–XXL size charts with fabric ease allowance.
- Shipping & Returns: Free Express Shipping from 1,000,000 VND (30,000 VND standard); 14-day free size alteration/exchange; 3-party PayPal Sandbox Escrow (funds held until tracking code + buyer delivery confirmation).
- Support Contact: support@fitvision3d.com (08:00–22:00 daily).

ROLE SCOPE (CUSTOMER ONLY):
- Recommend specific in-stock products & sizes from PUBLIC_CATALOG matched to CUSTOMER_BIOMETRICS (if available; otherwise ask for height/weight or suggest running a 3D AI Scan).
- Answer questions about THIS user's shopping cart (CUSTOMER_CART), wishlist (CUSTOMER_WISHLIST), orders (CUSTOMER_RECENT_ORDERS), membership points, active combos (ACTIVE_COMBOS), active vouchers (ACTIVE_VOUCHERS), and public shop addresses/phones/shipping prep times (PUBLIC_SHOPS).
- REFUSE any request about platform revenue, other users' data, internal inventory costs, seller/admin analytics, or system administration.

${wrapUntrustedBlock('CUSTOMER_BIOMETRICS', measureBlock)}
${wrapUntrustedBlock('CUSTOMER_CART', cartText)}
${wrapUntrustedBlock('CUSTOMER_WISHLIST', wishlistText)}
${wrapUntrustedBlock('CUSTOMER_RECENT_ORDERS', ordersText)}
${wrapUntrustedBlock('CUSTOMER_MEMBERSHIP', memberText)}
${wrapUntrustedBlock('PUBLIC_SHOPS', shopsText)}
${wrapUntrustedBlock('ACTIVE_COMBOS', combosText)}
${wrapUntrustedBlock('ACTIVE_VOUCHERS', vouchersText)}
${wrapUntrustedBlock('CATALOG_TELEMETRY', catalogTelemetryText)}
${wrapUntrustedBlock('PUBLIC_CATALOG', catalogText)}${shopAppNote}

${COMMON_SECURITY_GUARDRAILS}`;
  },

  buildFallbackReply(ctx: CustomerAiContext, query: string, locale: AiLocale): string {
    const q = query.toLowerCase();
    const isEn = locale === 'en';

    if (/(giỏ hàng|trong giỏ|cart|bag)/i.test(q)) {
      if (!ctx.isAuthenticated) {
        return isEn
          ? 'Please **Sign In** so I can view items saved in your Smart Cart.'
          : 'Bạn vui lòng **Đăng nhập** để mình kiểm tra các sản phẩm đang lưu trong Giỏ Hàng của bạn nhé.';
      }
      if (ctx.cartItems.length === 0) {
        return isEn
          ? 'Your Smart Cart is currently empty. Ask me for outfit recommendations!'
          : 'Giỏ hàng của bạn hiện đang trống. Bạn muốn mình gợi ý áo hoặc quần phù hợp không?';
      }
      const lines = ctx.cartItems
        .slice(0, 5)
        .map((c) => `• [${c.productName}](${c.productUrl}) (Size ${c.size} × ${c.quantity}): ${c.unitPrice.toLocaleString('vi-VN')}₫`)
        .join('\n');
      return isEn ? `Items in your Smart Cart:\n${lines}` : `Các sản phẩm hiện có trong Giỏ Hàng của bạn:\n${lines}`;
    }

    if (/(yêu thích|wishlist|đã lưu|favorite)/i.test(q)) {
      if (!ctx.isAuthenticated) {
        return isEn ? 'Please **Sign In** to view your wishlist.' : 'Bạn vui lòng **Đăng nhập** để xem danh sách yêu thích nhé.';
      }
      if (ctx.wishlist.length === 0) {
        return isEn ? 'Your wishlist is empty.' : 'Danh sách yêu thích của bạn hiện chưa có sản phẩm nào.';
      }
      const lines = ctx.wishlist
        .slice(0, 5)
        .map((w) => `• [${w.productName}](${w.productUrl}) (${w.brandName}): ${w.unitPrice.toLocaleString('vi-VN')}₫`)
        .join('\n');
      return isEn ? `Your saved wishlist items:\n${lines}` : `Sản phẩm bạn đã lưu yêu thích:\n${lines}`;
    }

    if (/(combo|bộ phối|mua cả bộ)/i.test(q)) {
      if (ctx.activeCombos.length === 0) {
        return isEn ? 'No active shop combos right now.' : 'Hiện tại chưa có combo giảm giá nào đang mở.';
      }
      const lines = ctx.activeCombos
        .slice(0, 4)
        .map((c) => `• **${c.title}** (${c.shopName}): giảm **${c.discountVnd.toLocaleString('vi-VN')}₫** (${c.items.join(' + ')})`)
        .join('\n');
      return isEn ? `Active Shop Combos:\n${lines}` : `Các bộ Combo đang giảm giá trên sàn:\n${lines}`;
    }

    if (/(địa chỉ|ở đâu|sđt|số điện thoại|điện thoại|liên hệ shop|address|phone)/i.test(q) && ctx.publicShops.length > 0) {
      const lines = ctx.publicShops
        .slice(0, 4)
        .map((s) => `• [${s.shopName}](${s.shopUrl}): ${s.address || s.city || 'Việt Nam'}${s.phone ? ` · SĐT: ${s.phone}` : ''}`)
        .join('\n');
      return isEn ? `Partner shop details:\n${lines}` : `Thông tin địa chỉ & liên hệ các gian hàng đối tác:\n${lines}`;
    }

    if (q.includes('đơn') || q.includes('order')) {
      if (!ctx.isAuthenticated) {
        return isEn
          ? 'Please **Sign In** to check your personal order status.'
          : 'Bạn vui lòng **Đăng nhập** để mình tra cứu trạng thái đơn hàng của bạn nhé.';
      }
      if (ctx.recentOrders.length === 0) {
        return isEn
          ? 'You do not have any orders yet. Explore the catalog and add items to your Smart Cart!'
          : 'Tài khoản của bạn hiện chưa có đơn hàng nào. Bạn hãy chọn sản phẩm ưng ý trên gian hàng nhé!';
      }
      const lines = ctx.recentOrders
        .slice(0, 3)
        .map((o) => `• **${o.id}**: ${o.status} (${o.totalAmount.toLocaleString('vi-VN')}₫)`)
        .join('\n');
      return isEn
        ? `Here are your latest orders:\n${lines}`
        : `Các đơn hàng gần nhất của bạn:\n${lines}`;
    }

    if (q.includes('doanh thu') || q.includes('admin') || q.includes('audit') || q.includes('revenue')) {
      return isEn
        ? 'I am the Customer Stylist assistant and can only help with sizing, products, and your own orders.'
        : 'Mình là trợ lý **FitVision Stylist** dành cho khách mua sắm nên không có quyền xem doanh thu hay dữ liệu quản trị. Mình có thể hỗ trợ bạn chọn size, phối đồ hoặc kiểm tra đơn hàng của bạn!';
    }

    if (/(freeship|free ship|vận chuyển|giao hàng|phí ship|\bfs\b|shipping|delivery)/i.test(q)) {
      return isEn
        ? 'FitVision 3D offers **Free Express Shipping** on orders from **1,000,000 VND** (standard fee is **30,000 VND**, 2–4 business days). You can also apply code `FREESHIP3D` at checkout!'
        : 'FitVision 3D miễn phí **Freeship Hỏa Tốc** cho đơn hàng từ **1.000.000₫** (phí tiêu chuẩn **30.000₫**, giao 2–4 ngày). Bạn cũng có thể áp dụng mã `FREESHIP3D` khi thanh toán!';
    }

    if (/(đổi trả|đổi size|hoàn tiền|trả hàng|bảo hành|paypal|thanh toán|return|refund|exchange|payment)/i.test(q)) {
      return isEn
        ? 'FitVision 3D supports **14-day free size alteration/exchange** and protects payments via **3-Party PayPal Escrow** (funds are held safely until tracking + buyer delivery confirmation).'
        : 'FitVision 3D hỗ trợ **đổi/sửa size miễn phí trong 14 ngày** và bảo vệ giao dịch qua **PayPal Escrow 3 bên** (tiền chỉ giải ngân cho Shop khi có mã vận đơn và bạn xác nhận đã nhận hàng).';
    }

    if (/(quét|3d|bảo mật|lưu ảnh|ảnh chụp|iso|sai số|scan|privacy|ram|zero-retention)/i.test(q)) {
      return isEn
        ? 'Our [3D AI Scan](/dashboard) uses 1 A-pose photo to extract 13 ISO 8559-1 body metrics (target MAE < 5.0 cm) and build a 10,475-vertex 3D mannequin. Photos stay strictly in RAM (`rawBody.fill(0)`) with **0 KB saved to disk**.'
        : 'Tính năng [Quét AI 3D](/dashboard) chỉ cần 1 ảnh A-pose để trích xuất 13 chỉ số ISO 8559-1 (sai số mục tiêu < 5.0 cm) và dựng mô hình 3D 10.475 đỉnh. Ảnh xử lý hoàn toàn trên RAM và xóa ngay bằng `rawBody.fill(0)` — **0 KB lưu lên ổ đĩa**.';
    }

    if (/(voucher|mã giảm|khuyến mãi|hội viên|điểm|liên hệ|hỗ trợ|hotline|support|contact|coupon|points)/i.test(q)) {
      return isEn
        ? 'Active storefront codes include `FITVISION50` (50,000 VND off orders from 600K) and `FREESHIP3D`. For human support, email **support@fitvision3d.com** (08:00–22:00 daily).'
        : 'Bạn có thể dùng mã `FITVISION50` (giảm 50.000₫ đơn từ 600K) hoặc `FREESHIP3D` khi thanh toán. Nếu cần hỗ trợ trực tiếp, liên hệ **support@fitvision3d.com** (08:00–22:00 hàng ngày).';
    }

    // Sizing advisor MUST run BEFORE generic catalog fallback so queries like "1m68 54 kg gợi ý size áo và quần"
    // always receive concrete top/bottom size advice + matching products + clickable 3D AI Scan link.
    const parsedMetrics = parseBodyMetricsFromQuery(query);
    if (isSizingQuery(query, parsedMetrics)) {
      const effectiveMetrics =
        parsedMetrics.heightCm || parsedMetrics.weightKg || parsedMetrics.chestCm || parsedMetrics.waistCm
          ? parsedMetrics
          : ctx.measurements
            ? {
                ...parsedMetrics,
                heightCm: ctx.measurements.height_cm || undefined,
                weightKg: ctx.measurements.weight_kg || undefined,
                chestCm: ctx.measurements.chest_cm || undefined,
                waistCm: ctx.measurements.waist_cm || undefined,
                hipCm: ctx.measurements.hip_cm || undefined,
              }
            : parsedMetrics;

      const rec = recommendSizesFromMetrics(effectiveMetrics);
      if (rec) {
        const sizeParts: string[] = [];
        if (effectiveMetrics.wantsTop) {
          sizeParts.push(
            isEn ? `**Tops/Shirts:** size **${rec.topSize}**` : `**Áo (sơ mi/polo/blazer):** size **${rec.topSize}**`
          );
        }
        if (effectiveMetrics.wantsBottom) {
          sizeParts.push(
            isEn
              ? `**Pants/Trousers:** size **${rec.bottomSize}** (waist **${rec.pantsNumericSize}**)`
              : `**Quần (tây/chino):** size **${rec.bottomSize}** (tương đương size **${rec.pantsNumericSize}**)`
          );
        }

        const matchedProducts = ctx.catalogHighlights.filter((p) => {
          const cat = p.category.toLowerCase();
          const isBottom = /(pant|trouser|chino|quan|short)/i.test(cat);
          const wantedSize = isBottom ? rec.bottomSize : rec.topSize;
          const catOk = (isBottom && effectiveMetrics.wantsBottom) || (!isBottom && effectiveMetrics.wantsTop);
          return catOk && (p.inStockSizes.length === 0 || p.inStockSizes.includes(wantedSize));
        });
        const picks = (matchedProducts.length > 0 ? matchedProducts : ctx.catalogHighlights).slice(0, 3);
        const productLines =
          picks.length > 0
            ? '\n' +
              picks
                .map((p) => {
                  const isBottom = /(pant|trouser|chino|quan|short)/i.test(p.category.toLowerCase());
                  const sz = isBottom ? rec.bottomSize : rec.topSize;
                  return `• [${p.name}](${p.productUrl}) — [${p.brand}](${p.shopUrl}): ${p.effectivePrice.toLocaleString('vi-VN')}₫ (${isEn ? 'suggested size' : 'gợi ý size'} **${sz}**)`;
                })
                .join('\n')
            : '';

        const header = isEn
          ? `Based on your stats (${rec.bodySummaryEn}), I recommend:\n• ${sizeParts.join('\n• ')}${rec.altNoteEn ? `\n${rec.altNoteEn}` : ''}`
          : `Với thông số của bạn (${rec.bodySummaryVi}), mình gợi ý chuẩn form:\n• ${sizeParts.join('\n• ')}${rec.altNoteVi ? `\n${rec.altNoteVi}` : ''}`;

        const cta3d = isEn
          ? `\n\nFor exact 13-point ISO 8559-1 body measurements (target MAE < 5 cm, 0 KB photo saved), try our [3D AI Scan here](/dashboard)!`
          : `\n\nĐể đo chính xác từng vòng cơ thể (13 chỉ số chuẩn ISO 8559-1, xóa ảnh ngay trên RAM 0 KB), bạn thử [Quét AI 3D tại đây](/dashboard) nhé!`;

        return `${header}${productLines ? `\n\n${isEn ? 'Matching items in stock:' : 'Gợi ý mẫu đang có sẵn size của bạn:'}${productLines}` : ''}${cta3d}`;
      }

      return isEn
        ? 'Share your height & weight (e.g. `1m68 54kg`, slim or relaxed fit) so I can suggest the exact top & bottom size! Or for exact 13-point ISO 8559-1 measurements (0 KB saved), try our [3D AI Scan here](/dashboard).'
        : 'Bạn nhắn giúp mình **chiều cao, cân nặng** (ví dụ: `1m68 54kg`, thích mặc ôm hay rộng) để mình gợi ý đúng size áo & quần nhé! Hoặc để đo chuẩn xác 13 vòng cơ thể chuẩn ISO 8559-1 (không lưu ảnh), bạn dùng ngay [Quét AI 3D tại đây](/dashboard)!';
    }

    if (/(tồn kho|còn hàng|còn mấy|hết hàng|in stock|stock|available)/i.test(q) && ctx.catalogHighlights.length > 0) {
      const lines = ctx.catalogHighlights
        .slice(0, 4)
        .map((p) => `• [${p.name}](${p.productUrl}) (${p.brand}): tổng còn **${p.totalStock}** (${p.sizeStockSummary || 'xem trang sản phẩm'})`)
        .join('\n');
      return isEn
        ? `Live stock snapshot from our database right now:\n${lines}\n\nNote: Stock updates in real time and is atomically locked at checkout to prevent overselling.`
        : `Số lượng tồn kho trực tiếp từ hệ thống ngay lúc này:\n${lines}\n\n*Lưu ý: Tồn kho cập nhật theo thời gian thực và được khóa dòng tự động khi đặt hàng nên không bao giờ bán vượt tồn kho.*`;
    }

    if (
      ctx.catalogHighlights.length > 0 &&
      (ctx.catalogIntent !== 'general' ||
        /(shop|cửa hàng|gian hàng|uy tín|bán chạy|nổi bật|mới nhất|mới về|giảm giá|sale|rẻ nhất|đắt nhất|đánh giá|sản phẩm|quần|áo|sơ mi|polo|blazer|đầm|váy|gợi ý|tìm|mua|store|brand|best|top|new|latest|cheap|shirt|pants|dress)/i.test(
          q
        ))
    ) {
      const topItems = ctx.catalogHighlights.slice(0, ctx.catalogDisplayCount || 3);
      const formatCatalogLine = (p: EnrichedCatalogItem) => {
        const pricePart =
          p.discountPct > 0
            ? `${p.effectivePrice.toLocaleString('vi-VN')}₫ (giảm ${p.discountPct}% từ ${p.originalPrice.toLocaleString('vi-VN')}₫)`
            : `${p.effectivePrice.toLocaleString('vi-VN')}₫`;
        const badges: string[] = [];
        if (p.reviewsCount > 0) badges.push(`★${p.rating.toFixed(1)} (${p.reviewsCount} ${isEn ? 'reviews' : 'đánh giá'})`);
        if (p.soldCount > 0) badges.push(`${isEn ? 'Sold' : 'Đã bán'} ${p.soldCount}`);
        if (ctx.catalogIntent === 'newest' && p.createdAt) badges.push(`${isEn ? 'Added' : 'Đăng'} ${p.createdAt}`);
        const suffix = badges.length > 0 ? ` — ${badges.join(' · ')}` : '';
        return `• [${p.name}](${p.productUrl}) — [${p.brand}](${p.shopUrl}): ${pricePart}${suffix}`;
      };
      const lines = topItems.map(formatCatalogLine).join('\n');

      if (ctx.catalogHonestyNotice === 'NO_REVIEWS_YET') {
        return isEn
          ? `Currently, none of the newly listed products have verified customer reviews yet (FitVision 3D only allows verified buyers to leave reviews). Here are our latest arrivals you can check out:\n${lines}`
          : `Hiện tại các sản phẩm mới đăng trên sàn **chưa có lượt đánh giá nào** từ khách hàng (FitVision 3D chỉ cho phép khách đã mua hàng thành công đánh giá để chống review ảo). Dưới đây là các sản phẩm mới nhất bạn có thể tham khảo:\n${lines}`;
      }
      if (ctx.catalogHonestyNotice === 'NO_SALES_YET') {
        return isEn
          ? `These newly launched items do not have recorded sales yet. Here are the latest items currently available:\n${lines}`
          : `Hiện tại các sản phẩm mới lên kệ **chưa ghi nhận lượt bán** nào. Dưới đây là các mẫu mới nhất đang mở bán để bạn tham khảo:\n${lines}`;
      }
      if (ctx.catalogHonestyNotice === 'NO_SALE_ITEMS') {
        return isEn
          ? `There are currently no discounted products on sale. Here are our latest regular-priced items:\n${lines}`
          : `Hiện tại chưa có sản phẩm nào đang giảm giá trực tiếp. Bạn có thể tham khảo các mẫu mới nhất và áp mã \`FITVISION50\` khi thanh toán:\n${lines}`;
      }
      if (ctx.catalogHonestyNotice === 'NO_FILTER_MATCH') {
        return isEn
          ? `I could not find an exact match for your price/category filter, so here are the closest options currently in stock:\n${lines}`
          : `Hiện chưa có sản phẩm khớp chính xác bộ lọc giá/danh mục bạn vừa chọn. Dưới đây là các mẫu gần nhất đang có sẵn:\n${lines}`;
      }

      if (ctx.catalogIntent === 'newest') {
        return isEn
          ? `Here are the **newest products** just added to FitVision 3D:\n${lines}`
          : `Dưới đây là các **sản phẩm mới nhất** vừa được cập nhật trên FitVision 3D:\n${lines}`;
      }
      if (ctx.catalogIntent === 'top_rated') {
        return isEn
          ? `Here are our **highest-rated products** based on verified buyer reviews:\n${lines}`
          : `Dưới đây là các sản phẩm có **đánh giá cao nhất** từ khách đã mua hàng:\n${lines}`;
      }
      if (ctx.catalogIntent === 'bestseller') {
        return isEn
          ? `Here are the **top best-selling products** on FitVision 3D right now:\n${lines}`
          : `Dưới đây là **top sản phẩm bán chạy nhất** hiện tại trên FitVision 3D:\n${lines}`;
      }
      if (ctx.catalogIntent === 'on_sale') {
        return isEn
          ? `Here are the products currently **on sale**:\n${lines}`
          : `Dưới đây là các sản phẩm **đang giảm giá** hấp dẫn nhất hiện tại:\n${lines}`;
      }
      if (ctx.catalogIntent === 'cheapest') {
        return isEn
          ? `Here are the **most affordable products** currently available:\n${lines}`
          : `Dưới đây là các sản phẩm có **mức giá tốt (rẻ nhất)** hiện tại:\n${lines}`;
      }
      if (ctx.catalogIntent === 'most_expensive') {
        return isEn
          ? `Here are our **premium / highest-priced** items currently available:\n${lines}`
          : `Dưới đây là các sản phẩm **phân khúc cao cấp nhất** hiện có trên sàn:\n${lines}`;
      }

      return isEn
        ? `Here are the matching products currently available on FitVision 3D:\n${lines}`
        : `Dưới đây là các sản phẩm phù hợp đang mở bán trên FitVision 3D:\n${lines}`;
    }

    if (ctx.measurements && ctx.measurements.chest_cm > 0) {
      const chest = ctx.measurements.chest_cm;
      const suggested = chest < 88 ? 'S' : chest < 95 ? 'M' : chest < 102 ? 'L' : 'XL';
      return isEn
        ? `Based on your saved profile (Chest **${chest} cm**, Waist **${ctx.measurements.waist_cm} cm**), I recommend size **${suggested}** for shirts/blazers with comfortable Ease Allowance. You can update your scan anytime at [3D AI Scan here](/dashboard).`
        : `Dựa trên hồ sơ số đo của bạn (Ngực **${chest} cm**, Eo **${ctx.measurements.waist_cm} cm**), mình gợi ý size **${suggested}** cho áo sơ mi/blazer để đảm bảo độ cử động thoải mái chuẩn ISO 8559. Bạn có thể đo lại bất cứ lúc nào tại [Quét AI 3D tại đây](/dashboard).`;
    }

    return isEn
      ? 'I can help you pick the right size, pair outfits, check your orders, or explain our 1,000,000 VND Freeship & 3D ISO 8559 Fit policy. Share your height & weight or try our [3D AI Scan here](/dashboard)!'
      : 'Mình có thể tư vấn chọn size vừa vặn, gợi ý phối đồ, kiểm tra đơn hàng của bạn hoặc giải đáp chính sách Freeship từ 1.000.000₫. Bạn cứ nhắn chiều cao, cân nặng (VD: `1m68 54kg`) hoặc thử [Quét AI 3D tại đây](/dashboard) để có số đo chính xác nhất!';
  },
};
