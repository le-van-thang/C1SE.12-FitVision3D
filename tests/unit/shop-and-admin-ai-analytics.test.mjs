import test from 'node:test';
import assert from 'node:assert/strict';

import {
  findRequestedMonthBucket,
  formatRevenueTimelineForPrompt,
  summarizeAdminCatalogAndQuality,
  summarizeRevenueTimeline,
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

test('summarizeRevenueTimeline groups orders accurately in Vietnam UTC+7 timezone and excludes cancelled/unpaid', () => {
  // Reference "now": 2026-12-14 23:00 VN time = 2026-12-14T16:00:00Z
  const now = new Date('2026-12-14T16:00:00.000Z');
  const orders = [
    // Today (Dec 14 VN) — paid
    {
      id: 'ORD-1',
      status: 'confirmed',
      payment_status: 'paid',
      total_amount: 5000000,
      shop_payout_vnd: 4750000,
      created_at: '2026-12-14T10:00:00.000Z', // 17:00 VN Dec 14
    },
    // Late night UTC Nov 30 18:00Z = Dec 1 01:00 VN -> MUST count in December!
    {
      id: 'ORD-2',
      status: 'completed',
      payment_status: 'paid',
      total_amount: 7000000,
      created_at: '2026-11-30T18:00:00.000Z',
    },
    // Previous month (Nov 15 VN)
    {
      id: 'ORD-3',
      status: 'completed',
      payment_status: 'paid',
      total_amount: 8000000,
      created_at: '2026-11-15T05:00:00.000Z',
    },
    // Cancelled order in Dec — MUST be excluded
    {
      id: 'ORD-4',
      status: 'cancelled',
      payment_status: 'refunded',
      total_amount: 9999000,
      created_at: '2026-12-10T05:00:00.000Z',
    },
    // Unpaid pending order in Dec — MUST be excluded
    {
      id: 'ORD-5',
      status: 'pending',
      payment_status: 'unpaid',
      total_amount: 3000000,
      created_at: '2026-12-14T12:00:00.000Z',
    },
    // Completed order later refunded (payment_status = refunded) — MUST be excluded
    {
      id: 'ORD-6',
      status: 'completed',
      payment_status: 'refunded',
      total_amount: 4500000,
      created_at: '2026-12-12T10:00:00.000Z',
    },
    // Completed order later refunded (return_status = REFUNDED) — MUST be excluded
    {
      id: 'ORD-7',
      status: 'completed',
      payment_status: 'paid',
      return_status: 'REFUNDED',
      total_amount: 2500000,
      created_at: '2026-12-13T10:00:00.000Z',
    },
  ];

  const rt = summarizeRevenueTimeline(orders, now);
  assert.equal(rt.todayDateKey, '2026-12-14');
  assert.equal(rt.today.ordersCount, 1);
  assert.equal(rt.today.grossVnd, 5000000);
  assert.equal(rt.today.netVnd, 4750000);
  assert.equal(rt.today.netIsBeforePaypalFee, false);

  // Dec 2026 = ORD-1 (5M) + ORD-2 (7M) = 12M (ORD-6 & ORD-7 refunded MUST NOT be counted!)
  assert.equal(rt.currentMonth.monthKey, '2026-12');
  assert.equal(rt.currentMonth.labelEn, '12/2026');
  assert.equal(rt.currentMonth.ordersCount, 2);
  assert.equal(rt.currentMonth.grossVnd, 12000000);
  // ORD-2 lacks shop_payout_vnd & paypal_fee_usd -> flags transparent before-PayPal-fee estimate
  assert.equal(rt.currentMonth.netIsBeforePaypalFee, true);

  // Nov 2026 = ORD-3 (8M) -> MoM = +50%
  assert.equal(rt.previousMonth.monthKey, '2026-11');
  assert.equal(rt.previousMonth.labelEn, '11/2026');
  assert.equal(rt.previousMonth.grossVnd, 8000000);
  assert.equal(rt.monthOverMonthChangePct, 50);
  assert.equal(rt.monthlyBreakdown.length, 6);

  // Prompt formatting & query matching (VI + EN labels)
  const promptBlock = formatRevenueTimelineForPrompt(rt);
  assert.match(promptBlock, /2026-12: 2 orders/);
  assert.match(promptBlock, /\+50%/);

  const qDec = findRequestedMonthBucket('doanh thu tháng 12 của shop là bao nhiêu?', rt);
  assert.equal(qDec?.labelVi, 'Tháng 12/2026');
  assert.equal(qDec?.labelEn, '12/2026');
  assert.equal(qDec?.bucket.grossVnd, 12000000);

  const qPrev = findRequestedMonthBucket('so sánh doanh thu tháng trước', rt);
  assert.equal(qPrev?.labelVi, 'Tháng 11/2026');
  assert.equal(qPrev?.labelEn, '11/2026');
  assert.equal(qPrev?.bucket.grossVnd, 8000000);

  const qToday = findRequestedMonthBucket('hôm nay bán được bao nhiêu tiền?', rt);
  assert.equal(qToday?.labelEn, 'Today (2026-12-14)');
  assert.equal(qToday?.bucket.grossVnd, 5000000);

  const qEmpty = findRequestedMonthBucket('doanh thu tháng 8 là bao nhiêu?', rt);
  assert.equal(qEmpty?.labelVi, 'Tháng 8/2026');
  assert.equal(qEmpty?.labelEn, '08/2026');
  assert.equal(qEmpty?.bucket.grossVnd, 0);
  assert.equal(qEmpty?.bucket.ordersCount, 0);

  // Order with explicit paypal_fee_usd + exchange_rate_vnd deducts BOTH platform fee & PayPal fee
  const paypalOrderRt = summarizeRevenueTimeline(
    [
      {
        id: 'ORD-PP',
        status: 'completed',
        payment_status: 'paid',
        total_amount: 1000000,
        platform_fee_rate: 0.05,
        paypal_fee_usd: 2.0,
        exchange_rate_vnd: 25400,
        created_at: '2026-12-14T10:00:00.000Z',
      },
    ],
    now
  );
  // 1,000,000 - 50,000 (5% platform) - 50,800 ($2 * 25,400 PayPal) = 899,200
  assert.equal(paypalOrderRt.currentMonth.netVnd, 899200);
  assert.equal(paypalOrderRt.currentMonth.netIsBeforePaypalFee, false);
});
