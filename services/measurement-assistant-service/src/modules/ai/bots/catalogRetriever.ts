function sanitizeField(value: unknown, maxLen: number): string {
  return String(value ?? '')
    .replace(/[\u0000-\u001F\u007F]/g, ' ')
    .replace(/```|<<<|>>>/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

export type CatalogQueryIntent =
  | 'newest'
  | 'top_rated'
  | 'bestseller'
  | 'on_sale'
  | 'cheapest'
  | 'most_expensive'
  | 'general';

export type CatalogHonestyNotice =
  | 'NONE'
  | 'EMPTY_CATALOG'
  | 'NO_REVIEWS_YET'
  | 'NO_SALES_YET'
  | 'NO_SALE_ITEMS'
  | 'NO_FILTER_MATCH';

export interface EnrichedCatalogItem {
  id: string;
  name: string;
  brand: string;
  shopUrl: string;
  shopTier: string;
  category: string;
  genderTarget: string;
  fabric: string;
  originalPrice: number;
  salePrice: number | null;
  effectivePrice: number;
  discountPct: number;
  rating: number;
  reviewsCount: number;
  soldCount: number;
  inStockSizes: string[];
  sizeStockSummary: string;
  totalStock: number;
  colors: string[];
  productUrl: string;
  createdAt: string;
  createdAtMs: number;
}

export interface CatalogTelemetry {
  totalProducts: number;
  reviewedProductsCount: number;
  soldProductsCount: number;
  onSaleProductsCount: number;
  priceMin: number;
  priceMax: number;
}

export interface ParsedCatalogQuery {
  intent: CatalogQueryIntent;
  requestedDisplayCount: number;
  categoryHint: string | null;
  genderHint: 'male' | 'female' | null;
  minPriceVnd: number | null;
  maxPriceVnd: number | null;
  keywords: string[];
}

export interface RetrievedCatalogResult {
  items: EnrichedCatalogItem[];
  parsed: ParsedCatalogQuery;
  telemetry: CatalogTelemetry;
  honestyNotice: CatalogHonestyNotice;
}

function stripDiacritics(input: string): string {
  return String(input || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase();
}

function parseVndAmount(numStr: string, unitStr?: string): number {
  const cleanNum = parseFloat(numStr.replace(/,/g, '.'));
  if (!Number.isFinite(cleanNum) || cleanNum <= 0) return 0;
  const u = (unitStr || '').toLowerCase();
  if (u === 'tr' || u === 'trieu' || u === 'm') {
    return Math.round(cleanNum * 1_000_000);
  }
  if (u === 'k' || u === 'nghin' || u === 'ngan') {
    return Math.round(cleanNum * 1_000);
  }
  // If user writes "500.000" or "500000"
  const rawDigits = Number(numStr.replace(/[.,]/g, ''));
  return Number.isFinite(rawDigits) && rawDigits >= 10_000 ? rawDigits : Math.round(cleanNum * 1_000);
}

const STOP_WORDS = new Set([
  'san', 'pham', 'sp', 'cho', 'toi', 'minh', 'em', 'anh', 'chi', 'ban', 'xem', 'tim', 'goi', 'y',
  'tu', 'van', 'co', 'khong', 'ko', 'k', 'nao', 'nhat', 'moi', 'cu', 'tot', 'cao', 're', 'dat',
  'ban', 'chay', 'danh', 'gia', 'giam', 'sale', 'mua', 'mac', 'vua', 'size', 'sz', 'va', 'hoac',
  'cua', 'shop', 'gian', 'hang', 'duoi', 'tren', 'tu', 'den', 'tam', 'khoang', 'la', 'gi', 'nhieu',
  'the', 'for', 'with', 'show', 'me', 'best', 'top', 'new', 'newest', 'latest', 'cheap', 'cheapest',
  'expensive', 'rated', 'selling', 'product', 'products', 'items', 'item', 'price', 'under', 'over',
]);

export function mapRawProductToEnriched(p: any): EnrichedCatalogItem {
  const variants = Array.isArray(p?.variants) ? p.variants : [];
  const inStockSizes = Array.from(
    new Set(
      variants
        .filter((v: any) => Number(v?.stock ?? 0) > 0 && v?.size_label)
        .map((v: any) => sanitizeField(v.size_label, 12))
    )
  ) as string[];
  const stockBySizeMap = new Map<string, number>();
  let totalStock = 0;
  for (const v of variants) {
    const st = Math.max(0, Number(v?.stock ?? 0));
    totalStock += st;
    if (v?.size_label) {
      const lbl = sanitizeField(v.size_label, 12);
      stockBySizeMap.set(lbl, (stockBySizeMap.get(lbl) || 0) + st);
    }
  }
  const sizeStockSummary = Array.from(stockBySizeMap.entries())
    .map(([sz, cnt]) => `${sz}:${cnt}`)
    .join(', ');
  const colors = Array.from(
    new Set(
      variants
        .filter((v: any) => Number(v?.stock ?? 0) > 0 && v?.color_name)
        .map((v: any) => sanitizeField(String(v.color_name).split('(')[0].trim(), 24))
    )
  ).slice(0, 5) as string[];

  const slugOrId = sanitizeField(p?.slug || p?.id || '', 90);
  const brand = sanitizeField(p?.brand_name || 'FitVision', 40);
  const originalPrice = Math.max(0, Number(p?.price || 0));
  const rawSale = p?.sale_price != null ? Number(p.sale_price) : null;
  const salePrice = rawSale && rawSale > 0 && rawSale < originalPrice ? rawSale : null;
  const effectivePrice = salePrice ?? originalPrice;
  const discountPct =
    salePrice && originalPrice > 0 ? Math.round(((originalPrice - salePrice) / originalPrice) * 100) : 0;

  const createdRaw = p?.created_at ? new Date(p.created_at) : null;
  const createdAtMs = createdRaw && !Number.isNaN(createdRaw.getTime()) ? createdRaw.getTime() : 0;
  const createdAt = createdAtMs > 0 ? new Date(createdAtMs).toISOString().slice(0, 10) : '';

  return {
    id: sanitizeField(p?.id || slugOrId, 80),
    name: sanitizeField(p?.name, 90),
    brand,
    shopUrl: `/stores/${encodeURIComponent(brand)}`,
    shopTier: sanitizeField(p?.shop_tier || (p?.is_mall ? 'MALL' : 'REGULAR'), 16),
    category: sanitizeField(p?.category, 40),
    genderTarget: sanitizeField(p?.gender_target || 'unisex', 16),
    fabric: sanitizeField(p?.fabric_material || '', 60),
    originalPrice,
    salePrice,
    effectivePrice,
    discountPct,
    rating: Number(p?.rating || 0),
    reviewsCount: Math.max(0, Number(p?.reviews_count || 0)),
    soldCount: Math.max(0, Number(p?.sold_count || 0)),
    inStockSizes,
    sizeStockSummary,
    totalStock,
    colors,
    productUrl: slugOrId ? `/?product=${encodeURIComponent(slugOrId)}` : '/',
    createdAt,
    createdAtMs,
  };
}

export function detectCatalogQuery(rawQuery: string): ParsedCatalogQuery {
  const q = stripDiacritics(rawQuery);

  let intent: CatalogQueryIntent = 'general';
  if (/(moi\s*nhat|moi\s*ve|vua\s*dang|vua\s*ra|moi\s*len\s*ke|newest|latest|new\s*arrival)/i.test(q)) {
    intent = 'newest';
  } else if (/(danh\s*gia\s*cao|nhieu\s*sao|5\s*sao|4\s*sao|5s|4s|review\s*tot|tot\s*nhat|top\s*rated|highest\s*rated|best\s*rated)/i.test(q)) {
    intent = 'top_rated';
  } else if (/(ban\s*chay|mua\s*nhieu|pho\s*bien|best\s*sell|bestseller|most\s*popular|hot\s*nhat)/i.test(q)) {
    intent = 'bestseller';
  } else if (/(giam\s*gia|dang\s*sale|khuyen\s*mai|uu\s*dai|flash\s*sale|\bsale\b|discount|on\s*sale)/i.test(q)) {
    intent = 'on_sale';
  } else if (/(re\s*nhat|gia\s*re|gia\s*thap|it\s*tien|cheapest|lowest\s*price|budget)/i.test(q)) {
    intent = 'cheapest';
  } else if (/(dat\s*nhat|mac\s*nhat|cao\s*cap\s*nhat|most\s*expensive|highest\s*price|luxury)/i.test(q)) {
    intent = 'most_expensive';
  }

  let requestedDisplayCount = 3;
  const topNMatch = q.match(/\b(?:top|lay|cho|xem)\s*(\d)\b/);
  if (topNMatch) {
    requestedDisplayCount = Math.max(1, Math.min(5, Number(topNMatch[1])));
  }

  let categoryHint: string | null = null;
  if (/(so\s*mi|shirt)/i.test(q)) categoryHint = 'shirt';
  else if (/\bpolo\b/i.test(q)) categoryHint = 'polo';
  else if (/(kaki|chino)/i.test(q)) categoryHint = 'chinos';
  else if (/(quan|tay|pants|trouser)/i.test(q)) categoryHint = 'pants';
  else if (/(dam|vay|dress)/i.test(q)) categoryHint = 'dress';
  else if (/(blazer|vest)/i.test(q)) categoryHint = 'blazer';

  let genderHint: 'male' | 'female' | null = null;
  if (/\b(nu|ban\s*gai|chi|dam|vay|female|women|woman)\b/i.test(q)) genderHint = 'female';
  else if (/\b(nam|ban\s*trai|anh|male|men|man)\b/i.test(q)) genderHint = 'male';

  let minPriceVnd: number | null = null;
  let maxPriceVnd: number | null = null;

  const rangeMatch = q.match(
    /(?:tu\s*)?(\d+(?:[.,]\d+)?)\s*(k|tr|trieu|nghin|ngan|m)?\s*(?:-|den|toi|to)\s*(\d+(?:[.,]\d+)?)\s*(k|tr|trieu|nghin|ngan|m)/i
  );
  if (rangeMatch) {
    const a = parseVndAmount(rangeMatch[1], rangeMatch[2] || rangeMatch[4]);
    const b = parseVndAmount(rangeMatch[3], rangeMatch[4]);
    if (a > 0 && b > 0) {
      minPriceVnd = Math.min(a, b);
      maxPriceVnd = Math.max(a, b);
    }
  } else {
    const underMatch = q.match(/(?:duoi|<=|nho\s*hon|under|below|max)\s*(\d+(?:[.,]\d+)?)\s*(k|tr|trieu|nghin|ngan|m|d|vnd)?/i);
    if (underMatch) {
      const val = parseVndAmount(underMatch[1], underMatch[2]);
      if (val >= 50_000) maxPriceVnd = val;
    }
    const overMatch = q.match(/(?:tren|>=|lon\s*hon|over|above|min)\s*(\d+(?:[.,]\d+)?)\s*(k|tr|trieu|nghin|ngan|m|d|vnd)?/i);
    if (overMatch) {
      const val = parseVndAmount(overMatch[1], overMatch[2]);
      if (val >= 50_000) minPriceVnd = val;
    }
    const aroundMatch = q.match(/(?:tam|khoang|around)\s*(\d+(?:[.,]\d+)?)\s*(k|tr|trieu|nghin|ngan|m)/i);
    if (aroundMatch && maxPriceVnd === null && minPriceVnd === null) {
      const mid = parseVndAmount(aroundMatch[1], aroundMatch[2]);
      if (mid >= 100_000) {
        minPriceVnd = Math.round(mid * 0.75);
        maxPriceVnd = Math.round(mid * 1.25);
      }
    }
  }

  const keywords = q
    .split(/[^a-z0-9]+/)
    .filter((tok) => tok.length >= 2 && !STOP_WORDS.has(tok) && !/^\d+$/.test(tok))
    .slice(0, 8);

  return {
    intent,
    requestedDisplayCount,
    categoryHint,
    genderHint,
    minPriceVnd,
    maxPriceVnd,
    keywords,
  };
}

/**
 * Query-aware, token-efficient Catalog RAG Retriever.
 * Scans ALL products in backend code (0 LLM tokens) and returns ONLY the most relevant Top-K slice
 * (Top 5 for ranking queries like newest/bestseller/top_rated/on_sale/cheapest, Top 8 for general browsing)
 * plus ground-truth telemetry so the LLM never hallucinates reviews or sales counts.
 */
export function retrieveCatalogForQuery(
  rawProducts: any[],
  rawQuery: string,
  options?: { rankingLimit?: number; generalLimit?: number }
): RetrievedCatalogResult {
  const allItems = Array.isArray(rawProducts) ? rawProducts.map(mapRawProductToEnriched) : [];
  const parsed = detectCatalogQuery(rawQuery);

  const reviewedItems = allItems.filter((p) => p.reviewsCount > 0);
  const soldItems = allItems.filter((p) => p.soldCount > 0);
  const onSaleItems = allItems.filter((p) => p.discountPct > 0);
  const prices = allItems.map((p) => p.effectivePrice).filter((v) => v > 0);

  const telemetry: CatalogTelemetry = {
    totalProducts: allItems.length,
    reviewedProductsCount: reviewedItems.length,
    soldProductsCount: soldItems.length,
    onSaleProductsCount: onSaleItems.length,
    priceMin: prices.length > 0 ? Math.min(...prices) : 0,
    priceMax: prices.length > 0 ? Math.max(...prices) : 0,
  };

  if (allItems.length === 0) {
    return { items: [], parsed, telemetry, honestyNotice: 'EMPTY_CATALOG' };
  }

  const rankingLimit = options?.rankingLimit ?? 5;
  const generalLimit = options?.generalLimit ?? 8;

  // Apply hard filters (category, gender, price range) when user explicitly requested them
  let pool = allItems.filter((p) => {
    if (parsed.categoryHint) {
      const cat = stripDiacritics(p.category);
      if (parsed.categoryHint === 'chinos') {
        const isChinos =
          cat.includes('chinos') ||
          (cat.includes('pants') && /(kaki|chino)/i.test(stripDiacritics(`${p.name} ${p.description}`)));
        if (!isChinos) return false;
      } else if (parsed.categoryHint === 'pants') {
        if (!cat.includes('pants') && !cat.includes('chinos')) return false;
      } else if (!cat.includes(parsed.categoryHint)) {
        return false;
      }
    }
    if (parsed.genderHint) {
      const g = stripDiacritics(p.genderTarget);
      if (g && g !== 'unisex' && g !== parsed.genderHint) return false;
    }
    if (parsed.minPriceVnd !== null && p.effectivePrice < parsed.minPriceVnd) return false;
    if (parsed.maxPriceVnd !== null && p.effectivePrice > parsed.maxPriceVnd) return false;
    return true;
  });

  let honestyNotice: CatalogHonestyNotice = 'NONE';
  if (pool.length === 0) {
    honestyNotice = 'NO_FILTER_MATCH';
    pool = [...allItems];
  }

  // Sort & narrow by intent (saving 70-90% tokens when DB holds hundreds of products!)
  if (parsed.intent === 'newest') {
    const sorted = [...pool].sort((a, b) => b.createdAtMs - a.createdAtMs);
    return { items: sorted.slice(0, rankingLimit), parsed, telemetry, honestyNotice };
  }

  if (parsed.intent === 'top_rated') {
    const withReviews = pool.filter((p) => p.reviewsCount > 0);
    if (withReviews.length === 0) {
      const fallbackNewest = [...pool].sort((a, b) => b.createdAtMs - a.createdAtMs).slice(0, rankingLimit);
      return { items: fallbackNewest, parsed, telemetry, honestyNotice: 'NO_REVIEWS_YET' };
    }
    const sorted = [...withReviews].sort((a, b) => b.rating - a.rating || b.reviewsCount - a.reviewsCount);
    return { items: sorted.slice(0, rankingLimit), parsed, telemetry, honestyNotice };
  }

  if (parsed.intent === 'bestseller') {
    const withSales = pool.filter((p) => p.soldCount > 0);
    if (withSales.length === 0) {
      const fallbackNewest = [...pool].sort((a, b) => b.createdAtMs - a.createdAtMs).slice(0, rankingLimit);
      return { items: fallbackNewest, parsed, telemetry, honestyNotice: 'NO_SALES_YET' };
    }
    const sorted = [...withSales].sort((a, b) => b.soldCount - a.soldCount || b.rating - a.rating);
    return { items: sorted.slice(0, rankingLimit), parsed, telemetry, honestyNotice };
  }

  if (parsed.intent === 'on_sale') {
    const discounted = pool.filter((p) => p.discountPct > 0);
    if (discounted.length === 0) {
      const fallbackNewest = [...pool].sort((a, b) => b.createdAtMs - a.createdAtMs).slice(0, rankingLimit);
      return { items: fallbackNewest, parsed, telemetry, honestyNotice: 'NO_SALE_ITEMS' };
    }
    const sorted = [...discounted].sort((a, b) => b.discountPct - a.discountPct || a.effectivePrice - b.effectivePrice);
    return { items: sorted.slice(0, rankingLimit), parsed, telemetry, honestyNotice };
  }

  if (parsed.intent === 'cheapest') {
    const sorted = [...pool].sort((a, b) => a.effectivePrice - b.effectivePrice);
    return { items: sorted.slice(0, rankingLimit), parsed, telemetry, honestyNotice };
  }

  if (parsed.intent === 'most_expensive') {
    const sorted = [...pool].sort((a, b) => b.effectivePrice - a.effectivePrice);
    return { items: sorted.slice(0, rankingLimit), parsed, telemetry, honestyNotice };
  }

  // General browsing / sizing / outfit pairing: score by keyword match + recency + sales + rating
  const scored = pool.map((p) => {
    const haystack = stripDiacritics(`${p.name} ${p.brand} ${p.category} ${p.fabric} ${p.colors.join(' ')}`);
    let score = 0;
    for (const kw of parsed.keywords) {
      if (haystack.includes(kw)) score += 10;
    }
    if (p.soldCount > 0) score += Math.min(8, p.soldCount);
    if (p.reviewsCount > 0) score += p.rating;
    if (p.shopTier === 'MALL') score += 2;
    return { item: p, score };
  });

  scored.sort((a, b) => b.score - a.score || b.item.createdAtMs - a.item.createdAtMs);
  return {
    items: scored.slice(0, generalLimit).map((x) => x.item),
    parsed,
    telemetry,
    honestyNotice,
  };
}
