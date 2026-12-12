export type ProductSortKey =
  | 'default'
  | 'bestseller'
  | 'top-rated'
  | 'most-reviewed'
  | 'newest'
  | 'fit-desc'
  | 'price-asc'
  | 'price-desc';

export type ProductHighlightFilter = 'all' | 'bestseller' | 'top-rated' | 'discount';

export interface FilterableProduct {
  id: string;
  price: number;
  sale_price?: number;
  rating?: number;
  reviews_count?: number;
  sold_count?: number;
  is_bestseller?: boolean;
  created_at?: string;
  fitResult?: { match_percentage: number };
}

export function matchesHighlightFilter(
  product: FilterableProduct,
  highlight: ProductHighlightFilter
): boolean {
  if (highlight === 'all') return true;
  if (highlight === 'bestseller') {
    return Number(product.sold_count || 0) > 0 || Boolean(product.is_bestseller);
  }
  if (highlight === 'top-rated') {
    return Number(product.reviews_count || 0) > 0 && Number(product.rating || 0) >= 4.0;
  }
  if (highlight === 'discount') {
    return Boolean(product.sale_price && product.sale_price > 0 && product.sale_price < product.price);
  }
  return true;
}

export function sortStorefrontProducts<T extends FilterableProduct>(
  items: T[],
  sortBy: ProductSortKey | string
): T[] {
  const list = [...items];

  if (sortBy === 'bestseller') {
    list.sort((a, b) => {
      const soldDiff = Number(b.sold_count || 0) - Number(a.sold_count || 0);
      if (soldDiff !== 0) return soldDiff;
      const badgeDiff = Number(Boolean(b.is_bestseller)) - Number(Boolean(a.is_bestseller));
      if (badgeDiff !== 0) return badgeDiff;
      const revDiff = Number(b.reviews_count || 0) - Number(a.reviews_count || 0);
      if (revDiff !== 0) return revDiff;
      return Number(b.rating || 0) - Number(a.rating || 0);
    });
  } else if (sortBy === 'top-rated') {
    list.sort((a, b) => {
      const aHasReviews = Number(a.reviews_count || 0) > 0 ? 1 : 0;
      const bHasReviews = Number(b.reviews_count || 0) > 0 ? 1 : 0;
      if (bHasReviews !== aHasReviews) return bHasReviews - aHasReviews;
      const ratingDiff = Number(b.rating || 0) - Number(a.rating || 0);
      if (ratingDiff !== 0) return ratingDiff;
      const revDiff = Number(b.reviews_count || 0) - Number(a.reviews_count || 0);
      if (revDiff !== 0) return revDiff;
      return Number(b.sold_count || 0) - Number(a.sold_count || 0);
    });
  } else if (sortBy === 'most-reviewed') {
    list.sort((a, b) => {
      const revDiff = Number(b.reviews_count || 0) - Number(a.reviews_count || 0);
      if (revDiff !== 0) return revDiff;
      const ratingDiff = Number(b.rating || 0) - Number(a.rating || 0);
      if (ratingDiff !== 0) return ratingDiff;
      return Number(b.sold_count || 0) - Number(a.sold_count || 0);
    });
  } else if (sortBy === 'newest') {
    list.sort((a, b) => {
      const aTime = a.created_at ? new Date(a.created_at).getTime() : 0;
      const bTime = b.created_at ? new Date(b.created_at).getTime() : 0;
      if (bTime !== aTime) return bTime - aTime;
      return String(b.id).localeCompare(String(a.id));
    });
  } else if (sortBy === 'fit-desc') {
    list.sort((a, b) => (b.fitResult?.match_percentage || 0) - (a.fitResult?.match_percentage || 0));
  } else if (sortBy === 'price-asc') {
    list.sort((a, b) => (a.sale_price || a.price) - (b.sale_price || b.price));
  } else if (sortBy === 'price-desc') {
    list.sort((a, b) => (b.sale_price || b.price) - (a.sale_price || a.price));
  }

  return list;
}
