import test from 'node:test';
import assert from 'node:assert/strict';

import {
  summarizeAdminCatalogAndQuality,
  summarizeShopCatalogAndReviews,
} from '../../services/measurement-assistant-service/src/modules/ai/bots/analyticsSummary.ts';

test('Shop analytics computes best-selling products, categories, praised/negative reviews & live stock accurately', () => {
  const products = [
    {
      id: 'p1',
      slug: 'ao-oxford',
      name: 'Áo Sơ Mi Oxford',
      category: 'shirt',
      price: 500000,
      variants: [
        { size_label: 'S', color_name: 'Trắng', stock: 4 },
        { size_label: 'M', color_name: 'Trắng', stock: 2 },
        { size_label: 'L', color_name: 'Trắng', stock: 0 },
      ],
    },
    {
      id: 'p2',
      slug: 'quan-tay-y',
      name: 'Quần Tây Ý',
      category: 'pants',
      price: 700000,
      variants: [{ size_label: 'M', color_name: 'Đen', stock: 10 }],
    },
    {
      id: 'p3',
      slug: 'ao-polo-lua',
      name: 'Áo Polo Lụa',
      category: 'polo',
      price: 520000,
      variants: [{ size_label: 'L', color_name: 'Xanh', stock: 8 }],
    },
  ];

  const orders = [
    {
      id: 'FV3D-1',
      status: 'completed',
      payment_status: 'paid',
      items: [
        { product: { id: 'p1', name: 'Áo Sơ Mi Oxford' }, quantity: 5, unit_price: 500000 },
        { product: { id: 'p2', name: 'Quần Tây Ý' }, quantity: 2, unit_price: 700000 },
      ],
    },
    {
      id: 'FV3D-2',
      status: 'cancelled',
      payment_status: 'refunded',
      items: [{ product: { id: 'p3', name: 'Áo Polo Lụa' }, quantity: 10, unit_price: 520000 }],
    },
  ];

  const reviews = [
    { product_id: 'p1', product_name: 'Áo Sơ Mi Oxford', rating: 5, comment: 'Vải mát, phom chuẩn 3D cực đẹp!' },
    { product_id: 'p2', product_name: 'Quần Tây Ý', rating: 2, comment: 'Đường chỉ hơi lỗi nhẹ ở ống quần.' },
    { product_id: 'p2', product_name: 'Quần Tây Ý', rating: 1, comment: 'Giao nhầm màu đen sang xám.' },
  ];

  const summary = summarizeShopCatalogAndReviews(products, orders, reviews, 'Sartoria Milan');
  assert.equal(summary.hasAnySales, true);
  assert.equal(summary.hasAnyReviews, true);
  assert.equal(summary.hasNegativeReviews, true);

  // Cancelled order p3 MUST NOT count toward best-sellers
  assert.equal(summary.bestSellingProducts[0].name, 'Áo Sơ Mi Oxford');
  assert.equal(summary.bestSellingProducts[0].soldCount, 5);
  assert.equal(summary.bestSellingCategories[0].categoryVi, 'Áo sơ mi');
  assert.equal(summary.bestSellingCategories[0].soldCount, 5);

  // Praise vs negative reviews cleanly separated
  assert.equal(summary.topRatedProducts[0].name, 'Áo Sơ Mi Oxford');
  assert.equal(summary.lowRatedProducts[0].name, 'Quần Tây Ý');
  assert.equal(summary.lowRatedProducts[0].rating, 1.5);
  assert.equal(summary.positiveReviews.length, 1);
  assert.equal(summary.negativeReviews.length, 2);

  // Live stock alerts: L=0 (OOS), M=2 (low stock), S=4 (healthy)
  assert.equal(summary.outOfStockItems.length, 1);
  assert.equal(summary.outOfStockItems[0].size, 'L');
  assert.equal(summary.lowStockItems.length, 1);
  assert.equal(summary.lowStockItems[0].size, 'M');
  assert.equal(summary.stockByProduct[0].sizeStockSummary, 'S:4, M:2, L:0');
});

test('Shop analytics reports zero sales & zero reviews honestly on fresh empty-history shop', () => {
  const summary = summarizeShopCatalogAndReviews(
    [{ id: 'p1', name: 'Áo Mới', category: 'shirt', price: 500000, variants: [{ size_label: 'S', stock: 5 }] }],
    [],
    [],
    'Nordic Thread'
  );
  assert.equal(summary.hasAnySales, false);
  assert.equal(summary.hasAnyReviews, false);
  assert.equal(summary.hasNegativeReviews, false);
  assert.equal(summary.bestSellingProducts.length, 0);
});

test('Admin analytics scales to 100 products and surfaces negative reviews, return complaints & stock alerts', () => {
  const products = Array.from({ length: 100 }, (_, i) => ({
    id: `prod-${i}`,
    slug: `prod-${i}`,
    name: `Sản phẩm #${i}`,
    brand_name: 'Sartoria Milan',
    category: 'shirt',
    price: 600000,
    sold_count: i === 77 ? 50 : 0,
    rating: i === 77 ? 4.9 : i === 88 ? 1.5 : 0,
    reviews_count: i === 77 ? 12 : i === 88 ? 4 : 0,
    variants: [{ size_label: 'M', stock: i === 99 ? 0 : 10 }],
  }));

  const orders = [
    {
      id: 'FV3D-RET1',
      store_name: 'Nordic Thread',
      return_status: 'REQUESTED',
      return_reason: 'Nghi ngờ chất vải không đúng mô tả',
      total_amount: 650000,
    },
  ];

  const negReviews = [
    {
      product_id: 'prod-88',
      product_slug: 'prod-88',
      product_name: 'Sản phẩm #88',
      brand_name: 'Sartoria Milan',
      rating: 1,
      comment: 'Vải kém chất lượng, rách chỉ',
    },
  ];

  const posReviews = [
    {
      product_id: 'prod-77',
      product_slug: 'prod-77',
      product_name: 'Sản phẩm #77',
      brand_name: 'Sartoria Milan',
      rating: 5,
      comment: 'Hàng xịn, mặc vừa in!',
    },
  ];

  const adminSummary = summarizeAdminCatalogAndQuality(products, orders, negReviews, posReviews);
  assert.equal(adminSummary.bestSellingProducts.length, 1);
  assert.equal(adminSummary.bestSellingProducts[0].name, 'Sản phẩm #77');
  assert.equal(adminSummary.topRatedProducts[0].name, 'Sản phẩm #77');
  assert.equal(adminSummary.poorlyRatedProducts[0].name, 'Sản phẩm #88');
  assert.equal(adminSummary.negativeReviews.length, 1);
  assert.equal(adminSummary.returnComplaints.length, 1);
  assert.equal(adminSummary.returnComplaints[0].orderId, 'FV3D-RET1');
  assert.equal(adminSummary.outOfStockProducts[0].name, 'Sản phẩm #99');
});
