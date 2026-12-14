import test from 'node:test';
import assert from 'node:assert/strict';

import {
  detectCatalogQuery,
  retrieveCatalogForQuery,
} from '../../services/measurement-assistant-service/src/modules/ai/bots/catalogRetriever.ts';

function makeProduct(idx, overrides = {}) {
  return {
    id: `prod-${idx}`,
    slug: `prod-${idx}`,
    brand_name: idx % 2 === 0 ? 'Sartoria Milan' : 'Nordic Thread',
    shop_tier: idx % 2 === 0 ? 'MALL' : 'REGULAR',
    name: `Áo Sơ Mi Mẫu #${idx}`,
    category: 'shirt',
    gender_target: 'male',
    fabric_material: 'Cotton',
    price: 700000,
    sale_price: null,
    rating: 0,
    reviews_count: 0,
    sold_count: 0,
    created_at: new Date(Date.UTC(2026, 11, 1, 0, idx)).toISOString(),
    variants: [{ size_label: 'S', color_name: 'Trắng', stock: 10 }],
    ...overrides,
  };
}

test('detects newest, top_rated, bestseller, on_sale, cheapest and budget filters accurately', () => {
  assert.equal(detectCatalogQuery('sản phẩm mới nhất').intent, 'newest');
  assert.equal(detectCatalogQuery('sp nao danh gia cao nhat').intent, 'top_rated');
  assert.equal(detectCatalogQuery('top 3 sản phẩm bán chạy nhất').intent, 'bestseller');
  assert.equal(detectCatalogQuery('top 3 sản phẩm bán chạy nhất').requestedDisplayCount, 3);
  assert.equal(detectCatalogQuery('sản phẩm nào đang giảm giá').intent, 'on_sale');
  assert.equal(detectCatalogQuery('áo rẻ nhất').intent, 'cheapest');

  const budget = detectCatalogQuery('quần tây dưới 600k');
  assert.equal(budget.categoryHint, 'pants');
  assert.equal(budget.maxPriceVnd, 600000);
});

test('flags NO_REVIEWS_YET and NO_SALES_YET honestly when catalog has 0 reviews / 0 sales', () => {
  const unreviewedCatalog = [
    makeProduct(1, { name: 'Áo Cũ', created_at: '2026-12-10T00:00:00Z' }),
    makeProduct(2, { name: 'Áo Mới Nhất', created_at: '2026-12-14T10:00:00Z' }),
    makeProduct(3, { name: 'Quần Tây Sale', category: 'pants', price: 750000, sale_price: 600000, created_at: '2026-12-12T00:00:00Z' }),
  ];

  const topRated = retrieveCatalogForQuery(unreviewedCatalog, 'sản phẩm đánh giá cao nhất');
  assert.equal(topRated.honestyNotice, 'NO_REVIEWS_YET');
  assert.equal(topRated.telemetry.reviewedProductsCount, 0);
  assert.equal(topRated.items[0].name, 'Áo Mới Nhất');

  const bestSeller = retrieveCatalogForQuery(unreviewedCatalog, 'sản phẩm bán chạy nhất');
  assert.equal(bestSeller.honestyNotice, 'NO_SALES_YET');
  assert.equal(bestSeller.telemetry.soldProductsCount, 0);

  const newest = retrieveCatalogForQuery(unreviewedCatalog, 'sản phẩm mới nhất');
  assert.equal(newest.honestyNotice, 'NONE');
  assert.equal(newest.items[0].name, 'Áo Mới Nhất');

  const onSale = retrieveCatalogForQuery(unreviewedCatalog, 'đang giảm giá');
  assert.equal(onSale.honestyNotice, 'NONE');
  assert.equal(onSale.items.length, 1);
  assert.equal(onSale.items[0].name, 'Quần Tây Sale');
  assert.equal(onSale.items[0].discountPct, 20);
});

test('scales to 100+ products: retrieves ONLY Top 5 bestsellers & budget matches without dumping all products to LLM', () => {
  const largeCatalog = Array.from({ length: 100 }, (_, i) => makeProduct(i + 1));
  // Place true bestsellers & affordable trousers deep at the end (#85, #92, #98)
  largeCatalog[84] = makeProduct(85, { name: 'Blazer Bán Chạy #1', sold_count: 140, rating: 4.9, reviews_count: 30 });
  largeCatalog[91] = makeProduct(92, {
    name: 'Quần Tây Giá Tốt',
    category: 'pants',
    price: 550000,
    sold_count: 95,
    rating: 4.8,
    reviews_count: 20,
  });
  largeCatalog[97] = makeProduct(98, { name: 'Áo Polo Hot #3', category: 'polo', sold_count: 60, rating: 4.7, reviews_count: 15 });

  const best = retrieveCatalogForQuery(largeCatalog, 'sản phẩm bán chạy nhất');
  assert.equal(best.honestyNotice, 'NONE');
  assert.equal(best.telemetry.totalProducts, 100);
  assert.ok(best.items.length <= 5, 'Must cap to Top 5 to save LLM tokens');
  assert.deepEqual(
    best.items.slice(0, 3).map((x) => x.name),
    ['Blazer Bán Chạy #1', 'Quần Tây Giá Tốt', 'Áo Polo Hot #3']
  );

  const rated = retrieveCatalogForQuery(largeCatalog, 'đánh giá cao nhất');
  assert.equal(rated.honestyNotice, 'NONE');
  assert.equal(rated.items[0].name, 'Blazer Bán Chạy #1');
  assert.equal(rated.items[0].rating, 4.9);

  const cheapPants = retrieveCatalogForQuery(largeCatalog, 'quần tây dưới 600k');
  assert.equal(cheapPants.honestyNotice, 'NONE');
  assert.equal(cheapPants.items.length, 1);
  assert.equal(cheapPants.items[0].name, 'Quần Tây Giá Tốt');
});
