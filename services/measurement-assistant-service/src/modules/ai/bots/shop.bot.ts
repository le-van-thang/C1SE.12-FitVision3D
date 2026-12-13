import { callInternalService } from '@fitvision3d/service-kit';
import { env } from '../../../config/env.js';
import {
  COMMON_SECURITY_GUARDRAILS,
  sanitizeUntrusted,
  wrapUntrustedBlock,
} from '../promptSafety.js';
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
}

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

    const lowStockText =
      ctx.lowStockItems.length > 0
        ? ctx.lowStockItems
            .map((i) => `- ${i.productName} (Size ${i.size}${i.color ? `, ${i.color}` : ''}): stock=${i.stock}`)
            .join('\n')
        : 'All variants have healthy stock (> 3).';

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
STYLE: Actionable, concise (2–4 short sentences or at most 3 brief bullets unless drafting a full description/reply), and grounded strictly in the shop data below. Never fabricate numbers, links, or orders, and NEVER mention internal block names (like SHOP_KPI_SUMMARY or UNREPLIED_REVIEWS) in your reply.

SHOP PORTAL CAPABILITIES YOU CAN ADVISE ON:
- Size Charts: 6-size ISO 8559-1 matrix (XS–XXL) with chest, waist, hip, shoulder, and ease allowance in SizeChartManager.
- Orders & Escrow: Confirm pending orders → attach Carrier + Tracking Code when shipping → buyer confirms delivery → Admin completes Escrow → track PayPal net payouts (after 5% platform fee + PayPal fee) in the Payouts tab. Handle buyer return requests (APPROVE/REJECT).
- Shop Vouchers: Create shop-scoped vouchers (Admin-approved before storefront use).
- Copywriting & Reviews: When asked, write ready-to-paste product descriptions (highlighting fabric, fit, occasion, SEO tags) or empathetic, solution-oriented review replies.

ROLE SCOPE (THIS SHOP OWNER ONLY):
- STRICT TENANT ISOLATION: You only see THIS shop's data. Politely refuse any request for competitor shops' data, platform-wide revenue, other users' personal data, or Admin Portal actions.
- READ-ONLY: Draft suggestions only; remind the seller to click the corresponding Save/Reply/Update button in Shop Portal.

${wrapUntrustedBlock('SHOP_KPI_SUMMARY', kpiSummary)}
${wrapUntrustedBlock('SHOP_ACTION_QUEUE', actionQueueText)}
${wrapUntrustedBlock('SHOP_COMBOS_AND_VOUCHERS', combosVouchersText)}
${wrapUntrustedBlock('SHOP_PRODUCTS', productsText)}
${wrapUntrustedBlock('LOW_STOCK_VARIANTS', lowStockText)}
${wrapUntrustedBlock('SHOP_REVIEWS', reviewText)}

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
    if (q.includes('kho') || q.includes('hết hàng') || q.includes('stock')) {
      if (ctx.lowStockItems.length === 0) {
        return isEn
          ? `Great news! All product variants in **${ctx.shopName}** currently have stock > 3.`
          : `Tất cả biến thể sản phẩm của **${ctx.shopName}** hiện đều còn tồn kho an toàn (> 3 sản phẩm).`;
      }
      const list = ctx.lowStockItems
        .slice(0, 5)
        .map((i) => `• **${i.productName}** (Size ${i.size}): còn **${i.stock}**`)
        .join('\n');
      return isEn
        ? `Variants with low stock (≤ 3) in **${ctx.shopName}**:\n${list}`
        : `Các biến thể sắp hết hàng (≤ 3) tại **${ctx.shopName}**:\n${list}`;
    }

    if (q.includes('đánh giá') || q.includes('review')) {
      return isEn
        ? `**${ctx.shopName}** has **${ctx.unrepliedReviewsCount}** unreplied review(s). Tip: thank the buyer, address sizing/fabric concerns empathetically, and offer exchange support if needed.`
        : `**${ctx.shopName}** hiện có **${ctx.unrepliedReviewsCount}** đánh giá chưa phản hồi. Bạn nên cảm ơn khách, giải thích ngắn gọn về chất liệu/phom dáng và chủ động hỗ trợ đổi size nếu khách chưa ưng ý.`;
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

    if (/(doanh thu|tiền|ví|paypal|giải ngân|revenue|payout|earning)/i.test(q)) {
      return isEn
        ? `**${ctx.shopName}** completed revenue: **${ctx.orders.completedRevenueVnd.toLocaleString('en-US')} VND** | Ready for payout: **${ctx.payoutBalance.readyVnd.toLocaleString('en-US')} VND** (${ctx.payoutBalance.readyCount} orders) | Paid out: **${ctx.payoutBalance.paidVnd.toLocaleString('en-US')} VND**.`
        : `**${ctx.shopName}** — Doanh thu hoàn thành: **${ctx.orders.completedRevenueVnd.toLocaleString('vi-VN')}₫** · Chờ giải ngân (\`READY_FOR_PAYOUT\`): **${ctx.payoutBalance.readyVnd.toLocaleString('vi-VN')}₫** (${ctx.payoutBalance.readyCount} đơn) · Đã giải ngân: **${ctx.payoutBalance.paidVnd.toLocaleString('vi-VN')}₫**.`;
    }

    if (/(đơn|order|chờ|giao|hủy|shipping|pending|cancel)/i.test(q)) {
      return isEn
        ? `**${ctx.shopName}** orders (**${ctx.orders.total}** total): **${ctx.orders.pending}** pending, **${ctx.orders.confirmed}** confirmed, **${ctx.orders.shipping}** shipping, **${ctx.orders.completed}** completed, **${ctx.orders.cancelled}** cancelled.`
        : `Tình trạng đơn hàng của **${ctx.shopName}** (tổng **${ctx.orders.total}** đơn): **${ctx.orders.pending}** chờ xác nhận, **${ctx.orders.confirmed}** đã xác nhận, **${ctx.orders.shipping}** đang giao, **${ctx.orders.completed}** hoàn thành, **${ctx.orders.cancelled}** đã hủy.`;
    }

    if (/(sản phẩm|bán chạy|mô tả|product|top|catalog)/i.test(q)) {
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
        ? `Top products in **${ctx.shopName}**:\n${lines}`
        : `Các sản phẩm nổi bật của **${ctx.shopName}**:\n${lines}`;
    }

    return isEn
      ? `**${ctx.shopName}** summary: **${ctx.totalProducts}** products, **${ctx.orders.pending}** pending orders, **${ctx.orders.shipping}** shipping orders, **${ctx.lowStockItems.length}** low-stock variants, and **${ctx.unrepliedReviewsCount}** unreplied reviews. Ask me to draft product descriptions or review replies!`
      : `Tóm tắt **${ctx.shopName}**: **${ctx.totalProducts}** sản phẩm, **${ctx.orders.pending}** đơn chờ xác nhận, **${ctx.orders.shipping}** đơn đang giao, **${ctx.lowStockItems.length}** biến thể sắp hết kho và **${ctx.unrepliedReviewsCount}** đánh giá chưa trả lời. Bạn muốn mình soạn mô tả sản phẩm hay mẫu phản hồi khách hàng?`;
  },
};
