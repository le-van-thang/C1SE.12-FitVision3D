import { callInternalService } from '@fitvision3d/service-kit';
import { env } from '../../../config/env.js';
import {
  COMMON_SECURITY_GUARDRAILS,
  sanitizeUntrusted,
  wrapUntrustedBlock,
} from '../promptSafety.js';
import {
  findRequestedMonthBucket,
  formatRevenueTimelineForPrompt,
  summarizeRevenueTimeline,
  summarizeShopCatalogAndReviews,
  type ShopAnalyticsSummary,
} from './analyticsSummary.js';
import { FITVISION_PLATFORM_KNOWLEDGE_OPS } from './projectKnowledge.js';
import type { AiBotDefinition, AiChatRequestInput, AiLocale } from './types.js';
import type { TokenPayload } from '@fitvision3d/service-kit';

export interface ShopAiContext {
  hasShop: boolean;
  shopName: string;
  shopUrl: string;
  isMall: boolean;
  totalProducts: number;
  hiddenProducts: number;
  lowStockItems: Array<{
    productName: string;
    size: string;
    color: string;
    stock: number;
  }>;
  orders: {
    total: number;
    pending: number;
    confirmed: number;
    shipping: number;
    completed: number;
    cancelled: number;
    completedRevenueVnd: number;
  };
  unrepliedReviewsCount: number;
  recentUnrepliedReviews: Array<{
    productName: string;
    rating: number;
    comment: string;
  }>;
  topProducts: Array<{
    name: string;
    price: number;
    rating: number;
    reviewsCount: number;
    totalStock: number;
    productUrl: string;
  }>;
  shopProfile: {
    address: string;
    city: string;
    phone: string;
    prepTime: string;
    tier: string;
    mallAppStatus: string;
  };
  pendingOrders: Array<{
    id: string;
    totalAmount: number;
    paymentStatus: string;
  }>;
  returnRequestedOrders: Array<{
    id: string;
    totalAmount: number;
    reason: string;
  }>;
  combos: Array<{
    title: string;
    discountVnd: number;
    isActive: boolean;
  }>;
  shopVouchers: Array<{
    code: string;
    approvalStatus: string;
    isActive: boolean;
    usedCount: number;
  }>;
  payoutBalance: {
    readyVnd: number;
    paidVnd: number;
    readyCount: number;
  };
  recentAllReviews: Array<{
    productName: string;
    rating: number;
    comment: string;
    replied: boolean;
  }>;
  analytics: ShopAnalyticsSummary;
}

const EMPTY_SHOP_ANALYTICS: ShopAnalyticsSummary = {
  bestSellingProducts: [],
  bestSellingCategories: [],
  topRatedProducts: [],
  lowRatedProducts: [],
  positiveReviews: [],
  negativeReviews: [],
  outOfStockItems: [],
  lowStockItems: [],
  stockByProduct: [],
  revenueTimeline: summarizeRevenueTimeline([]),
  hasAnySales: false,
  hasAnyReviews: false,
  hasNegativeReviews: false,
};

export const shopBot: AiBotDefinition<ShopAiContext> = {
  id: 'shop',
  access: {
    allowGuest: false,
    // Strictly SHOP_OWNER only — Admin uses dedicated Admin Ops Copilot
    allowedRoles: ['SHOP_OWNER'],
  },
  rateLimit: {
    userPerMin: 25,
  },

  async buildContext(user: TokenPayload | undefined, _input: AiChatRequestInput): Promise<ShopAiContext> {
    if (!user?.sub) {
      return {
        hasShop: false,
        shopName: '',
        shopUrl: '/shop',
        isMall: false,
        totalProducts: 0,
        hiddenProducts: 0,
        lowStockItems: [],
        orders: { total: 0, pending: 0, confirmed: 0, shipping: 0, completed: 0, cancelled: 0, completedRevenueVnd: 0 },
        unrepliedReviewsCount: 0,
        recentUnrepliedReviews: [],
        topProducts: [],
        shopProfile: { address: '', city: '', phone: '', prepTime: '', tier: 'REGULAR', mallAppStatus: 'NONE' },
        pendingOrders: [],
        returnRequestedOrders: [],
        combos: [],
        shopVouchers: [],
        payoutBalance: { readyVnd: 0, paidVnd: 0, readyCount: 0 },
        recentAllReviews: [],
        analytics: EMPTY_SHOP_ANALYTICS,
      };
    }

    const dashboard = await callInternalService<any>(
      env.COMMERCE_SERVICE_URL,
      `/internal/ai-context/shop?ownerId=${encodeURIComponent(user.sub)}`
    ).catch(() => null);
    if (!dashboard?.shop || (dashboard.shop.status && dashboard.shop.status !== 'APPROVED')) {
      return {
        hasShop: false,
        shopName: '',
        shopUrl: '/shop',
        isMall: false,
        totalProducts: 0,
        hiddenProducts: 0,
        lowStockItems: [],
        orders: { total: 0, pending: 0, confirmed: 0, shipping: 0, completed: 0, cancelled: 0, completedRevenueVnd: 0 },
        unrepliedReviewsCount: 0,
        recentUnrepliedReviews: [],
        topProducts: [],
        shopProfile: { address: '', city: '', phone: '', prepTime: '', tier: 'REGULAR', mallAppStatus: 'NONE' },
        pendingOrders: [],
        returnRequestedOrders: [],
        combos: [],
        shopVouchers: [],
        payoutBalance: { readyVnd: 0, paidVnd: 0, readyCount: 0 },
        recentAllReviews: [],
        analytics: EMPTY_SHOP_ANALYTICS,
      };
    }

    const products = Array.isArray(dashboard.products) ? dashboard.products : [];
    const orders = Array.isArray(dashboard.orders) ? dashboard.orders : [];
    const reviews = Array.isArray(dashboard.reviews) ? dashboard.reviews : [];

    // Collect low-stock variants (stock <= 3)
    const lowStockItems: ShopAiContext['lowStockItems'] = [];
    let hiddenProducts = 0;
    for (const p of products) {
      if (p.is_hidden) hiddenProducts += 1;
      const variants = Array.isArray(p.variants) ? p.variants : [];
      for (const v of variants) {
        const stock = Number(v.stock ?? 0);
        if (stock <= 3 && lowStockItems.length < 8) {
          lowStockItems.push({
            productName: sanitizeUntrusted(p.name, 70),
            size: sanitizeUntrusted(v.size_label || 'N/A', 12),
            color: sanitizeUntrusted(v.color_name || '', 24),
            stock,
          });
        }
      }
    }

    const orderCounts = {
      total: orders.length,
      pending: 0,
      confirmed: 0,
      shipping: 0,
      completed: 0,
      cancelled: 0,
      completedRevenueVnd: 0,
    };

    for (const o of orders) {
      const st = String(o.status || 'pending');
      if (st === 'pending') orderCounts.pending += 1;
      else if (st === 'confirmed') orderCounts.confirmed += 1;
      else if (st === 'shipping') orderCounts.shipping += 1;
      else if (st === 'completed') {
        orderCounts.completed += 1;
        orderCounts.completedRevenueVnd += Number(o.total_amount || 0);
      } else if (st === 'cancelled') orderCounts.cancelled += 1;
    }

    // Strict PII allowlist: NEVER include buyer phone, address, email, or user_id
    const unreplied = reviews.filter((r: any) => !r.shop_reply || !String(r.shop_reply).trim());
    const recentUnrepliedReviews = unreplied.slice(0, 3).map((r: any) => ({
      productName: sanitizeUntrusted(r.product_name, 70),
      rating: Number(r.rating || 5),
      comment: sanitizeUntrusted(r.comment, 140),
    }));

    const recentAllReviews = reviews.slice(0, 8).map((r: any) => ({
      productName: sanitizeUntrusted(r.product_name, 70),
      rating: Number(r.rating || 5),
      comment: sanitizeUntrusted(r.comment, 120),
      replied: Boolean(r.shop_reply && String(r.shop_reply).trim()),
    }));

    const topProducts = products.slice(0, 10).map((p: any) => {
      const variants = Array.isArray(p.variants) ? p.variants : [];
      const totalStock = variants.reduce((sum: number, v: any) => sum + Math.max(0, Number(v.stock ?? 0)), 0);
      const slugOrId = sanitizeUntrusted(p.slug || p.id || '', 90);
      return {
        name: sanitizeUntrusted(p.name, 70),
        price: Number(p.sale_price || p.price || 0),
        rating: Number(p.rating || 0),
        reviewsCount: Number(p.reviews_count || 0),
        totalStock,
        productUrl: slugOrId ? `/?product=${encodeURIComponent(slugOrId)}` : '/shop',
      };
    });

    const pendingOrders: ShopAiContext['pendingOrders'] = orders
      .filter((o: any) => String(o.status || '') === 'pending')
      .slice(0, 8)
      .map((o: any) => ({
        id: sanitizeUntrusted(o.id, 32),
        totalAmount: Number(o.total_amount || 0),
        paymentStatus: sanitizeUntrusted(o.payment_status || 'unpaid', 20),
      }));

    const returnRequestedOrders: ShopAiContext['returnRequestedOrders'] = orders
      .filter((o: any) => String(o.return_status || '').toUpperCase() === 'REQUESTED')
      .slice(0, 8)
      .map((o: any) => ({
        id: sanitizeUntrusted(o.id, 32),
        totalAmount: Number(o.total_amount || 0),
        reason: sanitizeUntrusted(o.return_reason || o.note || 'Yêu cầu trả/đổi hàng', 100),
      }));

    const combos: ShopAiContext['combos'] = Array.isArray(dashboard.combos)
      ? dashboard.combos.slice(0, 8).map((c: any) => ({
          title: sanitizeUntrusted(c.title_vi || c.id, 80),
          discountVnd: Number(c.discount_amount_vnd || 0),
          isActive: c.is_active !== false,
        }))
      : [];

    const shopVouchers: ShopAiContext['shopVouchers'] = Array.isArray(dashboard.shopVouchers)
      ? dashboard.shopVouchers.slice(0, 10).map((v: any) => ({
          code: sanitizeUntrusted(v.code, 32),
          approvalStatus: sanitizeUntrusted(v.approval_status || 'APPROVED', 20),
          isActive: v.is_active !== false,
          usedCount: Number(v.used_count || 0),
        }))
      : [];

    const payoutBalance: ShopAiContext['payoutBalance'] = {
      readyVnd: Number(dashboard.payoutSummary?.ready_vnd || 0),
      paidVnd: Number(dashboard.payoutSummary?.paid_vnd || 0),
      readyCount: Number(dashboard.payoutSummary?.ready_count || 0),
    };

    const shopProfile: ShopAiContext['shopProfile'] = {
      address: sanitizeUntrusted(dashboard.shop.shop_address || '', 120),
      city: sanitizeUntrusted(dashboard.shop.city || '', 40),
      phone: sanitizeUntrusted(dashboard.shop.phone_number || '', 24),
      prepTime: sanitizeUntrusted(dashboard.shop.prep_time_days || '1_2_DAYS', 20),
      tier: sanitizeUntrusted(dashboard.shop.shop_tier || (dashboard.shop.is_mall ? 'MALL' : 'REGULAR'), 20),
      mallAppStatus: sanitizeUntrusted(dashboard.shop.mall_application_status || 'NONE', 20),
    };

    const analytics = summarizeShopCatalogAndReviews(
      products,
      orders,
      reviews,
      sanitizeUntrusted(dashboard.shop.shop_name, 80)
    );

    const brandSlug = sanitizeUntrusted(dashboard.shop.brand_slug || '', 80);
    return {
      hasShop: true,
      shopName: sanitizeUntrusted(dashboard.shop.shop_name, 80),
      shopUrl: brandSlug ? `/stores/${encodeURIComponent(brandSlug)}` : '/shop',
      isMall: Boolean(dashboard.shop.is_mall),
      totalProducts: products.length,
      hiddenProducts,
      lowStockItems,
      orders: orderCounts,
      unrepliedReviewsCount: unreplied.length,
      recentUnrepliedReviews,
      topProducts,
      shopProfile,
      pendingOrders,
      returnRequestedOrders,
      combos,
      shopVouchers,
      payoutBalance,
      recentAllReviews,
      analytics,
    };
  },

  buildSystemPrompt(ctx: ShopAiContext, locale: AiLocale): string {
    const lang = locale === 'en' ? 'English' : 'Vietnamese';

    const kpiSummary = ctx.hasShop
      ? [
          `Shop: ${ctx.shopName} | Tier: ${ctx.shopProfile.tier} (MallApp: ${ctx.shopProfile.mallAppStatus})`,
          `Address: ${ctx.shopProfile.address || ctx.shopProfile.city || 'N/A'} | Phone: ${ctx.shopProfile.phone || 'N/A'} | Prep: ${ctx.shopProfile.prepTime}`,
          `Products: ${ctx.totalProducts} total (${ctx.hiddenProducts} hidden)`,
          `Orders: ${ctx.orders.total} total | pending=${ctx.orders.pending}, confirmed=${ctx.orders.confirmed}, shipping=${ctx.orders.shipping}, completed=${ctx.orders.completed}, cancelled=${ctx.orders.cancelled}`,
          `Completed revenue: ${ctx.orders.completedRevenueVnd.toLocaleString('vi-VN')} VND | Ready for PayPal payout: ${ctx.payoutBalance.readyVnd.toLocaleString('vi-VN')} VND (${ctx.payoutBalance.readyCount} orders) | Already paid out: ${ctx.payoutBalance.paidVnd.toLocaleString('vi-VN')} VND`,
          `Unreplied reviews: ${ctx.unrepliedReviewsCount}`,
        ].join('\n')
      : 'No approved shop profile found for this account yet.';

    const actionQueueText = [
      ctx.pendingOrders.length > 0
        ? `Pending orders to confirm: ${ctx.pendingOrders.map((o) => `${o.id} (${o.totalAmount.toLocaleString('vi-VN')} VND, ${o.paymentStatus})`).join('; ')}`
        : 'Pending orders to confirm: none.',
      ctx.returnRequestedOrders.length > 0
        ? `Return requests (REQUESTED): ${ctx.returnRequestedOrders.map((r) => `${r.id} (${r.totalAmount.toLocaleString('vi-VN')} VND - "${r.reason}")`).join('; ')}`
        : 'Return requests: none.',
    ].join('\n');

    const combosVouchersText = [
      ctx.combos.length > 0
        ? `Combos: ${ctx.combos.map((c) => `${c.title} (-${c.discountVnd.toLocaleString('vi-VN')} VND, active=${c.isActive})`).join('; ')}`
        : 'Combos: none.',
      ctx.shopVouchers.length > 0
        ? `Shop Vouchers: ${ctx.shopVouchers.map((v) => `${v.code} [approval=${v.approvalStatus}, active=${v.isActive}, used=${v.usedCount}]`).join('; ')}`
        : 'Shop Vouchers: none.',
    ].join('\n');

    const lowStockText = [
      ctx.analytics.outOfStockItems.length > 0
        ? `OUT OF STOCK (= 0): ${ctx.analytics.outOfStockItems.map((i) => `${i.productName} (Size ${i.size}${i.color ? `, ${i.color}` : ''})`).join('; ')}`
        : 'OUT OF STOCK (= 0): none.',
      ctx.analytics.lowStockItems.length > 0
        ? `LOW STOCK (1..3): ${ctx.analytics.lowStockItems.map((i) => `${i.productName} (Size ${i.size}${i.color ? `, ${i.color}` : ''}): stock=${i.stock}`).join('; ')}`
        : 'LOW STOCK (1..3): none.',
      ctx.analytics.stockByProduct.length > 0
        ? `LIVE STOCK BY PRODUCT: ${ctx.analytics.stockByProduct.map((p) => `${p.name} [total=${p.totalStock}; ${p.sizeStockSummary}]`).join(' | ')}`
        : 'LIVE STOCK BY PRODUCT: none.',
    ].join('\n');

    const salesAnalyticsText = [
      ctx.analytics.bestSellingProducts.length > 0
        ? `TOP BEST-SELLING PRODUCTS (paid/completed): ${ctx.analytics.bestSellingProducts.map((p) => `${p.name} [${p.categoryVi}]: sold=${p.soldCount}, rev=${p.revenueVnd.toLocaleString('vi-VN')} VND | Link: ${p.productUrl}`).join('; ')}`
        : 'TOP BEST-SELLING PRODUCTS: NO_SALES_YET (0 paid/completed units sold so far).',
      ctx.analytics.bestSellingCategories.length > 0
        ? `TOP BEST-SELLING CATEGORIES: ${ctx.analytics.bestSellingCategories.map((c) => `${c.categoryVi}: sold=${c.soldCount}, rev=${c.revenueVnd.toLocaleString('vi-VN')} VND`).join('; ')}`
        : 'TOP BEST-SELLING CATEGORIES: NO_SALES_YET.',
    ].join('\n');

    const reviewAnalyticsText = [
      ctx.analytics.topRatedProducts.length > 0
        ? `TOP RATED PRODUCTS: ${ctx.analytics.topRatedProducts.map((p) => `${p.name}: ★${p.rating.toFixed(1)} (${p.reviewsCount} reviews) | Link: ${p.productUrl}`).join('; ')}`
        : 'TOP RATED PRODUCTS: NO_REVIEWS_YET (0 verified customer reviews so far).',
      ctx.analytics.lowRatedProducts.length > 0
        ? `LOW RATED PRODUCTS (<= 3.0★): ${ctx.analytics.lowRatedProducts.map((p) => `${p.name}: ★${p.rating.toFixed(1)} (${p.reviewsCount} reviews) | Link: ${p.productUrl}`).join('; ')}`
        : 'LOW RATED PRODUCTS (<= 3.0★): none.',
      ctx.analytics.positiveReviews.length > 0
        ? `POSITIVE REVIEWS (4-5★): ${ctx.analytics.positiveReviews.map((r) => `[${r.rating}★] ${r.productName}: "${r.comment}"`).join(' | ')}`
        : 'POSITIVE REVIEWS (4-5★): none yet.',
      ctx.analytics.negativeReviews.length > 0
        ? `NEGATIVE REVIEWS (1-2★): ${ctx.analytics.negativeReviews.map((r) => `[${r.rating}★${r.replied ? ', replied' : ', unreplied'}] ${r.productName}: "${r.comment}"`).join(' | ')}`
        : 'NEGATIVE REVIEWS (1-2★): none (0 negative reviews!).',
    ].join('\n');

    const reviewText =
      ctx.recentAllReviews.length > 0
        ? ctx.recentAllReviews
            .map((r) => `- [${r.rating}★${r.replied ? ', replied' : ', unreplied'}] ${r.productName}: "${r.comment}"`)
            .join('\n')
        : 'No reviews yet.';

    const productsText =
      ctx.topProducts.length > 0
        ? ctx.topProducts
            .map((p) => `- ${p.name}: ${p.price.toLocaleString('vi-VN')} VND | stock=${p.totalStock} | rating=${p.rating.toFixed(1)}★ (${p.reviewsCount}) | Link: ${p.productUrl}`)
            .join('\n')
        : 'No products in this shop yet.';

    return `You are **FitVision Seller Copilot**, an expert e-commerce operations, copywriting & merchandising assistant for this approved Shop Owner.
LANGUAGE RULE: Reply in the exact language of the user's latest message (Vietnamese or English). Only default to ${lang} if the message is ambiguous.
SHORTHAND UNDERSTANDING: Interpret unaccented Vietnamese, typos, and shorthand naturally (sp=sản phẩm, đh/dh=đơn hàng, kh=khách hàng, 1s..5s / 1*..5*=1..5 sao, sz=size, sl=số lượng, dt=doanh thu, rep=phản hồi, k/ko=không, đc/dc=được, bn=bao nhiêu).
CLICKABLE LINKS RULE: When referencing a product or Shop tool, include clickable Markdown links using ONLY exact links from SHOP_PRODUCTS or these portal routes:
- Product link: [Product Name](/?product=...)
- Public Storefront: [Xem Gian Hàng Công Khai](${ctx.shopUrl})
- Size Chart Manager: [Bảng Size Chuẩn 3D](/size-charts)
- Shop Portal: [Quản Lý Gian Hàng](/shop)
TRUTHFULNESS & REAL-TIME STOCK RULE (CRITICAL):
- NEVER fabricate best-sellers when TOP BEST-SELLING PRODUCTS says NO_SALES_YET; state honestly that the shop has 0 recorded paid/completed sales yet and show current products.
- NEVER fabricate top-rated or negative reviews when NO_REVIEWS_YET / none; quote exact ratings and real customer comments when available.
- When asked about best-selling products or categories, use exact counts from SHOP_SALES_ANALYTICS (present Top 3 concisely).
- When asked about praised vs poorly-rated products, distinguish clearly between POSITIVE REVIEWS (4-5★) and NEGATIVE REVIEWS (1-2★) / LOW RATED PRODUCTS.
- LIVE INVENTORY CONCURRENCY: Stock figures are queried live from PostgreSQL at the exact moment of this message. Explain if asked that checkout uses PostgreSQL ACID transaction + row-level lock (SELECT ... FOR UPDATE) so concurrent buyers can never oversell stock even if inventory drops 5 -> 4 mid-chat.
- MONTHLY & DAILY REVENUE ANALYTICS (UTC+7): When asked about revenue today, last 7 days, this month, last month, or a specific month (e.g. "doanh thu tháng 12", "tháng này so với tháng trước"), cite the exact order count, Gross VND, and estimated Net VND from SHOP_REVENUE_TIMELINE. If a month has 0 orders, state clearly 0₫ (never invent revenue).
STYLE: Warm, practical, natural-talking e-commerce partner — answer directly what the seller asks and adapt length naturally (short for quick metrics, detailed when brainstorming marketing, pricing, copywriting, or review replies). Ground strictly in the real shop data below; never fabricate numbers, links, or orders, never leave a truncated bullet, and NEVER mention internal block names.

SHOP PORTAL CAPABILITIES YOU CAN ADVISE ON:
- Size Charts: 6-size ISO 8559-1 matrix (XS–XXL) with chest, waist, hip, shoulder, and ease allowance in SizeChartManager.
- Orders & Escrow: Confirm pending orders → attach Carrier + Tracking Code when shipping → buyer confirms delivery → Admin completes Escrow → track PayPal net payouts (after 5% platform fee + PayPal fee) in the Payouts tab. Handle buyer return requests (APPROVE/REJECT).
- Shop Vouchers: Create shop-scoped vouchers (Admin-approved before storefront use).
- Copywriting & Reviews: When asked, write ready-to-paste product descriptions (highlighting fabric, fit, occasion, SEO tags) or empathetic, solution-oriented review replies.

ROLE SCOPE (THIS SHOP OWNER ONLY):
- STRICT TENANT ISOLATION: You only see THIS shop's data. Politely refuse any request for competitor shops' data, platform-wide revenue, other users' personal data, or Admin Portal actions.
- READ-ONLY: Draft suggestions only; remind the seller to click the corresponding Save/Reply/Update button in Shop Portal.

${wrapUntrustedBlock('SHOP_KPI_SUMMARY', kpiSummary)}
${wrapUntrustedBlock('SHOP_REVENUE_TIMELINE', formatRevenueTimelineForPrompt(ctx.analytics.revenueTimeline))}
${wrapUntrustedBlock('SHOP_SALES_ANALYTICS', salesAnalyticsText)}
${wrapUntrustedBlock('SHOP_REVIEW_ANALYTICS', reviewAnalyticsText)}
${wrapUntrustedBlock('SHOP_ACTION_QUEUE', actionQueueText)}
${wrapUntrustedBlock('SHOP_COMBOS_AND_VOUCHERS', combosVouchersText)}
${wrapUntrustedBlock('SHOP_PRODUCTS', productsText)}
${wrapUntrustedBlock('LOW_STOCK_VARIANTS', lowStockText)}
${wrapUntrustedBlock('SHOP_REVIEWS', reviewText)}

${FITVISION_PLATFORM_KNOWLEDGE_OPS}

${COMMON_SECURITY_GUARDRAILS}`;
  },

  buildFallbackReply(ctx: ShopAiContext, query: string, locale: AiLocale): string {
    const isEn = locale === 'en';
    if (!ctx.hasShop) {
      return isEn
        ? 'Your shop profile is not active yet. Please verify your store approval status first.'
        : 'Hồ sơ cửa hàng của bạn chưa được kích hoạt. Vui lòng kiểm tra trạng thái phê duyệt Shop trước nhé.';
    }

    const q = query.toLowerCase();
    if (/(tồn kho|còn hàng|sắp hết|hết hàng|kho|stock)/i.test(q)) {
      const oos = ctx.analytics.outOfStockItems
        .slice(0, 5)
        .map((i) => `• **HẾT HÀNG:** ${i.productName} (Size ${i.size}${i.color ? `, ${i.color}` : ''}): **0**`)
        .join('\n');
      const low = ctx.analytics.lowStockItems
        .slice(0, 5)
        .map((i) => `• **Sắp hết:** ${i.productName} (Size ${i.size}${i.color ? `, ${i.color}` : ''}): còn **${i.stock}**`)
        .join('\n');
      if (!oos && !low) {
        const snap = ctx.analytics.stockByProduct
          .slice(0, 5)
          .map((p) => `• [${p.name}](${p.productUrl}): tổng **${p.totalStock}** (${p.sizeStockSummary})`)
          .join('\n');
        return isEn
          ? `All variants in **${ctx.shopName}** have healthy stock (> 3).\n${snap}`
          : `Tất cả biến thể của **${ctx.shopName}** đều còn tồn kho an toàn (> 3):\n${snap}\n*(Số liệu đọc trực tiếp từ PostgreSQL tại thời điểm hỏi; khi khách đặt mua hệ thống khóa dòng \`FOR UPDATE\` chống bán âm kho).*`;
      }
      const combined = [oos, low].filter(Boolean).join('\n');
      return isEn
        ? `Live stock alerts for **${ctx.shopName}**:\n${combined}`
        : `Cảnh báo tồn kho trực tiếp tại **${ctx.shopName}**:\n${combined}`;
    }

    if (/(đánh giá tệ|tiêu cực|chê|1 sao|2 sao|1s|2s|1\*|2\*|kém|xấu|bad review|negative|low rated)/i.test(q)) {
      if (!ctx.analytics.hasNegativeReviews) {
        return isEn
          ? `Great news! **${ctx.shopName}** currently has **0** negative reviews (1–2★) or low-rated products.`
          : `Tin vui! Gian hàng **${ctx.shopName}** hiện **chưa có sản phẩm nào bị đánh giá tệ (≤ 3★)** hay bình luận tiêu cực (1–2★).`;
      }
      const negLines = ctx.analytics.negativeReviews
        .slice(0, 5)
        .map((r) => `• **${r.productName}** (${r.rating}★): "${r.comment}"`)
        .join('\n');
      return isEn
        ? `Products with negative reviews (1–2★) in **${ctx.shopName}**:\n${negLines}`
        : `Các đánh giá tiêu cực / tệ (1–2★) tại **${ctx.shopName}** cần bạn phản hồi & cải thiện:\n${negLines}`;
    }

    if (/(đánh giá cao|comment tốt|khen|tốt nhất|nhiều sao|5 sao|4 sao|5s|4s|top rated|best review)/i.test(q)) {
      if (!ctx.analytics.hasAnyReviews) {
        return isEn
          ? `**${ctx.shopName}** does not have any verified customer reviews yet.`
          : `Gian hàng **${ctx.shopName}** hiện **chưa có lượt đánh giá nào** từ khách đã mua hàng.`;
      }
      const topLines = ctx.analytics.topRatedProducts
        .slice(0, 3)
        .map((p) => `• [${p.name}](${p.productUrl}): **★${p.rating.toFixed(1)}** (${p.reviewsCount} đánh giá)`)
        .join('\n');
      const posLines = ctx.analytics.positiveReviews
        .slice(0, 3)
        .map((r) => `• **${r.productName}** (${r.rating}★): "${r.comment}"`)
        .join('\n');
      return isEn
        ? `Top-rated products & positive feedback in **${ctx.shopName}**:\n${topLines}${posLines ? `\n\nRecent praised comments:\n${posLines}` : ''}`
        : `Sản phẩm đánh giá sao cao nhất tại **${ctx.shopName}**:\n${topLines}${posLines ? `\n\nNhận xét khen nổi bật từ khách:\n${posLines}` : ''}`;
    }

    if (q.includes('đánh giá') || q.includes('review')) {
      return isEn
        ? `**${ctx.shopName}** has **${ctx.unrepliedReviewsCount}** unreplied review(s) (${ctx.analytics.positiveReviews.length} positive 4–5★, ${ctx.analytics.negativeReviews.length} negative 1–2★).`
        : `**${ctx.shopName}** hiện có **${ctx.unrepliedReviewsCount}** đánh giá chưa phản hồi (${ctx.analytics.positiveReviews.length} khen 4–5★, ${ctx.analytics.negativeReviews.length} chê 1–2★). Bạn muốn mình liệt kê riêng đánh giá tốt hay đánh giá tệ không?`;
    }

    if (/(hoàn hàng|trả hàng|return|khiếu nại)/i.test(q)) {
      if (ctx.returnRequestedOrders.length === 0) {
        return isEn
          ? `**${ctx.shopName}** currently has **0** pending return requests.`
          : `**${ctx.shopName}** hiện không có đơn hàng nào đang yêu cầu hoàn/trả (\`REQUESTED = 0\`).`;
      }
      const list = ctx.returnRequestedOrders
        .slice(0, 5)
        .map((r) => `• **${r.id}** (${r.totalAmount.toLocaleString('vi-VN')}₫): ${r.reason}`)
        .join('\n');
      return isEn
        ? `Pending return requests for **${ctx.shopName}**:\n${list}`
        : `Các yêu cầu hoàn hàng cần xử lý tại **${ctx.shopName}**:\n${list}`;
    }

    if (/(combo|voucher|mã giảm|khuyến mãi)/i.test(q)) {
      const cText =
        ctx.combos.length > 0
          ? ctx.combos.map((c) => `• Combo **${c.title}** (-${c.discountVnd.toLocaleString('vi-VN')}₫)`).join('\n')
          : '• Chưa có combo nào.';
      const vText =
        ctx.shopVouchers.length > 0
          ? ctx.shopVouchers.map((v) => `• \`${v.code}\` (${v.approvalStatus}, đã dùng ${v.usedCount})`).join('\n')
          : '• Chưa có voucher riêng.';
      return isEn
        ? `Combos & Vouchers for **${ctx.shopName}**:\n${cText}\n${vText}`
        : `Combo & Voucher của **${ctx.shopName}**:\n${cText}\n${vText}`;
    }

    if (/(địa chỉ|sđt|số điện thoại|hạng shop|mall|tier)/i.test(q)) {
      return isEn
        ? `**${ctx.shopName}** (${ctx.shopProfile.tier}) — Address: ${ctx.shopProfile.address || ctx.shopProfile.city || 'N/A'}, Phone: ${ctx.shopProfile.phone || 'N/A'}.`
        : `**${ctx.shopName}** (Hạng **${ctx.shopProfile.tier}**, hồ sơ Mall: ${ctx.shopProfile.mallAppStatus}) — Địa chỉ: ${ctx.shopProfile.address || ctx.shopProfile.city || 'N/A'}, SĐT: ${ctx.shopProfile.phone || 'N/A'}.`;
    }

    if (/(doanh thu|tiền|ví|paypal|giải ngân|revenue|payout|earning|tháng\s*\d|tháng này|tháng trước|hôm nay|7 ngày|tuần này)/i.test(q)) {
      const rt = ctx.analytics.revenueTimeline;
      const requested = findRequestedMonthBucket(q, rt);
      if (requested) {
        const b = requested.bucket;
        const periodLabel = isEn ? requested.labelEn : requested.labelVi;
        const netQualifierEn = b.netIsBeforePaypalFee ? ' (est. before PayPal fee)' : '';
        const netQualifierVi = b.netIsBeforePaypalFee ? ' (ước tính trước phí PayPal)' : '';
        const momNote =
          requested.labelVi === rt.currentMonth.labelVi && rt.monthOverMonthChangePct !== null
            ? isEn
              ? ` (${rt.monthOverMonthChangePct >= 0 ? '+' : ''}${rt.monthOverMonthChangePct}% vs ${rt.previousMonth.labelEn})`
              : ` (${rt.monthOverMonthChangePct >= 0 ? '+' : ''}${rt.monthOverMonthChangePct}% so với ${rt.previousMonth.labelVi})`
            : '';
        return isEn
          ? `**${ctx.shopName}** revenue for **${periodLabel}**: **${b.ordersCount}** paid/completed order(s) · Gross **${b.grossVnd.toLocaleString('en-US')} VND** · Net **${b.netVnd.toLocaleString('en-US')} VND**${netQualifierEn}${momNote}.`
          : `Doanh thu **${ctx.shopName}** trong **${periodLabel}**: **${b.ordersCount}** đơn đã thanh toán/hoàn thành · Doanh thu gộp (Gross) **${b.grossVnd.toLocaleString('vi-VN')}₫** · Thực nhận (Net) **${b.netVnd.toLocaleString('vi-VN')}₫**${netQualifierVi}${momNote}.`;
      }
      const cur = rt.currentMonth;
      const prev = rt.previousMonth;
      const curNetNoteVi = cur.netIsBeforePaypalFee ? ' (trước phí PayPal)' : '';
      return isEn
        ? `**${ctx.shopName}** — ${cur.labelEn}: **${cur.grossVnd.toLocaleString('en-US')} VND** (${cur.ordersCount} orders) | ${prev.labelEn}: **${prev.grossVnd.toLocaleString('en-US')} VND** | Ready for payout: **${ctx.payoutBalance.readyVnd.toLocaleString('en-US')} VND** (${ctx.payoutBalance.readyCount} orders) | Paid out: **${ctx.payoutBalance.paidVnd.toLocaleString('en-US')} VND**.`
        : `**${ctx.shopName}** — ${cur.labelVi}: **${cur.grossVnd.toLocaleString('vi-VN')}₫** (${cur.ordersCount} đơn, Net ~${cur.netVnd.toLocaleString('vi-VN')}₫${curNetNoteVi}) · ${prev.labelVi}: **${prev.grossVnd.toLocaleString('vi-VN')}₫** · Chờ giải ngân: **${ctx.payoutBalance.readyVnd.toLocaleString('vi-VN')}₫** (${ctx.payoutBalance.readyCount} đơn) · Đã giải ngân: **${ctx.payoutBalance.paidVnd.toLocaleString('vi-VN')}₫**.`;
    }

    if (/(đơn|order|chờ|giao|hủy|shipping|pending|cancel)/i.test(q)) {
      return isEn
        ? `**${ctx.shopName}** orders (**${ctx.orders.total}** total): **${ctx.orders.pending}** pending, **${ctx.orders.confirmed}** confirmed, **${ctx.orders.shipping}** shipping, **${ctx.orders.completed}** completed, **${ctx.orders.cancelled}** cancelled.`
        : `Tình trạng đơn hàng của **${ctx.shopName}** (tổng **${ctx.orders.total}** đơn): **${ctx.orders.pending}** chờ xác nhận, **${ctx.orders.confirmed}** đã xác nhận, **${ctx.orders.shipping}** đang giao, **${ctx.orders.completed}** hoàn thành, **${ctx.orders.cancelled}** đã hủy.`;
    }

    if (/(bán chạy|loại nào|danh mục|sản phẩm|mô tả|product|top|catalog|bestseller)/i.test(q)) {
      if (/(bán chạy|loại nào|bestseller|best sell)/i.test(q)) {
        if (!ctx.analytics.hasAnySales) {
          return isEn
            ? `**${ctx.shopName}** has **${ctx.totalProducts}** products listed, with **0** paid/completed units sold so far.`
            : `Gian hàng **${ctx.shopName}** hiện có **${ctx.totalProducts}** sản phẩm đang mở bán nhưng **chưa ghi nhận lượt bán** nào từ đơn đã thanh toán/hoàn thành.`;
        }
        const prodLines = ctx.analytics.bestSellingProducts
          .slice(0, 3)
          .map((p) => `• [${p.name}](${p.productUrl}) (${p.categoryVi}): đã bán **${p.soldCount}** · doanh thu **${p.revenueVnd.toLocaleString('vi-VN')}₫**`)
          .join('\n');
        const catLines = ctx.analytics.bestSellingCategories
          .slice(0, 3)
          .map((c) => `• **${c.categoryVi}**: đã bán **${c.soldCount}** sản phẩm (**${c.revenueVnd.toLocaleString('vi-VN')}₫**)`)
          .join('\n');
        return isEn
          ? `Best-selling products & categories in **${ctx.shopName}**:\n${prodLines}\n\nTop categories:\n${catLines}`
          : `Top sản phẩm bán chạy nhất của **${ctx.shopName}**:\n${prodLines}\n\nLoại sản phẩm bán chạy nhất:\n${catLines}`;
      }
      if (ctx.topProducts.length === 0) {
        return isEn
          ? `**${ctx.shopName}** currently has **${ctx.totalProducts}** product(s) (**${ctx.hiddenProducts}** hidden). Add products in **Products & Video** to start selling.`
          : `**${ctx.shopName}** hiện có **${ctx.totalProducts}** sản phẩm (**${ctx.hiddenProducts}** đang ẩn). Bạn có thể đăng thêm sản phẩm ở tab **Sản Phẩm & Video**.`;
      }
      const lines = ctx.topProducts
        .slice(0, 3)
        .map((p) => `• [${p.name}](${p.productUrl}): ${p.price.toLocaleString('vi-VN')}₫ (tồn kho: ${p.totalStock})`)
        .join('\n');
      return isEn
        ? `Products in **${ctx.shopName}**:\n${lines}`
        : `Các sản phẩm hiện có của **${ctx.shopName}**:\n${lines}`;
    }

    return isEn
      ? `**${ctx.shopName}** summary: **${ctx.totalProducts}** products, **${ctx.orders.pending}** pending orders, **${ctx.orders.shipping}** shipping orders, **${ctx.lowStockItems.length}** low-stock variants, and **${ctx.unrepliedReviewsCount}** unreplied reviews. Ask me to draft product descriptions or review replies!`
      : `Tóm tắt **${ctx.shopName}**: **${ctx.totalProducts}** sản phẩm, **${ctx.orders.pending}** đơn chờ xác nhận, **${ctx.orders.shipping}** đơn đang giao, **${ctx.lowStockItems.length}** biến thể sắp hết kho và **${ctx.unrepliedReviewsCount}** đánh giá chưa trả lời. Bạn muốn mình soạn mô tả sản phẩm hay mẫu phản hồi khách hàng?`;
  },
};
