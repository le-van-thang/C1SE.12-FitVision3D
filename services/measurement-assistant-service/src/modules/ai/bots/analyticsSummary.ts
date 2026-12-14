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
    if (String(o?.status || '') === 'cancelled') continue;
    if (String(o?.payment_status || '') !== 'paid' && String(o?.status || '') !== 'completed') continue;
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

  return {
    bestSellingProducts,
    topRatedProducts,
    poorlyRatedProducts,
    negativeReviews,
    positiveReviews,
    returnComplaints,
    outOfStockProducts,
    lowStockProducts,
    hasAnySales: bestSellingProducts.length > 0,
    hasAnyReviews: topRatedProducts.length > 0 || negativeReviews.length > 0 || positiveReviews.length > 0,
    hasNegativeReviews: poorlyRatedProducts.length > 0 || negativeReviews.length > 0,
    hasReturnComplaints: returnComplaints.length > 0,
  };
}
