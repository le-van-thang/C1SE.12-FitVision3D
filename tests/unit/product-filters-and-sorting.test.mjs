import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '../..');

function read(relPath) {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

function loadTsModule(relPath) {
  const src = read(relPath);
  const transpiled = ts.transpileModule(src, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const mod = { exports: {} };
  const fn = new Function('exports', 'module', transpiled);
  fn(mod.exports, mod);
  return mod.exports;
}

const { matchesHighlightFilter, sortStorefrontProducts } = loadTsModule(
  'apps/web/src/features/ecommerce/productFilterHelpers.ts'
);

const SAMPLE_PRODUCTS = [
  {
    id: 'p-unreviewed-default',
    price: 500000,
    rating: 5.0,
    reviews_count: 0,
    sold_count: 0,
    is_bestseller: false,
    created_at: '2026-12-01T10:00:00Z',
    fitResult: { match_percentage: 82 },
  },
  {
    id: 'p-bestseller',
    price: 900000,
    sale_price: 750000,
    rating: 4.7,
    reviews_count: 15,
    sold_count: 42,
    is_bestseller: true,
    created_at: '2026-12-05T10:00:00Z',
    fitResult: { match_percentage: 91 },
  },
  {
    id: 'p-top-rated',
    price: 1200000,
    rating: 4.95,
    reviews_count: 8,
    sold_count: 10,
    is_bestseller: false,
    created_at: '2026-12-10T10:00:00Z',
    fitResult: { match_percentage: 96 },
  },
  {
    id: 'p-low-rated-popular',
    price: 450000,
    rating: 3.5,
    reviews_count: 25,
    sold_count: 20,
    is_bestseller: false,
    created_at: '2026-12-12T10:00:00Z',
    fitResult: { match_percentage: 88 },
  },
];

describe('Storefront Product Filters & Ranking (Bestseller, Top-Rated, Most-Reviewed, On Sale)', () => {
  it('TC-FILTER-01: matchesHighlightFilter filters bestseller, top-rated (>=4.0 with reviews), discount, and all accurately', () => {
    const bestsellers = SAMPLE_PRODUCTS.filter((p) => matchesHighlightFilter(p, 'bestseller')).map((p) => p.id);
    assert.deepEqual(bestsellers, ['p-bestseller', 'p-top-rated', 'p-low-rated-popular']);

    const topRated = SAMPLE_PRODUCTS.filter((p) => matchesHighlightFilter(p, 'top-rated')).map((p) => p.id);
    assert.deepEqual(topRated, ['p-bestseller', 'p-top-rated']);

    const discounted = SAMPLE_PRODUCTS.filter((p) => matchesHighlightFilter(p, 'discount')).map((p) => p.id);
    assert.deepEqual(discounted, ['p-bestseller']);

    const all = SAMPLE_PRODUCTS.filter((p) => matchesHighlightFilter(p, 'all'));
    assert.equal(all.length, SAMPLE_PRODUCTS.length);
  });

  it('TC-FILTER-02: sortStorefrontProducts ranks bestseller by sold_count DESC with deterministic tie-breakers', () => {
    const sorted = sortStorefrontProducts(SAMPLE_PRODUCTS, 'bestseller').map((p) => p.id);
    assert.deepEqual(sorted, [
      'p-bestseller',        // sold 42
      'p-low-rated-popular', // sold 20
      'p-top-rated',         // sold 10
      'p-unreviewed-default',// sold 0
    ]);
  });

  it('TC-FILTER-03: sortStorefrontProducts ranks top-rated with reviewed items above unreviewed 5.0 defaults', () => {
    const sorted = sortStorefrontProducts(SAMPLE_PRODUCTS, 'top-rated').map((p) => p.id);
    assert.deepEqual(sorted, [
      'p-top-rated',          // 4.95★ (8 reviews)
      'p-bestseller',         // 4.70★ (15 reviews)
      'p-low-rated-popular',  // 3.50★ (25 reviews)
      'p-unreviewed-default', // 5.0★ but 0 reviews -> ranked last
    ]);
  });

  it('TC-FILTER-04: sortStorefrontProducts supports most-reviewed, newest, price-asc, price-desc, fit-desc without mutating input', () => {
    const snapshot = SAMPLE_PRODUCTS.map((p) => p.id);

    assert.deepEqual(
      sortStorefrontProducts(SAMPLE_PRODUCTS, 'most-reviewed').map((p) => p.id),
      ['p-low-rated-popular', 'p-bestseller', 'p-top-rated', 'p-unreviewed-default']
    );
    assert.deepEqual(
      sortStorefrontProducts(SAMPLE_PRODUCTS, 'newest').map((p) => p.id),
      ['p-low-rated-popular', 'p-top-rated', 'p-bestseller', 'p-unreviewed-default']
    );
    assert.deepEqual(
      sortStorefrontProducts(SAMPLE_PRODUCTS, 'price-asc').map((p) => p.id),
      ['p-low-rated-popular', 'p-unreviewed-default', 'p-bestseller', 'p-top-rated']
    );
    assert.deepEqual(
      sortStorefrontProducts(SAMPLE_PRODUCTS, 'price-desc').map((p) => p.id),
      ['p-top-rated', 'p-bestseller', 'p-unreviewed-default', 'p-low-rated-popular']
    );
    assert.deepEqual(
      sortStorefrontProducts(SAMPLE_PRODUCTS, 'fit-desc').map((p) => p.id),
      ['p-top-rated', 'p-bestseller', 'p-low-rated-popular', 'p-unreviewed-default']
    );

    // Original array untouched
    assert.deepEqual(
      SAMPLE_PRODUCTS.map((p) => p.id),
      snapshot
    );
  });

  it('TC-FILTER-05: backend aggregates real sold_count from commerce.orders and frontend wires sidebar, mobile drawer, sort dropdown & XXL chip', () => {
    const catalogRepoSrc = read('services/commerce-service/src/modules/commerce/repositories/settingsCatalog.repository.ts');
    const storeHomeSrc = read('apps/web/src/features/ecommerce/FashionStoreHome.tsx');
    const viJson = read('apps/web/src/i18n/vi.json');
    const enJson = read('apps/web/src/i18n/en.json');

    // Backend computes real sold_count in commerce schema (no cross-schema join)
    assert.match(catalogRepoSrc, /COALESCE\(sales\.sold_count, 0\)::int AS sold_count/);
    assert.match(catalogRepoSrc, /WHERE o\.status <> 'cancelled'\s+AND \(o\.payment_status = 'paid' OR o\.status = 'completed'\)/);

    // Frontend wires highlight filter, ranking sort options, XXL chip, and sold_count label
    assert.match(storeHomeSrc, /matchesHighlightFilter\(item,\s*highlightFilter\)/);
    assert.match(storeHomeSrc, /sortStorefrontProducts\(list,\s*sortBy\)/);
    assert.match(storeHomeSrc, /<option value="bestseller">/);
    assert.match(storeHomeSrc, /<option value="top-rated">/);
    assert.match(storeHomeSrc, /<option value="most-reviewed">/);
    assert.match(storeHomeSrc, /\['XS', 'S', 'M', 'L', 'XL', 'XXL'\]/);
    assert.match(storeHomeSrc, /storefrontW1\.soldCountLabel/);

    // i18n parity in VI and EN
    assert.match(viJson, /"highlightBestseller":\s*"Sản phẩm bán chạy"/);
    assert.match(enJson, /"highlightBestseller":\s*"Best Sellers"/);
    assert.match(viJson, /"highlightTopRated":\s*"Đánh giá cao nhất/);
    assert.match(enJson, /"highlightTopRated":\s*"Top Rated/);
  });

  it('TC-FILTER-06: removes fake seeded reviews_count/ratings and computes real rating & reviews_count live from product_reviews', () => {
    const bootstrapSrc = read('services/commerce-service/src/modules/commerce/commerce.bootstrap.ts');
    const catalogRepoSrc = read('services/commerce-service/src/modules/commerce/repositories/settingsCatalog.repository.ts');
    const shopRepoSrc = read('services/commerce-service/src/modules/commerce/repositories/shop.repository.ts');
    const storeHomeSrc = read('apps/web/src/features/ecommerce/FashionStoreHome.tsx');

    // No fake seeded review counts (142, 98, 73, 64, 51, 110) or fake usr-101/usr-102 demo reviews in commerce.bootstrap.ts
    assert.doesNotMatch(bootstrapSrc, /reviews_count:\s*(142|98|73|64|51|110)/);
    assert.doesNotMatch(bootstrapSrc, /const seedReviews\s*=/);
    assert.match(bootstrapSrc, /DELETE FROM product_reviews WHERE user_id IN \('usr-101', 'usr-102'\)/);
    assert.match(bootstrapSrc, /LEFT JOIN product_reviews pr ON pr\.product_id = p2\.id/);

    // Live SQL aggregation in listProducts and public storefront
    assert.match(catalogRepoSrc, /COALESCE\(rev\.avg_rating, 0\)::float AS rating/);
    assert.match(catalogRepoSrc, /COALESCE\(rev\.reviews_count, 0\)::int AS reviews_count/);
    assert.match(shopRepoSrc, /COALESCE\(rev\.avg_rating, 0\)::float AS rating/);

    // Frontend never fakes 5.0 when reviews_count === 0
    assert.doesNotMatch(storeHomeSrc, /\(product\.rating \|\| 5\)\.toFixed\(1\)/);
    assert.match(storeHomeSrc, /Chưa có đánh giá/);
  });
});
