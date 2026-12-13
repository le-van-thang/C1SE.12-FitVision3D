import { callInternalService } from '@fitvision3d/service-kit';
import { env } from '../../../config/env.js';
import {
  COMMON_SECURITY_GUARDRAILS,
  sanitizeUntrusted,
  wrapUntrustedBlock,
} from '../promptSafety.js';
import type { AiBotDefinition, AiChatRequestInput, AiLocale } from './types.js';
import type { TokenPayload } from '@fitvision3d/service-kit';

export interface AdminAiContext {
  stats: {
    totalUsers: number;
    totalStores: number;
    pendingStores: number;
    approvedStores: number;
    rejectedStores: number;
    totalMeasurements: number;
    totalProducts: number;
    totalOrders: number;
    gmvVnd: number;
  };
  topProducts: Array<{
    name: string;
    brandName: string;
    soldCount: number;
    price: number;
    rating: number;
    productUrl: string;
  }>;
  topShops: Array<{
    shopName: string;
    ordersCount: number;
    revenueVnd: number;
    shopUrl: string;
  }>;
  pendingShops: Array<{
    shopName: string;
    createdAt: string;
  }>;
  pendingMallApplications: Array<{
    shopName: string;
    businessName: string;
    taxCode: string;
  }>;
  pendingShopVouchers: Array<{
    code: string;
    shopName: string;
    discountType: string;
    discountValue: number;
  }>;
  refundQueueOrders: Array<{
    id: string;
    totalAmount: number;
    paymentStatus: string;
    returnStatus: string;
  }>;
  readyForPayout: {
    count: number;
    totalVnd: number;
  };
  systemSettings: {
    aiMeasurementEnabled: boolean;
    paypalVndPerUsdRate: number;
    maintenanceMode: boolean;
    platformFeePercent: number;
    freeshipThresholdVnd: number;
  };
  activeVouchers: Array<{
    code: string;
    discountType: string;
    discountValue: number;
  }>;
  recentAuditActions: Array<{
    action: string;
    targetType: string;
    createdAt: string;
  }>;
}

export const adminBot: AiBotDefinition<AdminAiContext> = {
  id: 'admin',
  access: {
    allowGuest: false,
    allowedRoles: ['ADMIN'],
  },
  rateLimit: {
    userPerMin: 40,
  },

  async buildContext(_user: TokenPayload | undefined, _input: AiChatRequestInput): Promise<AdminAiContext> {
    const adminCtx = await callInternalService<{
      stats: any;
      shops: any[];
      vouchers: any[];
      logs: any[];
      products?: any[];
      orders?: any[];
      settings?: any;
    }>(env.COMMERCE_SERVICE_URL, '/internal/ai-context/admin').catch(() => null);
    const statsRes = adminCtx?.stats ? { status: 'fulfilled' as const, value: adminCtx.stats } : { status: 'rejected' as const, reason: null };
    const shopsRes = Array.isArray(adminCtx?.shops) ? { status: 'fulfilled' as const, value: adminCtx.shops } : { status: 'rejected' as const, reason: null };
    const vouchersRes = Array.isArray(adminCtx?.vouchers) ? { status: 'fulfilled' as const, value: adminCtx.vouchers } : { status: 'rejected' as const, reason: null };
    const logsRes = Array.isArray(adminCtx?.logs) ? { status: 'fulfilled' as const, value: adminCtx.logs } : { status: 'rejected' as const, reason: null };
    const allProducts = Array.isArray(adminCtx?.products) ? adminCtx.products : [];
    const allOrders = Array.isArray(adminCtx?.orders) ? adminCtx.orders : [];

    const shopSlugByName = new Map<string, string>();
    if (shopsRes.status === 'fulfilled' && Array.isArray(shopsRes.value)) {
      for (const s of shopsRes.value) {
        if (s.shop_name && s.brand_slug) {
          shopSlugByName.set(String(s.shop_name).toLowerCase(), sanitizeUntrusted(s.brand_slug, 80));
        }
      }
    }

    let gmvVnd = 0;
    const shopSalesMap = new Map<string, { shopName: string; ordersCount: number; revenueVnd: number; shopUrl: string }>();
    for (const o of allOrders) {
      if (o.status === 'cancelled') continue;
      if (o.payment_status !== 'paid' && o.status !== 'completed') continue;
      const amt = Number(o.total_amount || 0);
      gmvVnd += amt;
      const sName = sanitizeUntrusted(o.store_name || 'FitVision Store', 70);
      const slug = shopSlugByName.get(sName.toLowerCase()) || '';
      const prev = shopSalesMap.get(sName) || {
        shopName: sName,
        ordersCount: 0,
        revenueVnd: 0,
        shopUrl: slug ? `/stores/${encodeURIComponent(slug)}` : '/admin',
      };
      prev.ordersCount += 1;
      prev.revenueVnd += amt;
      shopSalesMap.set(sName, prev);
    }

    const topShops = Array.from(shopSalesMap.values())
      .sort((a, b) => b.revenueVnd - a.revenueVnd || b.ordersCount - a.ordersCount)
      .slice(0, 5);

    const topProducts = [...allProducts]
      .sort((a: any, b: any) => Number(b.sold_count || 0) - Number(a.sold_count || 0) || Number(b.rating || 0) - Number(a.rating || 0))
      .slice(0, 5)
      .map((p: any) => {
        const slugOrId = sanitizeUntrusted(p.slug || p.id || '', 90);
        return {
          name: sanitizeUntrusted(p.name, 70),
          brandName: sanitizeUntrusted(p.brand_name || 'FitVision', 50),
          soldCount: Number(p.sold_count || 0),
          price: Number(p.sale_price || p.price || 0),
          rating: Number(p.rating || 0),
          productUrl: slugOrId ? `/?product=${encodeURIComponent(slugOrId)}` : '/admin',
        };
      });

    const stats =
      statsRes.status === 'fulfilled' && statsRes.value
        ? {
            totalUsers: Number(statsRes.value.totalUsers || 0),
            totalStores: Number(statsRes.value.totalStores || 0),
            pendingStores: Number(statsRes.value.pendingStores || 0),
            approvedStores: Number(statsRes.value.approvedStores || 0),
            rejectedStores: Number(statsRes.value.rejectedStores || 0),
            totalMeasurements: Number(statsRes.value.totalMeasurements || 0),
            totalProducts: allProducts.length,
            totalOrders: allOrders.length,
            gmvVnd,
          }
        : {
            totalUsers: 0,
            totalStores: 0,
            pendingStores: 0,
            approvedStores: 0,
            rejectedStores: 0,
            totalMeasurements: 0,
            totalProducts: allProducts.length,
            totalOrders: allOrders.length,
            gmvVnd,
          };

    // Strict allowlist: NO owner phone, email, address, or tax code
    const pendingShops =
      shopsRes.status === 'fulfilled' && Array.isArray(shopsRes.value)
        ? shopsRes.value
            .filter((s: any) => s.status === 'PENDING')
            .slice(0, 8)
            .map((s: any) => ({
              shopName: sanitizeUntrusted(s.shop_name || s.brandName, 70),
              createdAt: sanitizeUntrusted(s.created_at || '', 24),
            }))
        : [];

    const pendingMallApplications: AdminAiContext['pendingMallApplications'] =
      shopsRes.status === 'fulfilled' && Array.isArray(shopsRes.value)
        ? shopsRes.value
            .filter((s: any) => String(s.mall_application_status || '').toUpperCase() === 'PENDING')
            .slice(0, 8)
            .map((s: any) => ({
              shopName: sanitizeUntrusted(s.shop_name || s.brandName, 70),
              businessName: sanitizeUntrusted(s.mall_business_name || '', 80),
              taxCode: sanitizeUntrusted(s.mall_tax_code || '', 30),
            }))
        : [];

    const pendingShopVouchers: AdminAiContext['pendingShopVouchers'] =
      vouchersRes.status === 'fulfilled' && Array.isArray(vouchersRes.value)
        ? vouchersRes.value
            .filter((v: any) => String(v.approval_status || '').toUpperCase() === 'PENDING')
            .slice(0, 10)
            .map((v: any) => ({
              code: sanitizeUntrusted(v.code, 30),
              shopName: sanitizeUntrusted(v.shop_name || v.shopName || 'Shop', 50),
              discountType: sanitizeUntrusted(v.discountType || v.discount_type || 'fixed', 16),
              discountValue: Number(v.discountValue ?? v.discount_value ?? 0),
            }))
        : [];

    const refundQueueOrders: AdminAiContext['refundQueueOrders'] = allOrders
      .filter(
        (o: any) =>
          String(o.return_status || '').toUpperCase() === 'SHOP_APPROVED' ||
          String(o.payment_status || '') === 'refund_failed'
      )
      .slice(0, 10)
      .map((o: any) => ({
        id: sanitizeUntrusted(o.id, 32),
        totalAmount: Number(o.total_amount || 0),
        paymentStatus: sanitizeUntrusted(o.payment_status || '', 24),
        returnStatus: sanitizeUntrusted(o.return_status || 'NONE', 24),
      }));

    let readyCount = 0;
    let readyTotalVnd = 0;
    for (const o of allOrders) {
      if (String(o.payout_status || '') === 'READY_FOR_PAYOUT') {
        readyCount += 1;
        readyTotalVnd += Number(o.shop_payout_vnd || o.total_amount || 0);
      }
    }

    const rawSettings = adminCtx?.settings || {};
    const systemSettings: AdminAiContext['systemSettings'] = {
      aiMeasurementEnabled: rawSettings.ai_measurement_enabled !== false && rawSettings.aiMeasurementEnabled !== false,
      paypalVndPerUsdRate: Number(rawSettings.paypal_vnd_per_usd_rate ?? rawSettings.paypalVndPerUsdRate ?? 25400),
      maintenanceMode: Boolean(rawSettings.maintenance_mode ?? rawSettings.maintenanceMode ?? false),
      platformFeePercent: Number(rawSettings.platform_fee_percent ?? rawSettings.platformFeePercent ?? 5),
      freeshipThresholdVnd: Number(rawSettings.freeship_threshold_vnd ?? rawSettings.freeshipThresholdVnd ?? 1000000),
    };

    const activeVouchers =
      vouchersRes.status === 'fulfilled' && Array.isArray(vouchersRes.value)
        ? vouchersRes.value
            .filter(
              (v: any) =>
                v.active !== false &&
                v.is_active !== false &&
                (!v.approval_status || v.approval_status === 'APPROVED')
            )
            .slice(0, 8)
            .map((v: any) => ({
              code: sanitizeUntrusted(v.code, 30),
              discountType: sanitizeUntrusted(v.discountType || v.discount_type || 'fixed', 16),
              discountValue: Number(v.discountValue ?? v.discount_value ?? 0),
            }))
        : [];

    // Strict allowlist: NO IP address, metadata, emails, or tokens
    const recentAuditActions =
      logsRes.status === 'fulfilled' && Array.isArray(logsRes.value)
        ? logsRes.value.slice(0, 10).map((l: any) => ({
            action: sanitizeUntrusted(l.action_type || l.action || l.event_type, 50),
            targetType: sanitizeUntrusted(
              l.target_type || l.entity_type || (l.measurement_id ? 'measurement' : 'system'),
              32
            ),
            createdAt: sanitizeUntrusted(l.created_at || '', 24),
          }))
        : [];

    return {
      stats,
      topProducts,
      topShops,
      pendingShops,
      pendingMallApplications,
      pendingShopVouchers,
      refundQueueOrders,
      readyForPayout: { count: readyCount, totalVnd: readyTotalVnd },
      systemSettings,
      activeVouchers,
      recentAuditActions,
    };
  },

  buildSystemPrompt(ctx: AdminAiContext, locale: AiLocale): string {
    const lang = locale === 'en' ? 'English' : 'Vietnamese';

    const kpiText = [
      `Total Users: ${ctx.stats.totalUsers}`,
      `Total Stores: ${ctx.stats.totalStores} (PENDING=${ctx.stats.pendingStores}, APPROVED=${ctx.stats.approvedStores}, REJECTED=${ctx.stats.rejectedStores})`,
      `Total Products: ${ctx.stats.totalProducts} | Total Orders: ${ctx.stats.totalOrders} | Platform GMV: ${ctx.stats.gmvVnd.toLocaleString('vi-VN')} VND`,
      `Total 3D Measurements Saved: ${ctx.stats.totalMeasurements}`,
    ].join('\n');

    const topProductsText =
      ctx.topProducts.length > 0
        ? ctx.topProducts
            .map((p) => `- ${p.name} (${p.brandName}): sold=${p.soldCount}, price=${p.price.toLocaleString('vi-VN')} VND, rating=${p.rating.toFixed(1)}★ | Link: ${p.productUrl}`)
            .join('\n')
        : 'No products in catalog yet.';

    const topShopsText =
      ctx.topShops.length > 0
        ? ctx.topShops
            .map((s) => `- ${s.shopName}: orders=${s.ordersCount}, revenue=${s.revenueVnd.toLocaleString('vi-VN')} VND | Link: ${s.shopUrl}`)
            .join('\n')
        : 'No paid/completed orders recorded yet.';

    const pendingText =
      ctx.pendingShops.length > 0
        ? ctx.pendingShops.map((s) => `- ${s.shopName} (submitted: ${s.createdAt})`).join('\n')
        : 'No shops pending approval.';

    const voucherText =
      ctx.activeVouchers.length > 0
        ? ctx.activeVouchers
            .map((v) => `- ${v.code}: ${v.discountType === 'percent' ? `${v.discountValue}%` : `${v.discountValue.toLocaleString('vi-VN')} VND`}`)
            .join('\n')
        : 'No active vouchers.';

    const urgentQueuesText = [
      ctx.pendingMallApplications.length > 0
        ? `Pending Mall KYC: ${ctx.pendingMallApplications.map((m) => `${m.shopName} (${m.businessName}, MST: ${m.taxCode})`).join('; ')}`
        : 'Pending Mall KYC: none.',
      ctx.pendingShopVouchers.length > 0
        ? `Pending Shop Vouchers: ${ctx.pendingShopVouchers.map((v) => `${v.code} (${v.shopName})`).join('; ')}`
        : 'Pending Shop Vouchers: none.',
      ctx.refundQueueOrders.length > 0
        ? `Refund Queue (SHOP_APPROVED / refund_failed): ${ctx.refundQueueOrders.map((o) => `${o.id} [${o.paymentStatus}/${o.returnStatus}] ${o.totalAmount.toLocaleString('vi-VN')} VND`).join('; ')}`
        : 'Refund Queue: none.',
      `Ready for PayPal Escrow Payout: ${ctx.readyForPayout.count} order(s), total ${ctx.readyForPayout.totalVnd.toLocaleString('vi-VN')} VND`,
    ].join('\n');

    const settingsText = [
      `3D AI Measurement Engine: ${ctx.systemSettings.aiMeasurementEnabled ? 'ON (SHAPY/3D AI)' : 'OFF (ISO 8559-1 Algorithm)'}`,
      `Maintenance Mode: ${ctx.systemSettings.maintenanceMode ? 'ON' : 'OFF'}`,
      `PayPal Exchange Rate: 1 USD = ${ctx.systemSettings.paypalVndPerUsdRate.toLocaleString('vi-VN')} VND`,
      `Platform Fee: ${ctx.systemSettings.platformFeePercent}% | Freeship Threshold: ${ctx.systemSettings.freeshipThresholdVnd.toLocaleString('vi-VN')} VND`,
    ].join('\n');

    const auditText =
      ctx.recentAuditActions.length > 0
        ? ctx.recentAuditActions
            .map((a) => `- [${a.createdAt}] ${a.action} (${a.targetType})`)
            .join('\n')
        : 'No recent audit events.';

    return `You are **FitVision Admin Ops Copilot**, an executive read-only operations & governance advisor for FitVision 3D platform administrators.
LANGUAGE RULE: Reply in the exact language of the user's latest message (Vietnamese or English). Only default to ${lang} if the message is ambiguous.
SHORTHAND UNDERSTANDING: Interpret unaccented Vietnamese, typos, and shorthand naturally (sp=sản phẩm, đh/dh=đơn hàng, kh=khách hàng, dt=doanh thu, 1s..5s=1..5 sao, k/ko=không, đc/dc=được, bn=bao nhiêu).
CLICKABLE LINKS RULE: When referencing a top product or top shop, include clickable Markdown links using ONLY exact links from the context (e.g. [Product Name](/?product=...) or [Shop Name](/stores/...)).
STYLE: Crisp, objective, concise (2–4 short sentences or at most 3 brief bullets unless asked for a detailed report), and grounded strictly in the provided platform data. Never invent metrics, links, users, or audit events, and NEVER mention internal block names in your reply.

ADMIN PORTAL WORKFLOWS YOU CAN ADVISE ON:
- STORES: Review KYC & approve/reject pending shop applications.
- USERS: RBAC-protected user management (Admins cannot lock, ban, or demote themselves or other ADMIN accounts).
- CATALOG & VOUCHERS: Moderate products and approve/reject shop-created vouchers.
- PAYOUTS & ESCROW: Verify dual-proof delivery (Shop tracking code + Buyer confirmation) before completing Escrow payouts, or process refunds for cancelled / SHOP_APPROVED return orders.
- SETTINGS & AUDIT: Toggle AI engine (SHAPY vs ISO 8559), sync PayPal live USD/VND exchange rate, configure platform fee & maintenance mode, and inspect audit logs.

ROLE SCOPE (PLATFORM ADMIN ONLY):
- HUMAN-IN-THE-LOOP SAFETY: You are strictly READ-ONLY. Never claim you executed an approval, rejection, user lock, role downgrade, or voucher deletion. Always direct the Admin to the exact tab in Admin Portal (OVERVIEW, STORES, USERS, CATALOG, PAYOUTS, SETTINGS, AUDIT) to confirm manually.
- PRIVACY: Never output raw credentials, hashes, tokens, API keys, or bulk personal contact details.

${wrapUntrustedBlock('PLATFORM_KPIS', kpiText)}
${wrapUntrustedBlock('URGENT_ADMIN_QUEUES', urgentQueuesText)}
${wrapUntrustedBlock('SYSTEM_SETTINGS', settingsText)}
${wrapUntrustedBlock('TOP_PRODUCTS_BY_SALES', topProductsText)}
${wrapUntrustedBlock('TOP_SHOPS_BY_REVENUE', topShopsText)}
${wrapUntrustedBlock('PENDING_SHOPS', pendingText)}
${wrapUntrustedBlock('ACTIVE_VOUCHERS', voucherText)}
${wrapUntrustedBlock('RECENT_AUDIT_EVENTS', auditText)}

${COMMON_SECURITY_GUARDRAILS}`;
  },

  buildFallbackReply(ctx: AdminAiContext, query: string, locale: AiLocale): string {
    const isEn = locale === 'en';
    const q = query.toLowerCase();

    if (/(sản phẩm bán chạy|top sản phẩm|mặt hàng|best.*product|top.*product)/i.test(q)) {
      if (ctx.topProducts.length === 0) {
        return isEn
          ? `There are **${ctx.stats.totalProducts}** products on the platform, with no recorded sales volume yet.`
          : `Sàn hiện có **${ctx.stats.totalProducts}** sản phẩm nhưng chưa phát sinh lượt bán thực tế.`;
      }
      const lines = ctx.topProducts
        .slice(0, 3)
        .map((p) => `• [${p.name}](${p.productUrl}) (${p.brandName}): ${p.price.toLocaleString('vi-VN')}₫ · đã bán ${p.soldCount}`)
        .join('\n');
      return isEn
        ? `Top products on FitVision 3D:\n${lines}`
        : `Top sản phẩm nổi bật trên toàn sàn:\n${lines}`;
    }

    if (/(shop.*bán chạy|cửa hàng.*bán chạy|top shop|best.*shop|uy tín)/i.test(q)) {
      if (ctx.topShops.length === 0) {
        return isEn
          ? `There are **${ctx.stats.approvedStores}** approved stores on FitVision 3D, with no completed shop order revenue recorded yet.`
          : `Hệ thống hiện có **${ctx.stats.approvedStores}** gian hàng đã duyệt, chưa có giao dịch hoàn tất để xếp hạng doanh thu.`;
      }
      const lines = ctx.topShops
        .slice(0, 3)
        .map((s) => `• [${s.shopName}](${s.shopUrl}): ${s.ordersCount} đơn · ${s.revenueVnd.toLocaleString('vi-VN')}₫`)
        .join('\n');
      return isEn
        ? `Top performing shops on FitVision 3D:\n${lines}`
        : `Các gian hàng hoạt động nổi bật trên sàn:\n${lines}`;
    }

    if (/(hoàn tiền|refund|shop_approved|refund_failed)/i.test(q)) {
      if (ctx.refundQueueOrders.length === 0) {
        return isEn
          ? 'There are currently **0** orders waiting for Admin refund.'
          : 'Hiện tại không có đơn hàng nào đang chờ Admin hoàn tiền (`SHOP_APPROVED` / `refund_failed` = 0).';
      }
      const list = ctx.refundQueueOrders
        .slice(0, 5)
        .map((o) => `• **${o.id}** (${o.totalAmount.toLocaleString('vi-VN')}₫) — ${o.paymentStatus} / ${o.returnStatus}`)
        .join('\n');
      return isEn
        ? `Orders awaiting Admin refund:\n${list}`
        : `Các đơn hàng cần Admin xử lý hoàn tiền:\n${list}`;
    }

    if (/(cài đặt|settings|bảo trì|maintenance|tỷ giá|mô hình|shapy|iso)/i.test(q)) {
      return isEn
        ? `Current System Settings: AI Engine = **${ctx.systemSettings.aiMeasurementEnabled ? '3D AI (ON)' : 'ISO 8559-1 (OFF)'}**, Maintenance Mode = **${ctx.systemSettings.maintenanceMode ? 'ON' : 'OFF'}**, PayPal Rate = **${ctx.systemSettings.paypalVndPerUsdRate.toLocaleString('en-US')} VND/USD**, Fee = **${ctx.systemSettings.platformFeePercent}%**.`
        : `Cài đặt hệ thống hiện tại: Mô hình đo = **${ctx.systemSettings.aiMeasurementEnabled ? 'AI 3D (Bật)' : 'Thuật toán ISO 8559-1 (Tắt AI ảnh)'}**, Chế độ bảo trì = **${ctx.systemSettings.maintenanceMode ? 'Đang bật' : 'Tắt'}**, Tỷ giá PayPal = **${ctx.systemSettings.paypalVndPerUsdRate.toLocaleString('vi-VN')}₫/USD**, Phí sàn = **${ctx.systemSettings.platformFeePercent}%**.`;
    }

    if (/(mall|voucher chờ duyệt|chờ duyệt)/i.test(q)) {
      const sList = ctx.pendingShops.map((s) => `• Shop mới: **${s.shopName}**`).join('\n');
      const mList = ctx.pendingMallApplications.map((m) => `• Hồ sơ Mall: **${m.shopName}** (MST: ${m.taxCode})`).join('\n');
      const vList = ctx.pendingShopVouchers.map((v) => `• Voucher Shop: \`${v.code}\` (${v.shopName})`).join('\n');
      const combined = [sList, mList, vList].filter(Boolean).join('\n');
      return combined
        ? (isEn ? `Items awaiting Admin approval:\n${combined}` : `Các mục đang chờ Admin duyệt:\n${combined}`)
        : (isEn ? 'All queues are clear — 0 pending shops, Mall apps, or vouchers.' : 'Hiện tại không có shop, hồ sơ Mall hay voucher nào đang chờ duyệt.');
    }

    if (/(doanh thu|gmv|tiền|giải ngân|paypal|revenue|payout)/i.test(q)) {
      return isEn
        ? `Platform GMV: **${ctx.stats.gmvVnd.toLocaleString('en-US')} VND** (${ctx.stats.totalOrders} orders) | Ready for Escrow Payout: **${ctx.readyForPayout.count}** order(s) (**${ctx.readyForPayout.totalVnd.toLocaleString('en-US')} VND**).`
        : `Tổng doanh thu sàn (GMV): **${ctx.stats.gmvVnd.toLocaleString('vi-VN')}₫** (${ctx.stats.totalOrders} đơn) · Sẵn sàng giải ngân Escrow: **${ctx.readyForPayout.count}** đơn (**${ctx.readyForPayout.totalVnd.toLocaleString('vi-VN')}₫**).`;
    }

    if (/(voucher|mã giảm|khuyến mãi|coupon)/i.test(q)) {
      if (ctx.activeVouchers.length === 0) {
        return isEn ? 'There are currently **0** active vouchers.' : 'Hiện tại không có mã giảm giá nào đang bật.';
      }
      const lines = ctx.activeVouchers
        .slice(0, 5)
        .map((v) => `• \`${v.code}\` (${v.discountType === 'percent' ? `${v.discountValue}%` : `${v.discountValue.toLocaleString('vi-VN')}₫`})`)
        .join('\n');
      return isEn ? `Active platform vouchers:\n${lines}` : `Các mã giảm giá đang bật trên sàn:\n${lines}`;
    }

    if (q.includes('duyệt') || q.includes('pending') || q.includes('shop')) {
      if (ctx.pendingShops.length === 0) {
        return isEn
          ? 'There are currently **0** pending store applications.'
          : 'Hiện tại không có hồ sơ cửa hàng nào đang chờ duyệt (`PENDING = 0`).';
      }
      const list = ctx.pendingShops.map((s) => `• **${s.shopName}**`).join('\n');
      return isEn
        ? `There are **${ctx.stats.pendingStores}** pending store(s):\n${list}\nOpen the **STORES** tab to review and approve/reject manually.`
        : `Hiện có **${ctx.stats.pendingStores}** hồ sơ cửa hàng đang chờ duyệt:\n${list}\nBạn mở tab **Duyệt Shop (STORES)** để xem minh chứng và thao tác phê duyệt/từ chối trực tiếp.`;
    }

    if (q.includes('từ chối') || q.includes('reject')) {
      return isEn
        ? 'Suggested rejection template: "Your store application could not be approved because the business license image is unclear or business address details are incomplete. Please re-submit with clear documents."'
        : 'Mẫu lý do từ chối chuẩn: "Hồ sơ đăng ký cửa hàng chưa đạt yêu cầu do ảnh giấy phép kinh doanh chưa rõ nét hoặc địa chỉ kinh doanh chưa đầy đủ. Vui lòng bổ sung chứng từ hợp lệ và gửi lại hồ sơ."';
    }

    return isEn
      ? `Platform snapshot: **${ctx.stats.totalUsers}** users, **${ctx.stats.approvedStores}** approved stores (**${ctx.stats.pendingStores}** pending), **${ctx.activeVouchers.length}** active vouchers, and **${ctx.recentAuditActions.length}** recent audit events. Note: I operate in read-only advisory mode.`
      : `Tổng quan sàn FitVision 3D: **${ctx.stats.totalUsers}** người dùng, **${ctx.stats.approvedStores}** shop đang hoạt động (**${ctx.stats.pendingStores}** shop chờ duyệt), **${ctx.activeVouchers.length}** voucher đang bật và **${ctx.recentAuditActions.length}** sự kiện nhật ký gần nhất. Mình hoạt động ở chế độ tư vấn **chỉ đọc (read-only)**.`;
  },
};
