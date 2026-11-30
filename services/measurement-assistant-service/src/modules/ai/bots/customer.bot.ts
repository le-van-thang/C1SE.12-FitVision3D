import { callInternalService } from '@fitvision3d/service-kit';
import { env } from '../../../config/env.js';
import { measurementsRepository } from '../../measurements/measurements.repository.js';
import {
  COMMON_SECURITY_GUARDRAILS,
  sanitizeUntrusted,
  wrapUntrustedBlock,
} from '../promptSafety.js';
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
  }>;
  membership: {
    points: number;
    tier: string;
  } | null;
  pendingShopStatus: string | null;
  catalogHighlights: Array<{
    name: string;
    category: string;
    price: number;
  }>;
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
      callInternalService<{ products: any[]; orders: any[]; wallet: any; myShop: any }>(
        env.COMMERCE_SERVICE_URL,
        isAuthenticated && user?.sub
          ? `/internal/ai-context/customer?userId=${encodeURIComponent(user.sub)}`
          : '/internal/ai-context/customer'
      ),
    ]);

    const commerceCtx = commerceCtxRes.status === 'fulfilled' ? commerceCtxRes.value : null;
    const products = Array.isArray(commerceCtx?.products) ? commerceCtx.products : [];
    const catalogHighlights: CustomerAiContext['catalogHighlights'] = products.slice(0, 8).map((p: any) => ({
      name: sanitizeUntrusted(p.name, 90),
      category: sanitizeUntrusted(p.category, 40),
      price: Number(p.sale_price || p.price || 0),
    }));

    // 2. Build customer biometric & order context safely (never trust client-sent DB fields)
    let measurements: CustomerAiContext['measurements'] = null;
    let recentOrders: CustomerAiContext['recentOrders'] = [];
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
        }));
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
      membership,
      pendingShopStatus,
      catalogHighlights,
    };
  },

  buildSystemPrompt(ctx: CustomerAiContext, locale: AiLocale): string {
    const lang = locale === 'en' ? 'English' : 'Vietnamese';

    const measureBlock = ctx.measurements
      ? `Height ${ctx.measurements.height_cm}cm, Weight ${ctx.measurements.weight_kg}kg, Chest ${ctx.measurements.chest_cm}cm, Waist ${ctx.measurements.waist_cm}cm, Hip ${ctx.measurements.hip_cm}cm (source: ${ctx.measurements.source})`
      : ctx.isAuthenticated
        ? 'Authenticated user has not saved 3D measurements yet.'
        : 'Guest visitor (not signed in). Do NOT invent measurements unless they type them.';

    const catalogText =
      ctx.catalogHighlights.length > 0
        ? ctx.catalogHighlights
            .map((p) => `- ${p.name} [${p.category}] (${p.price.toLocaleString('vi-VN')} VND)`)
            .join('\n')
        : '- Oxford Cotton Shirt (590.000 VND)\n- French Linen Blazer (1.650.000 VND)\n- Italian Pleated Trousers (765.000 VND)';

    const ordersText =
      ctx.recentOrders.length > 0
        ? ctx.recentOrders
            .map((o) => `- ${o.id}: status=${o.status}, payment=${o.paymentStatus}, total=${o.totalAmount.toLocaleString('vi-VN')} VND`)
            .join('\n')
        : 'No recent orders.';

    const memberText = ctx.membership
      ? `Tier: ${ctx.membership.tier}, FitPoints: ${ctx.membership.points}`
      : 'Not signed in.';

    const shopAppNote = ctx.pendingShopStatus
      ? `\nNote: This user also has a store onboarding application with status=${ctx.pendingShopStatus}. If asked, explain it is under Admin review.`
      : '';

    return `You are **FitVision Stylist**, the shopping & sizing assistant for FitVision 3D customers.
Respond warmly and concisely in ${lang}.

ROLE SCOPE (CUSTOMER ONLY):
- Help with garment sizing, ISO 8559 ease allowance, outfit pairing, 3D scanning guidance, Freeship policy (free express shipping from 1,000,000 VND), membership points, and checking THIS customer's own order status.
- REFUSE any request about platform revenue, other users' data, internal inventory, seller/admin analytics, or system administration.

${wrapUntrustedBlock('CUSTOMER_BIOMETRICS', measureBlock)}
${wrapUntrustedBlock('CUSTOMER_RECENT_ORDERS', ordersText)}
${wrapUntrustedBlock('CUSTOMER_MEMBERSHIP', memberText)}
${wrapUntrustedBlock('PUBLIC_CATALOG', catalogText)}${shopAppNote}

${COMMON_SECURITY_GUARDRAILS}`;
  },

  buildFallbackReply(ctx: CustomerAiContext, query: string, locale: AiLocale): string {
    const q = query.toLowerCase();
    const isEn = locale === 'en';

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

    if (ctx.measurements && ctx.measurements.chest_cm > 0) {
      const chest = ctx.measurements.chest_cm;
      const suggested = chest < 88 ? 'S' : chest < 95 ? 'M' : chest < 102 ? 'L' : 'XL';
      return isEn
        ? `Based on your saved profile (Chest **${chest} cm**, Waist **${ctx.measurements.waist_cm} cm**), I recommend size **${suggested}** for shirts/blazers with comfortable Ease Allowance.`
        : `Dựa trên hồ sơ số đo của bạn (Ngực **${chest} cm**, Eo **${ctx.measurements.waist_cm} cm**), mình gợi ý size **${suggested}** cho áo sơ mi/blazer để đảm bảo độ cử động thoải mái chuẩn ISO 8559.`;
    }

    return isEn
      ? 'I can help you pick the right size, pair outfits, check your orders, or explain our 1,000,000 VND Freeship & 3D ISO 8559 Fit policy. Share your height & weight or sign in to sync your 3D measurements!'
      : 'Mình có thể tư vấn chọn size vừa vặn, gợi ý phối đồ, kiểm tra đơn hàng của bạn hoặc giải đáp chính sách Freeship từ 1.000.000₫. Bạn có thể đăng nhập hoặc nhắn chiều cao, cân nặng để mình tư vấn ngay!';
  },
};
