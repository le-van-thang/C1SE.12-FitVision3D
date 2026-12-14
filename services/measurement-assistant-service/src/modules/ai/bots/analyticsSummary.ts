function sanitizeText(value: unknown, maxLen: number): string {
  return String(value ?? '')
    .replace(/[\u0000-\u001F\u007F]/g, ' ')
    .replace(/```|<<<|>>>/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

const CATEGORY_LABELS_VI: Record<string, string> = {
  shirt: 'Áo sơ mi',
  polo: 'Áo Polo',
  pants: 'Quần tây & Chino',
  dress: 'Đầm / Váy',
  blazer: 'Vest & Blazer',
  chinos: 'Quần Kaki / Chinos',
  jacket: 'Áo khoác',
};

export function formatCategoryVi(category: string): string {
  const key = String(category || '').trim().toLowerCase();
  return CATEGORY_LABELS_VI[key] || (category ? category : 'Khác');
}

export interface ProductAnalyticsItem {
  id: string;
  name: string;
  brandName: string;
  category: string;
  categoryVi: string;
  price: number;
  soldCount: number;
  revenueVnd: number;
  rating: number;
  reviewsCount: number;
  totalStock: number;
  sizeStockSummary: string;
  productUrl: string;
}

export interface CategorySalesItem {
  category: string;
  categoryVi: string;
  soldCount: number;
  revenueVnd: number;
}

export interface ReviewSnippetItem {
  productName: string;
  brandName: string;
  rating: number;
  comment: string;
  replied?: boolean;
  productUrl: string;
}

export interface StockAlertItem {
  productName: string;
  brandName: string;
  size: string;
  color: string;
  stock: number;
}

export interface RevenueBucket {
  ordersCount: number;
  grossVnd: number;
  netVnd: number;
  netIsBeforePaypalFee?: boolean;
  completedOrdersCount?: number;
  recognizedNetVnd?: number;
  escrowPendingOrdersCount?: number;
  escrowPendingGrossVnd?: number;
  escrowPendingNetVnd?: number;
}

export interface MonthlyRevenueBucket extends RevenueBucket {
  monthKey: string; // YYYY-MM
  labelVi: string;  // Tháng 12/2026
  labelEn: string;  // 12/2026
}

export interface RevenueTimelineSummary {
  todayDateKey: string;
  today: RevenueBucket;
  last7Days: RevenueBucket;
  currentMonth: MonthlyRevenueBucket;
  previousMonth: MonthlyRevenueBucket;
  monthOverMonthChangePct: number | null;
  monthlyBreakdown: MonthlyRevenueBucket[];
}

export interface ShopAnalyticsSummary {
  bestSellingProducts: ProductAnalyticsItem[];
  bestSellingCategories: CategorySalesItem[];
  topRatedProducts: ProductAnalyticsItem[];
  lowRatedProducts: ProductAnalyticsItem[];
  positiveReviews: ReviewSnippetItem[];
  negativeReviews: ReviewSnippetItem[];
  outOfStockItems: StockAlertItem[];
  lowStockItems: StockAlertItem[];
  stockByProduct: Array<{ name: string; totalStock: number; sizeStockSummary: string; productUrl: string }>;
  revenueTimeline: RevenueTimelineSummary;
  hasAnySales: boolean;
  hasAnyReviews: boolean;
  hasNegativeReviews: boolean;
}

export interface AdminReturnComplaintItem {
  orderId: string;
  storeName: string;
  returnStatus: string;
  reason: string;
  totalAmount: number;
}

export interface AdminAnalyticsSummary {
  bestSellingProducts: ProductAnalyticsItem[];
  topRatedProducts: ProductAnalyticsItem[];
  poorlyRatedProducts: ProductAnalyticsItem[];
  negativeReviews: ReviewSnippetItem[];
  positiveReviews: ReviewSnippetItem[];
  returnComplaints: AdminReturnComplaintItem[];
  outOfStockProducts: Array<{ name: string; brandName: string; productUrl: string }>;
  lowStockProducts: Array<{ name: string; brandName: string; totalStock: number; sizeStockSummary: string; productUrl: string }>;
  revenueTimeline: RevenueTimelineSummary;
  hasAnySales: boolean;
  hasAnyReviews: boolean;
  hasNegativeReviews: boolean;
  hasReturnComplaints: boolean;
}

function parseOrderItems(rawItems: unknown): any[] {
  if (Array.isArray(rawItems)) return rawItems;
  if (typeof rawItems === 'string') {
    try {
      const parsed = JSON.parse(rawItems);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }
  return [];
}

function buildSizeStockInfo(variants: any[]): { totalStock: number; sizeStockSummary: string; hasLowStock: boolean } {
  const bySize = new Map<string, number>();
  let totalStock = 0;
  let hasLowStock = false;
  for (const v of variants) {
    const st = Math.max(0, Number(v?.stock ?? 0));
    totalStock += st;
    if (st <= 3) hasLowStock = true;
    const label = sanitizeText(v?.size_label || 'STD', 12);
    bySize.set(label, (bySize.get(label) || 0) + st);
  }
  const sizeStockSummary = Array.from(bySize.entries())
    .map(([sz, cnt]) => `${sz}:${cnt}`)
    .join(', ');
  return { totalStock, sizeStockSummary, hasLowStock };
}

function toVnParts(dateInput: Date | string | number): { year: number; month: number; day: number; dateKey: string; monthKey: string } | null {
  const d = dateInput instanceof Date ? dateInput : new Date(dateInput);
  if (Number.isNaN(d.getTime())) return null;
  // Shift to Vietnam timezone UTC+7
  const vn = new Date(d.getTime() + 7 * 3_600_000);
  const year = vn.getUTCFullYear();
  const month = vn.getUTCMonth() + 1;
  const day = vn.getUTCDate();
  const mm = String(month).padStart(2, '0');
  const dd = String(day).padStart(2, '0');
  return { year, month, day, dateKey: `${year}-${mm}-${dd}`, monthKey: `${year}-${mm}` };
}

function makeMonthKey(year: number, month: number): { monthKey: string; labelVi: string; labelEn: string } {
  const d = new Date(Date.UTC(year, month - 1, 1));
  const y = d.getUTCFullYear();
  const m = d.getUTCMonth() + 1;
  const mm = String(m).padStart(2, '0');
  return {
    monthKey: `${y}-${mm}`,
    labelVi: `Tháng ${m}/${y}`,
    labelEn: `${mm}/${y}`,
  };
}

/**
 * Shared revenue eligibility check: excludes cancelled orders and any refunded / refund-pending orders
 * (even if their status was previously marked 'completed').
 */
export function isCountableRevenueOrder(o: any): boolean {
  const status = String(o?.status || '').toLowerCase();
  const payStatus = String(o?.payment_status || '').toLowerCase();
  const retStatus = String(o?.return_status || '').toUpperCase();
  if (status === 'cancelled') return false;
  if (payStatus === 'refunded' || payStatus === 'refund_pending' || retStatus === 'REFUNDED') return false;
  return payStatus === 'paid' || status === 'completed';
}

function computeOrderNetVnd(o: any, grossVnd: number): { netVnd: number; beforePaypalFee: boolean } {
  const explicitNet = Number(o?.shop_payout_vnd || 0);
  if (explicitNet > 0) {
    return { netVnd: Math.round(explicitNet), beforePaypalFee: false };
  }
  const platformFeeRate =
    o?.platform_fee_rate !== undefined && o?.platform_fee_rate !== null
      ? Number(o.platform_fee_rate)
      : 0.05;
  const exchangeRateVnd = Number(o?.exchange_rate_vnd) >= 1000 ? Number(o.exchange_rate_vnd) : 25400;
  const hasPaypalFee = o?.paypal_fee_usd !== undefined && o?.paypal_fee_usd !== null && Number(o.paypal_fee_usd) > 0;
  const paypalFeeVnd = hasPaypalFee ? Math.round(Number(o.paypal_fee_usd) * exchangeRateVnd) : 0;
  const platformFeeVnd = Math.round(grossVnd * platformFeeRate);
  return {
    netVnd: Math.max(0, grossVnd - platformFeeVnd - paypalFeeVnd),
    beforePaypalFee: !hasPaypalFee,
  };
}

/**
 * Aggregates paid/completed (non-refunded) order revenue by Vietnam timezone (UTC+7):
 * today, last 7 days, current month, previous month, MoM % change, and 6-month breakdown.
 */
export function summarizeRevenueTimeline(orders: any[], nowInput?: Date): RevenueTimelineSummary {
  const now = nowInput ?? new Date();
  const nowVn = toVnParts(now) ?? { year: 2026, month: 12, day: 1, dateKey: '2026-12-01', monthKey: '2026-12' };
  const sevenDaysAgoMs = now.getTime() - 7 * 86_400_000;

  const curMeta = makeMonthKey(nowVn.year, nowVn.month);
  const prevMeta = makeMonthKey(nowVn.year, nowVn.month - 1);

  const monthMap = new Map<string, MonthlyRevenueBucket>();
  // Pre-seed last 6 consecutive months ending at current month
  const recentKeys: string[] = [];
  for (let offset = 5; offset >= 0; offset -= 1) {
    const meta = makeMonthKey(nowVn.year, nowVn.month - offset);
    recentKeys.push(meta.monthKey);
    monthMap.set(meta.monthKey, {
      monthKey: meta.monthKey,
      labelVi: meta.labelVi,
      labelEn: meta.labelEn,
      ordersCount: 0,
      grossVnd: 0,
      netVnd: 0,
      netIsBeforePaypalFee: false,
      completedOrdersCount: 0,
      recognizedNetVnd: 0,
      escrowPendingOrdersCount: 0,
      escrowPendingGrossVnd: 0,
      escrowPendingNetVnd: 0,
    });
  }

  const today: RevenueBucket = {
    ordersCount: 0,
    grossVnd: 0,
    netVnd: 0,
    netIsBeforePaypalFee: false,
    completedOrdersCount: 0,
    recognizedNetVnd: 0,
    escrowPendingOrdersCount: 0,
    escrowPendingGrossVnd: 0,
    escrowPendingNetVnd: 0,
  };
  const last7Days: RevenueBucket = {
    ordersCount: 0,
    grossVnd: 0,
    netVnd: 0,
    netIsBeforePaypalFee: false,
    completedOrdersCount: 0,
    recognizedNetVnd: 0,
    escrowPendingOrdersCount: 0,
    escrowPendingGrossVnd: 0,
    escrowPendingNetVnd: 0,
  };

  for (const o of Array.isArray(orders) ? orders : []) {
    if (!isCountableRevenueOrder(o)) continue;

    const isCompleted = String(o?.status || '').toLowerCase() === 'completed';
    const gross = Math.max(0, Number(o?.total_amount || 0));
    const { netVnd: net, beforePaypalFee } = computeOrderNetVnd(o, gross);
    const rawTs = o?.created_at || o?.createdAt || o?.updated_at;
    const tsDate = rawTs ? new Date(rawTs) : null;
    const parts = tsDate ? toVnParts(tsDate) : null;
    if (!parts || !tsDate) continue;

    const accumulate = (target: RevenueBucket) => {
      target.ordersCount += 1;
      target.grossVnd += gross;
      target.netVnd += net;
      if (beforePaypalFee) target.netIsBeforePaypalFee = true;
      if (isCompleted) {
        target.completedOrdersCount = (target.completedOrdersCount || 0) + 1;
        target.recognizedNetVnd = (target.recognizedNetVnd || 0) + net;
      } else {
        target.escrowPendingOrdersCount = (target.escrowPendingOrdersCount || 0) + 1;
        target.escrowPendingGrossVnd = (target.escrowPendingGrossVnd || 0) + gross;
        target.escrowPendingNetVnd = (target.escrowPendingNetVnd || 0) + net;
      }
    };

    if (parts.dateKey === nowVn.dateKey) {
      accumulate(today);
    }
    if (tsDate.getTime() >= sevenDaysAgoMs && tsDate.getTime() <= now.getTime() + 60_000) {
      accumulate(last7Days);
    }

    const existing = monthMap.get(parts.monthKey) || {
      monthKey: parts.monthKey,
      labelVi: `Tháng ${parts.month}/${parts.year}`,
      labelEn: `${String(parts.month).padStart(2, '0')}/${parts.year}`,
      ordersCount: 0,
      grossVnd: 0,
      netVnd: 0,
      netIsBeforePaypalFee: false,
      completedOrdersCount: 0,
      recognizedNetVnd: 0,
      escrowPendingOrdersCount: 0,
      escrowPendingGrossVnd: 0,
      escrowPendingNetVnd: 0,
    };
    accumulate(existing);
    monthMap.set(parts.monthKey, existing);
  }

  const currentMonth = monthMap.get(curMeta.monthKey)!;
  const previousMonth = monthMap.get(prevMeta.monthKey)!;
  const monthOverMonthChangePct =
    previousMonth.grossVnd > 0
      ? Number((((currentMonth.grossVnd - previousMonth.grossVnd) / previousMonth.grossVnd) * 100).toFixed(1))
      : null;

  const monthlyBreakdown = recentKeys.map((k) => monthMap.get(k)!);

  return {
    todayDateKey: nowVn.dateKey,
    today,
    last7Days,
    currentMonth,
    previousMonth,
    monthOverMonthChangePct,
    monthlyBreakdown,
  };
}

export function formatRevenueTimelineForPrompt(rt: RevenueTimelineSummary): string {
  const mom =
    rt.monthOverMonthChangePct !== null
      ? ` (${rt.monthOverMonthChangePct >= 0 ? '+' : ''}${rt.monthOverMonthChangePct}% vs ${rt.previousMonth.monthKey})`
      : '';
  const netTag = (b: RevenueBucket) =>
    b.netIsBeforePaypalFee ? `${b.netVnd.toLocaleString('vi-VN')} VND (est. before PayPal fee)` : `${b.netVnd.toLocaleString('vi-VN')} VND`;
  const monthsLine = rt.monthlyBreakdown
    .map(
      (m) =>
        `${m.monthKey}: ${m.ordersCount} orders (completed=${m.completedOrdersCount || 0}, recognized_net=${(m.recognizedNetVnd || 0).toLocaleString('vi-VN')} VND, escrow_pending=${(m.escrowPendingGrossVnd || 0).toLocaleString('vi-VN')} VND), gross=${m.grossVnd.toLocaleString('vi-VN')} VND, net=${netTag(m)}`
    )
    .join(' | ');
  return [
    `Today (${rt.todayDateKey}): ${rt.today.ordersCount} orders (completed=${rt.today.completedOrdersCount || 0}, recognized_net=${(rt.today.recognizedNetVnd || 0).toLocaleString('vi-VN')} VND, escrow_pending=${(rt.today.escrowPendingGrossVnd || 0).toLocaleString('vi-VN')} VND), gross=${rt.today.grossVnd.toLocaleString('vi-VN')} VND, net=${netTag(rt.today)}`,
    `Last 7 days: ${rt.last7Days.ordersCount} orders, recognized_net=${(rt.last7Days.recognizedNetVnd || 0).toLocaleString('vi-VN')} VND, gross=${rt.last7Days.grossVnd.toLocaleString('vi-VN')} VND`,
    `Current Month (${rt.currentMonth.monthKey}): ${rt.currentMonth.ordersCount} orders (completed=${rt.currentMonth.completedOrdersCount || 0}, recognized_net=${(rt.currentMonth.recognizedNetVnd || 0).toLocaleString('vi-VN')} VND, escrow_pending=${(rt.currentMonth.escrowPendingGrossVnd || 0).toLocaleString('vi-VN')} VND), gross=${rt.currentMonth.grossVnd.toLocaleString('vi-VN')} VND, net=${netTag(rt.currentMonth)}${mom}`,
    `Previous Month (${rt.previousMonth.monthKey}): ${rt.previousMonth.ordersCount} orders, recognized_net=${(rt.previousMonth.recognizedNetVnd || 0).toLocaleString('vi-VN')} VND, gross=${rt.previousMonth.grossVnd.toLocaleString('vi-VN')} VND`,
    `6-Month Breakdown: ${monthsLine}`,
  ].join('\n');
}

export function findRequestedMonthBucket(
  query: string,
  rt: RevenueTimelineSummary
): { kind: 'today' | 'last7days' | 'month'; labelVi: string; labelEn: string; bucket: RevenueBucket } | null {
  const q = String(query || '').toLowerCase();
  if (/(hôm nay|hom nay|today)/i.test(q)) {
    return {
      kind: 'today',
      labelVi: `Hôm nay (${rt.todayDateKey})`,
      labelEn: `Today (${rt.todayDateKey})`,
      bucket: rt.today,
    };
  }
  if (/(7 ngày|7 ngay|tuần này|tuan nay|last 7|this week)/i.test(q)) {
    return {
      kind: 'last7days',
      labelVi: '7 ngày gần nhất',
      labelEn: 'Last 7 days',
      bucket: rt.last7Days,
    };
  }
  if (/(tháng trước|thang truoc|last month)/i.test(q)) {
    return {
      kind: 'month',
      labelVi: rt.previousMonth.labelVi,
      labelEn: rt.previousMonth.labelEn,
      bucket: rt.previousMonth,
    };
  }
  if (/(tháng này|thang nay|this month)/i.test(q)) {
    return {
      kind: 'month',
      labelVi: rt.currentMonth.labelVi,
      labelEn: rt.currentMonth.labelEn,
      bucket: rt.currentMonth,
    };
  }
  const mMatch = q.match(/(?:tháng|thang|\bt)\s*(\d{1,2})(?:\s*[/-]\s*(\d{4}))?/i);
  if (mMatch) {
    const mm = Number(mMatch[1]);
    if (mm >= 1 && mm <= 12) {
      const mmStr = String(mm).padStart(2, '0');
      const explicitYear = mMatch[2] ? Number(mMatch[2]) : null;
      const found = explicitYear
        ? rt.monthlyBreakdown.find((m) => m.monthKey === `${explicitYear}-${mmStr}`)
        : rt.monthlyBreakdown.find((m) => m.monthKey.endsWith(`-${mmStr}`));
      const year = explicitYear ?? (found ? Number(found.monthKey.slice(0, 4)) : Number(rt.currentMonth.monthKey.slice(0, 4)));
      return {
        kind: 'month',
        labelVi: `Tháng ${mm}/${year}`,
        labelEn: `${mmStr}/${year}`,
        bucket: found || { ordersCount: 0, grossVnd: 0, netVnd: 0, netIsBeforePaypalFee: false },
      };
    }
  }
  return null;
}

/**
 * Computes token-efficient Top-5 analytics for a single Shop Owner from live PostgreSQL records (0 LLM tokens).
 */
export function summarizeShopCatalogAndReviews(
  products: any[],
  orders: any[],
  reviews: any[],
  shopNameFallback = ''
): ShopAnalyticsSummary {
  const safeProducts = Array.isArray(products) ? products : [];
  const safeOrders = Array.isArray(orders) ? orders : [];
  const safeReviews = Array.isArray(reviews) ? reviews : [];

  // 1. Aggregate true paid/completed sales per product id & name
  const salesByProductId = new Map<string, { qty: number; rev: number }>();
  const salesByProductName = new Map<string, { qty: number; rev: number }>();

  for (const o of safeOrders) {
    if (!isCountableRevenueOrder(o)) continue;
    const items = parseOrderItems(o?.items);
    for (const it of items) {
      const qty = Math.max(1, Number(it?.quantity ?? 1) || 1);
      const unitPrice = Number(it?.unit_price ?? it?.sale_price ?? it?.price ?? it?.product?.sale_price ?? it?.product?.price ?? 0);
      const lineRev = Math.max(0, unitPrice * qty);
      const pid = String(it?.product?.id || it?.product_id || it?.productId || '').trim();
      const pname = String(it?.product?.name || it?.product_name || it?.name || '').trim().toLowerCase();
      if (pid) {
        const prev = salesByProductId.get(pid) || { qty: 0, rev: 0 };
        prev.qty += qty;
        prev.rev += lineRev;
        salesByProductId.set(pid, prev);
      }
      if (pname) {
        const prev = salesByProductName.get(pname) || { qty: 0, rev: 0 };
        prev.qty += qty;
        prev.rev += lineRev;
        salesByProductName.set(pname, prev);
      }
    }
  }

  // 2. Aggregate review stats per product from live reviews (fallback to product fields if present)
  const revAggByProd = new Map<string, { sum: number; count: number }>();
  for (const r of safeReviews) {
    const pid = String(r?.product_id || '').trim();
    const pname = String(r?.product_name || '').trim().toLowerCase();
    const rating = Number(r?.rating || 0);
    if (rating <= 0) continue;
    if (pid) {
      const prev = revAggByProd.get(`id:${pid}`) || { sum: 0, count: 0 };
      prev.sum += rating;
      prev.count += 1;
      revAggByProd.set(`id:${pid}`, prev);
    }
    if (pname) {
      const prev = revAggByProd.get(`name:${pname}`) || { sum: 0, count: 0 };
      prev.sum += rating;
      prev.count += 1;
      revAggByProd.set(`name:${pname}`, prev);
    }
  }

  const outOfStockItems: StockAlertItem[] = [];
  const lowStockItems: StockAlertItem[] = [];
  const categoryMap = new Map<string, CategorySalesItem>();
  const enrichedProducts: ProductAnalyticsItem[] = [];

  for (const p of safeProducts) {
    const id = String(p?.id || '');
    const name = sanitizeText(p?.name, 75);
    const nameLower = name.toLowerCase();
    const brandName = sanitizeText(p?.brand_name || shopNameFallback, 50);
    const category = sanitizeText(p?.category || 'other', 32).toLowerCase();
    const categoryVi = formatCategoryVi(category);
    const slugOrId = sanitizeText(p?.slug || p?.id || '', 90);
    const variants = Array.isArray(p?.variants) ? p.variants : [];
    const { totalStock, sizeStockSummary } = buildSizeStockInfo(variants);

    for (const v of variants) {
      const st = Math.max(0, Number(v?.stock ?? 0));
      const item: StockAlertItem = {
        productName: name,
        brandName,
        size: sanitizeText(v?.size_label || 'STD', 12),
        color: sanitizeText(String(v?.color_name || '').split('(')[0].trim(), 24),
        stock: st,
      };
      if (st === 0 && outOfStockItems.length < 10) {
        outOfStockItems.push(item);
      } else if (st > 0 && st <= 3 && lowStockItems.length < 10) {
        lowStockItems.push(item);
      }
    }

    const sales = salesByProductId.get(id) || salesByProductName.get(nameLower) || { qty: Number(p?.sold_count || 0), rev: 0 };
    const revAgg = revAggByProd.get(`id:${id}`) || revAggByProd.get(`name:${nameLower}`);
    const reviewsCount = revAgg ? revAgg.count : Number(p?.reviews_count || 0);
    const rating = revAgg && revAgg.count > 0 ? Number((revAgg.sum / revAgg.count).toFixed(2)) : Number(p?.rating || 0);

    if (sales.qty > 0) {
      const prevCat = categoryMap.get(category) || { category, categoryVi, soldCount: 0, revenueVnd: 0 };
      prevCat.soldCount += sales.qty;
      prevCat.revenueVnd += sales.rev;
      categoryMap.set(category, prevCat);
    }

    enrichedProducts.push({
      id,
      name,
      brandName,
      category,
      categoryVi,
      price: Number(p?.sale_price || p?.price || 0),
      soldCount: sales.qty,
      revenueVnd: sales.rev,
      rating,
      reviewsCount,
      totalStock,
      sizeStockSummary,
      productUrl: slugOrId ? `/?product=${encodeURIComponent(slugOrId)}` : '/shop',
    });
  }

  const bestSellingProducts = enrichedProducts
    .filter((p) => p.soldCount > 0)
    .sort((a, b) => b.soldCount - a.soldCount || b.revenueVnd - a.revenueVnd)
    .slice(0, 5);

  const bestSellingCategories = Array.from(categoryMap.values())
    .sort((a, b) => b.soldCount - a.soldCount || b.revenueVnd - a.revenueVnd)
    .slice(0, 5);

  const topRatedProducts = enrichedProducts
    .filter((p) => p.reviewsCount > 0)
    .sort((a, b) => b.rating - a.rating || b.reviewsCount - a.reviewsCount)
    .slice(0, 5);

  const lowRatedProducts = enrichedProducts
    .filter((p) => p.reviewsCount > 0 && p.rating <= 3.0)
    .sort((a, b) => a.rating - b.rating || b.reviewsCount - a.reviewsCount)
    .slice(0, 5);

  const positiveReviews: ReviewSnippetItem[] = safeReviews
    .filter((r) => Number(r?.rating || 0) >= 4)
    .slice(0, 5)
    .map((r) => ({
      productName: sanitizeText(r?.product_name, 70),
      brandName: sanitizeText(shopNameFallback, 50),
      rating: Number(r?.rating || 5),
      comment: sanitizeText(r?.comment || '(Đánh giá sao không kèm nội dung)', 130),
      replied: Boolean(r?.shop_reply && String(r.shop_reply).trim()),
      productUrl: r?.product_slug ? `/?product=${encodeURIComponent(sanitizeText(r.product_slug, 90))}` : '/shop',
    }));

  const negativeReviews: ReviewSnippetItem[] = safeReviews
    .filter((r) => Number(r?.rating || 0) > 0 && Number(r?.rating || 0) <= 2)
    .slice(0, 5)
    .map((r) => ({
      productName: sanitizeText(r?.product_name, 70),
      brandName: sanitizeText(shopNameFallback, 50),
      rating: Number(r?.rating || 1),
      comment: sanitizeText(r?.comment || '(Đánh giá tiêu cực không kèm nội dung)', 130),
      replied: Boolean(r?.shop_reply && String(r.shop_reply).trim()),
      productUrl: r?.product_slug ? `/?product=${encodeURIComponent(sanitizeText(r.product_slug, 90))}` : '/shop',
    }));

  const stockByProduct = enrichedProducts.slice(0, 12).map((p) => ({
    name: p.name,
    totalStock: p.totalStock,
    sizeStockSummary: p.sizeStockSummary,
    productUrl: p.productUrl,
  }));

  const revenueTimeline = summarizeRevenueTimeline(safeOrders);

  return {
    bestSellingProducts,
    bestSellingCategories,
    topRatedProducts,
    lowRatedProducts,
    positiveReviews,
    negativeReviews,
    outOfStockItems,
    lowStockItems,
    stockByProduct,
    revenueTimeline,
    hasAnySales: bestSellingProducts.length > 0,
    hasAnyReviews: safeReviews.length > 0 || topRatedProducts.length > 0,
    hasNegativeReviews: negativeReviews.length > 0 || lowRatedProducts.length > 0,
  };
}

/**
 * Computes token-efficient platform-wide Top-5 quality, sales, stock & complaint summaries for Admin Copilot.
 */
export function summarizeAdminCatalogAndQuality(
  allProducts: any[],
  allOrders: any[],
  rawNegativeReviews: any[],
  rawPositiveReviews: any[]
): AdminAnalyticsSummary {
  const safeProducts = Array.isArray(allProducts) ? allProducts : [];
  const safeOrders = Array.isArray(allOrders) ? allOrders : [];
  const safeNeg = Array.isArray(rawNegativeReviews) ? rawNegativeReviews : [];
  const safePos = Array.isArray(rawPositiveReviews) ? rawPositiveReviews : [];

  const enriched: ProductAnalyticsItem[] = [];
  const outOfStockProducts: AdminAnalyticsSummary['outOfStockProducts'] = [];
  const lowStockProducts: AdminAnalyticsSummary['lowStockProducts'] = [];

  for (const p of safeProducts) {
    const id = String(p?.id || '');
    const name = sanitizeText(p?.name, 75);
    const brandName = sanitizeText(p?.brand_name || 'FitVision', 50);
    const category = sanitizeText(p?.category || 'other', 32).toLowerCase();
    const slugOrId = sanitizeText(p?.slug || p?.id || '', 90);
    const productUrl = slugOrId ? `/?product=${encodeURIComponent(slugOrId)}` : '/admin';
    const variants = Array.isArray(p?.variants) ? p.variants : [];
    const { totalStock, sizeStockSummary, hasLowStock } = buildSizeStockInfo(variants);

    if (variants.length > 0 && totalStock === 0 && outOfStockProducts.length < 5) {
      outOfStockProducts.push({ name, brandName, productUrl });
    } else if (variants.length > 0 && hasLowStock && lowStockProducts.length < 5) {
      lowStockProducts.push({ name, brandName, totalStock, sizeStockSummary, productUrl });
    }

    enriched.push({
      id,
      name,
      brandName,
      category,
      categoryVi: formatCategoryVi(category),
      price: Number(p?.sale_price || p?.price || 0),
      soldCount: Math.max(0, Number(p?.sold_count || 0)),
      revenueVnd: Math.max(0, Number(p?.sold_count || 0)) * Number(p?.sale_price || p?.price || 0),
      rating: Number(p?.rating || 0),
      reviewsCount: Math.max(0, Number(p?.reviews_count || 0)),
      totalStock,
      sizeStockSummary,
      productUrl,
    });
  }

  const bestSellingProducts = enriched
    .filter((p) => p.soldCount > 0)
    .sort((a, b) => b.soldCount - a.soldCount || b.rating - a.rating)
    .slice(0, 5);

  const topRatedProducts = enriched
    .filter((p) => p.reviewsCount > 0)
    .sort((a, b) => b.rating - a.rating || b.reviewsCount - a.reviewsCount)
    .slice(0, 5);

  const poorlyRatedProducts = enriched
    .filter((p) => p.reviewsCount > 0 && p.rating <= 3.0)
    .sort((a, b) => a.rating - b.rating || b.reviewsCount - a.reviewsCount)
    .slice(0, 5);

  const negativeReviews: ReviewSnippetItem[] = safeNeg.slice(0, 8).map((r) => {
    const slug = sanitizeText(r?.product_slug || r?.product_id || '', 90);
    return {
      productName: sanitizeText(r?.product_name, 70),
      brandName: sanitizeText(r?.brand_name || 'Shop', 50),
      rating: Number(r?.rating || 1),
      comment: sanitizeText(r?.comment || '(Đánh giá tiêu cực)', 130),
      productUrl: slug ? `/?product=${encodeURIComponent(slug)}` : '/admin',
    };
  });

  const positiveReviews: ReviewSnippetItem[] = safePos.slice(0, 5).map((r) => {
    const slug = sanitizeText(r?.product_slug || r?.product_id || '', 90);
    return {
      productName: sanitizeText(r?.product_name, 70),
      brandName: sanitizeText(r?.brand_name || 'Shop', 50),
      rating: Number(r?.rating || 5),
      comment: sanitizeText(r?.comment || '', 130),
      productUrl: slug ? `/?product=${encodeURIComponent(slug)}` : '/admin',
    };
  });

  const returnComplaints: AdminReturnComplaintItem[] = safeOrders
    .filter((o) => {
      const rs = String(o?.return_status || 'NONE').toUpperCase();
      return rs !== 'NONE' && rs !== '';
    })
    .slice(0, 8)
    .map((o) => ({
      orderId: sanitizeText(o?.id, 32),
      storeName: sanitizeText(o?.store_name || 'Shop', 50),
      returnStatus: sanitizeText(o?.return_status || '', 24),
      reason: sanitizeText(o?.return_reason || o?.note || 'Yêu cầu trả/hoàn hàng', 120),
      totalAmount: Number(o?.total_amount || 0),
    }));

  const revenueTimeline = summarizeRevenueTimeline(safeOrders);

  return {
    bestSellingProducts,
    topRatedProducts,
    poorlyRatedProducts,
    negativeReviews,
    positiveReviews,
    returnComplaints,
    outOfStockProducts,
    lowStockProducts,
    revenueTimeline,
    hasAnySales: bestSellingProducts.length > 0,
    hasAnyReviews: topRatedProducts.length > 0 || negativeReviews.length > 0 || positiveReviews.length > 0,
    hasNegativeReviews: poorlyRatedProducts.length > 0 || negativeReviews.length > 0,
    hasReturnComplaints: returnComplaints.length > 0,
  };
}
