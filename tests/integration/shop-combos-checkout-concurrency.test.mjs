import { describe, it, before, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';

// Point strictly to isolated test database BEFORE importing commerce-service modules
process.env.NODE_ENV = 'test';
process.env.DB_HOST = process.env.TEST_DB_HOST || '127.0.0.1';
process.env.DB_PORT = process.env.TEST_DB_PORT || '5432';
process.env.DB_USER = process.env.TEST_DB_USER || 'postgres';
process.env.DB_PASSWORD = process.env.TEST_DB_PASSWORD || 'postgres';
process.env.DB_NAME = process.env.TEST_DB_NAME || 'fitvision3d_test';
process.env.ENABLE_DEMO_SEED = 'false';

const SHOP_A_ID = '11111111-1111-4111-8111-111111111111';
const SHOP_B_ID = '22222222-2222-4222-8222-222222222222';
const OWNER_A_ID = 'aaaa1111-1111-4111-8111-111111111111';
const OWNER_B_ID = 'bbbb2222-2222-4222-8222-222222222222';
const BUYER_1_ID = 'cccc1111-1111-4111-8111-111111111111';
const BUYER_2_ID = 'cccc2222-2222-4222-8222-222222222222';

const RECIPIENT = {
  full_name: 'Nguyen Van Test',
  phone: '0901234567',
  address: '123 Le Loi',
  city: 'TP. Ho Chi Minh',
};

let pool;
let query;
let orderRepository;
let comboRepository;
let paypalRepository;
let expireStaleUnpaidPayPalOrders;
let paypalService;
let originalCreatePayPalOrder;
let originalCapturePayPalOrder;
let originalRefundCapture;
let originalGetRefundDetails;
let capturedPayPalCalls = [];
let capturedRefundCalls = [];
let capturedGetRefundCalls = [];
let captureAttemptCount = 0;

describe('Shop Combos Checkout Concurrency, Rollback & 409 Integration (fitvision3d_test)', () => {
  before(async () => {
    const dbMod = await import('../../services/commerce-service/dist/config/database.js');
    const orderMod = await import('../../services/commerce-service/dist/modules/commerce/repositories/order.repository.js');
    const comboMod = await import('../../services/commerce-service/dist/modules/commerce/repositories/combo.repository.js');
    const paypalRepoMod = await import('../../services/commerce-service/dist/modules/commerce/repositories/paypal.repository.js');
    const sharedMod = await import('../../services/commerce-service/dist/modules/commerce/repositories/commerce.shared.js');
    const paypalMod = await import('../../services/commerce-service/dist/modules/commerce/paypal.service.js');

    pool = dbMod.pool;
    query = dbMod.query;
    orderRepository = orderMod.orderRepository;
    comboRepository = comboMod.comboRepository;
    paypalRepository = paypalRepoMod.paypalRepository;
    expireStaleUnpaidPayPalOrders = sharedMod.expireStaleUnpaidPayPalOrders;
    paypalService = paypalMod.paypalService;

    // Verify we are strictly connected to fitvision3d_test (never dev/prod DB)
    const dbCheck = await query('SELECT current_database() AS db');
    assert.equal(dbCheck[0]?.db, 'fitvision3d_test', 'Refusing to run integration tests on non-test DB');

    originalCreatePayPalOrder = paypalService.createOrder.bind(paypalService);
    originalCapturePayPalOrder = paypalService.captureOrder.bind(paypalService);
    originalRefundCapture = paypalService.refundCapture.bind(paypalService);
    originalGetRefundDetails = paypalService.getRefundDetails.bind(paypalService);
    paypalService.createOrder = async (args) => {
      capturedPayPalCalls.push(args);
      return {
        id: `PP-TEST-${Date.now()}-${Math.floor(Math.random() * 10000)}`,
        status: 'CREATED',
        approveUrl: 'https://sandbox.paypal.test/approve',
      };
    };
    paypalService.captureOrder = async () => {
      captureAttemptCount += 1;
      return {
        status: 'COMPLETED',
        captureId: 'CAP-TEST-1',
        grossUsd: 66.15,
        paypalFeeUsd: 2.0,
        payerEmail: 'buyer@test.local',
      };
    };
    paypalService.refundCapture = async (args) => {
      capturedRefundCalls.push(args);
      return { refundId: 'REF-TEST-1', status: 'COMPLETED' };
    };
    paypalService.getRefundDetails = async (refundId) => {
      capturedGetRefundCalls.push(refundId);
      return { refundId, status: 'COMPLETED', amountUsd: 46.46 };
    };
  });

  beforeEach(async () => {
    capturedPayPalCalls = [];
    capturedRefundCalls = [];
    capturedGetRefundCalls = [];
    captureAttemptCount = 0;
    await query('DELETE FROM orders');
    await query('DELETE FROM shop_combo_items');
    await query('DELETE FROM shop_combos');
    await query('DELETE FROM products');
    await query('DELETE FROM vouchers');
    await query('DELETE FROM shops');
    await query('DELETE FROM user_memberships');
    await query('DELETE FROM membership_point_logs');

    // Seed platform settings
    await query(
      `INSERT INTO platform_settings (id, standard_shipping_fee_vnd, freeship_threshold_vnd, paypal_vnd_rate, paypal_platform_fee_rate)
       VALUES ('default', 30000, 1000000, 25400, 0.0500)
       ON CONFLICT (id) DO UPDATE SET
         standard_shipping_fee_vnd = 30000,
         freeship_threshold_vnd = 1000000,
         paypal_vnd_rate = 25400,
         paypal_platform_fee_rate = 0.0500`
    );

    // Seed 2 shop owner users in auth.users to satisfy fk_shops_owner in test DB
    await query(
      `INSERT INTO auth.users (id, email, password_hash, full_name, role, status)
       VALUES
         ($1, 'owner-a@test.local', '$2b$12$testHashPlaceholderAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA', 'Owner A', 'SHOP_OWNER', 'ACTIVE'),
         ($2, 'owner-b@test.local', '$2b$12$testHashPlaceholderAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA', 'Owner B', 'SHOP_OWNER', 'ACTIVE')
       ON CONFLICT (id) DO NOTHING`,
      [OWNER_A_ID, OWNER_B_ID]
    );

    // Seed 2 APPROVED shops
    await query(
      `INSERT INTO shops (id, owner_id, shop_name, brand_slug, phone_number, shop_address, paypal_payout_email, status, is_verified, operational_mode)
       VALUES
         ($1, $2, 'Shop Milan Test', 'shop-milan-test', '0901111111', 'Addr A', 'shopa@example.com', 'APPROVED', TRUE, 'ACTIVE'),
         ($3, $4, 'Shop Nordic Test', 'shop-nordic-test', '0902222222', 'Addr B', 'shopb@example.com', 'APPROVED', TRUE, 'ACTIVE')`,
      [SHOP_A_ID, OWNER_A_ID, SHOP_B_ID, OWNER_B_ID]
    );

    // Seed products
    await query(
      `INSERT INTO products (id, brand_name, name, slug, category, price, sale_price, fabric_material, image_url, description, shop_id, is_hidden, variants)
       VALUES
         ('p-a1', 'Shop Milan Test', 'Ao So Mi Test', 'ao-so-mi-test', 'shirt', 680000, 590000, 'Cotton', 'https://img/a1.jpg', 'Desc', $1, FALSE,
           '[{"id":"v-a1-m","size_label":"M","color_name":"White","sku":"A1-M","stock":1}]'::jsonb),
         ('p-a2', 'Shop Milan Test', 'Quan Tay Test', 'quan-tay-test', 'pants', 850000, 765000, 'Wool', 'https://img/a2.jpg', 'Desc', $1, FALSE,
           '[{"id":"v-a2-m","size_label":"M","color_name":"Grey","sku":"A2-M","stock":5}]'::jsonb),
         ('p-b1', 'Shop Nordic Test', 'Ao Polo Test', 'ao-polo-test', 'polo', 520000, NULL, 'Silk', 'https://img/b1.jpg', 'Desc', $2, FALSE,
           '[{"id":"v-b1-m","size_label":"M","color_name":"Navy","sku":"B1-M","stock":5}]'::jsonb),
         ('p-b2', 'Shop Nordic Test', 'Quan Chino Test', 'quan-chino-test', 'pants', 590000, NULL, 'Twill', 'https://img/b2.jpg', 'Desc', $2, FALSE,
           '[{"id":"v-b2-m","size_label":"M","color_name":"Olive","sku":"B2-M","stock":0}]'::jsonb)`,
      [SHOP_A_ID, SHOP_B_ID]
    );

    // Seed combo on Shop A: p-a1 + p-a2, -175,000 VND
    await query(
      `INSERT INTO shop_combos (id, shop_id, title_vi, title_en, discount_amount_vnd, is_active)
       VALUES ('combo-a', $1, 'Combo A', 'Combo A', 175000, TRUE)`,
      [SHOP_A_ID]
    );
    await query(
      `INSERT INTO shop_combo_items (combo_id, product_id, required_quantity, sort_order)
       VALUES ('combo-a', 'p-a1', 1, 1), ('combo-a', 'p-a2', 1, 2)`
    );

    // Seed voucher with usage_limit = 1
    await query(
      `INSERT INTO vouchers (code, discount_type, discount_value, title_vi, title_en, is_active, show_on_storefront, min_order_amount, usage_limit, used_count, approval_status)
       VALUES ('LASTONE50', 'fixed', 50000, 'Giam 50k', '50k off', TRUE, TRUE, 0, 1, 0, 'APPROVED')`
    );
  });

  after(async () => {
    if (paypalService && originalCreatePayPalOrder) {
      paypalService.createOrder = originalCreatePayPalOrder;
    }
    if (paypalService && originalCapturePayPalOrder) {
      paypalService.captureOrder = originalCapturePayPalOrder;
    }
    if (paypalService && originalRefundCapture) {
      paypalService.refundCapture = originalRefundCapture;
    }
    if (paypalService && originalGetRefundDetails) {
      paypalService.getRefundDetails = originalGetRefundDetails;
    }
    if (pool) {
      await pool.end();
    }
  });

  it('TC-INT-COMBO-01: two concurrent buyers racing for the last 1 stock item -> exactly 1 succeeds, stock stays 0', async () => {
    const reqPayload = (buyerId, name) => ({
      customerId: buyerId,
      customerName: name,
      recipient: RECIPIENT,
      items: [
        { product_id: 'p-a1', variant_id: 'v-a1-m', size_label: 'M', quantity: 1 },
        { product_id: 'p-a2', variant_id: 'v-a2-m', size_label: 'M', quantity: 1 },
      ],
    });

    const results = await Promise.allSettled([
      orderRepository.createPayPalCheckoutGroup(reqPayload(BUYER_1_ID, 'Buyer 1')),
      orderRepository.createPayPalCheckoutGroup(reqPayload(BUYER_2_ID, 'Buyer 2')),
    ]);

    const fulfilled = results.filter((r) => r.status === 'fulfilled');
    const rejected = results.filter((r) => r.status === 'rejected');

    assert.equal(fulfilled.length, 1, 'Exactly one buyer must win the last stock item');
    assert.equal(rejected.length, 1, 'Second buyer must fail cleanly with stock error');
    assert.match(String(rejected[0].reason?.message || ''), /chỉ còn 0 chiếc trong kho/);

    const prodRows = await query(`SELECT variants FROM products WHERE id = 'p-a1'`);
    assert.equal(Number(prodRows[0].variants[0].stock), 0, 'Final stock must be 0, never negative');

    const orderRows = await query(`SELECT applied_combo_id, combo_discount_amount, discount_amount, total_amount FROM orders`);
    assert.equal(orderRows.length, 1);
    assert.equal(orderRows[0].applied_combo_id, 'combo-a');
    assert.equal(Number(orderRows[0].combo_discount_amount), 175_000);
    assert.equal(Number(orderRows[0].discount_amount), 175_000);
    assert.equal(Number(orderRows[0].total_amount), 1_180_000);
  });

  it('TC-INT-COMBO-02: two concurrent buyers racing for the last 1 voucher use -> exactly 1 succeeds, used_count = 1', async () => {
    const reqPayload = (buyerId, name) => ({
      customerId: buyerId,
      customerName: name,
      recipient: RECIPIENT,
      couponCode: 'LASTONE50',
      items: [{ product_id: 'p-b1', variant_id: 'v-b1-m', size_label: 'M', quantity: 1 }],
    });

    const results = await Promise.allSettled([
      orderRepository.createPayPalCheckoutGroup(reqPayload(BUYER_1_ID, 'Buyer 1')),
      orderRepository.createPayPalCheckoutGroup(reqPayload(BUYER_2_ID, 'Buyer 2')),
    ]);

    const fulfilled = results.filter((r) => r.status === 'fulfilled');
    const rejected = results.filter((r) => r.status === 'rejected');

    assert.equal(fulfilled.length, 1, 'Exactly one buyer must consume the last voucher use');
    assert.equal(rejected.length, 1, 'Second buyer must be rejected when voucher hits usage_limit');
    assert.match(String(rejected[0].reason?.message || ''), /đã hết lượt sử dụng/);

    const vRows = await query(`SELECT used_count FROM vouchers WHERE code = 'LASTONE50'`);
    assert.equal(Number(vRows[0].used_count), 1);
  });

  it('TC-INT-COMBO-03: rollback ALL sub-orders, stock, and voucher used_count when sub-order #2 fails stock check', async () => {
    // Shop A (p-a1 + p-a2, in stock, combo -175k) + Shop B (p-b1 in stock + p-b2 stock=0) + LASTONE50
    await assert.rejects(
      () =>
        orderRepository.createPayPalCheckoutGroup({
          customerId: BUYER_1_ID,
          customerName: 'Buyer 1',
          recipient: RECIPIENT,
          couponCode: 'LASTONE50',
          items: [
            { product_id: 'p-a1', variant_id: 'v-a1-m', size_label: 'M', quantity: 1 },
            { product_id: 'p-a2', variant_id: 'v-a2-m', size_label: 'M', quantity: 1 },
            { product_id: 'p-b1', variant_id: 'v-b1-m', size_label: 'M', quantity: 1 },
            { product_id: 'p-b2', variant_id: 'v-b2-m', size_label: 'M', quantity: 1 },
          ],
        }),
      /chỉ còn 0 chiếc trong kho/
    );

    // Verify full atomic rollback: 0 orders, Shop A & Shop B stock untouched, voucher used_count = 0
    const orders = await query('SELECT id FROM orders');
    assert.equal(orders.length, 0);

    const pA1 = await query(`SELECT variants FROM products WHERE id = 'p-a1'`);
    const pA2 = await query(`SELECT variants FROM products WHERE id = 'p-a2'`);
    const pB1 = await query(`SELECT variants FROM products WHERE id = 'p-b1'`);
    assert.equal(Number(pA1[0].variants[0].stock), 1);
    assert.equal(Number(pA2[0].variants[0].stock), 5);
    assert.equal(Number(pB1[0].variants[0].stock), 5);

    const vRows = await query(`SELECT used_count FROM vouchers WHERE code = 'LASTONE50'`);
    assert.equal(Number(vRows[0].used_count), 0);
  });

  it('TC-INT-COMBO-04: disabled or changed combo returns 409 with fresh pricing and rolls back stock', async () => {
    // Customer saw combo active (-175k -> total 1,180,000), then shop disables combo before submit
    await query(`UPDATE shop_combos SET is_active = FALSE WHERE id = 'combo-a'`);

    let caughtErr = null;
    try {
      await orderRepository.createPayPalCheckoutGroup({
        customerId: BUYER_1_ID,
        customerName: 'Buyer 1',
        recipient: RECIPIENT,
        items: [
          { product_id: 'p-a1', variant_id: 'v-a1-m', size_label: 'M', quantity: 1 },
          { product_id: 'p-a2', variant_id: 'v-a2-m', size_label: 'M', quantity: 1 },
        ],
        expectedPricing: {
          totalAmountVnd: 1_180_000,
          comboDiscountVnd: 175_000,
          appliedComboIds: ['combo-a'],
        },
      });
    } catch (err) {
      caughtErr = err;
    }

    assert.ok(caughtErr, 'Must reject with 409 when combo was disabled');
    assert.equal(caughtErr.statusCode, 409);
    assert.equal(caughtErr.reason, 'COMBO_OR_PRICE_CHANGED');
    assert.equal(caughtErr.pricing?.totalAmountVnd, 1_355_000);
    assert.equal(caughtErr.pricing?.comboDiscountVnd, 0);

    // Verify full rollback
    const orders = await query('SELECT id FROM orders');
    assert.equal(orders.length, 0);
    const pA1 = await query(`SELECT variants FROM products WHERE id = 'p-a1'`);
    assert.equal(Number(pA1[0].variants[0].stock), 1);
  });

  it('TC-INT-COMBO-05: multi-shop PayPal totalUsd === sum(subOrders.paid_amount_usd) & partial combo return rejected', async () => {
    // Shop A (combo -175k -> 1,180,000 VND = $46.46) + Shop B (p-b1 520k - 50k voucher + 30k ship = 500,000 VND = $19.69)
    // Sum of sub-order USD = 46.46 + 19.69 = 66.15 (note: direct 1,680,000 / 25,400 = 66.14 -> proves exact sub-order sum parity!)
    const checkoutRes = await orderRepository.createPayPalCheckoutGroup({
      customerId: BUYER_1_ID,
      customerName: 'Buyer 1',
      recipient: RECIPIENT,
      couponCode: 'LASTONE50',
      items: [
        { product_id: 'p-a1', variant_id: 'v-a1-m', size_label: 'M', quantity: 1 },
        { product_id: 'p-a2', variant_id: 'v-a2-m', size_label: 'M', quantity: 1 },
        { product_id: 'p-b1', variant_id: 'v-b1-m', size_label: 'M', quantity: 1 },
      ],
    });

    assert.equal(checkoutRes.orders.length, 2);
    const sumPaidUsd =
      Math.round(checkoutRes.orders.reduce((s, o) => s + Number(o.paid_amount_usd || 0), 0) * 100) / 100;
    assert.equal(checkoutRes.totalUsd, sumPaidUsd);
    assert.equal(capturedPayPalCalls.length, 1);
    assert.equal(capturedPayPalCalls[0].totalUsd, sumPaidUsd);

    const shopAOrder = checkoutRes.orders.find((o) => o.shop_id === SHOP_A_ID);
    const shopBOrder = checkoutRes.orders.find((o) => o.shop_id === SHOP_B_ID);
    assert.equal(shopAOrder.applied_combo_id, 'combo-a');
    assert.equal(Number(shopAOrder.combo_discount_amount), 175_000);
    assert.equal(shopAOrder.discount_source, 'COMBO');
    assert.equal(Number(shopAOrder.total_amount), 1_180_000);
    assert.equal(Number(shopAOrder.paid_amount_usd), 46.46);
    assert.equal(shopBOrder.discount_source, 'VOUCHER');
    assert.equal(Number(shopBOrder.combo_discount_amount), 0);
    assert.equal(Number(shopBOrder.discount_amount), 50_000);
    assert.equal(Number(shopBOrder.total_amount), 500_000);
    assert.equal(Number(shopBOrder.paid_amount_usd), 19.69);
    assert.equal(checkoutRes.totalUsd, 66.15);

    // Move Shop A combo order to 'shipping' + paid, then verify partial return of only 1 item is blocked
    await query(
      `UPDATE orders SET status = 'shipping', payment_status = 'paid', tracking_code = 'TRK123' WHERE id = $1`,
      [shopAOrder.id]
    );
    await assert.rejects(
      () => orderRepository.buyerRequestOrderReturn(shopAOrder.id, BUYER_1_ID, 'Chi muon tra ao', ['p-a1']),
      /bắt buộc phải hoàn trả trọn bộ sản phẩm trong combo/
    );
    // Full combo return succeeds
    const returned = await orderRepository.buyerRequestOrderReturn(
      shopAOrder.id,
      BUYER_1_ID,
      'Hoan tra tron bo combo',
      ['p-a1', 'p-a2']
    );
    assert.equal(returned.return_status, 'REQUESTED');
  });

  it('TC-INT-COMBO-06: cancel, PayPal failure, and stale expiry each restore stock & voucher used_count EXACTLY ONCE', async () => {
    // 1) PayPal createOrder fails -> cancels created order & restores stock + voucher used_count
    const savedStub = paypalService.createOrder;
    paypalService.createOrder = async () => {
      throw new Error('Simulated PayPal API outage');
    };
    await assert.rejects(
      () =>
        orderRepository.createPayPalCheckoutGroup({
          customerId: BUYER_1_ID,
          customerName: 'Buyer 1',
          recipient: RECIPIENT,
          couponCode: 'LASTONE50',
          items: [{ product_id: 'p-b1', variant_id: 'v-b1-m', size_label: 'M', quantity: 2 }],
        }),
      /Simulated PayPal API outage/
    );
    paypalService.createOrder = savedStub;

    let pB1 = await query(`SELECT variants FROM products WHERE id = 'p-b1'`);
    let vRow = await query(`SELECT used_count FROM vouchers WHERE code = 'LASTONE50'`);
    assert.equal(Number(pB1[0].variants[0].stock), 5, 'Stock must be restored after PayPal createOrder failure');
    assert.equal(Number(vRow[0].used_count), 0, 'Voucher used_count must be restored after PayPal failure');

    // 2) Normal order + cancel TWICE -> stock & voucher restored only once
    const created1 = await orderRepository.createPayPalCheckoutGroup({
      customerId: BUYER_1_ID,
      customerName: 'Buyer 1',
      recipient: RECIPIENT,
      couponCode: 'LASTONE50',
      items: [{ product_id: 'p-b1', variant_id: 'v-b1-m', size_label: 'M', quantity: 2 }],
    });
    const ordId1 = created1.orders[0].id;
    await orderRepository.updateOrderStatus(ordId1, 'cancelled', { sub: BUYER_1_ID, role: 'USER' });
    await orderRepository.updateOrderStatus(ordId1, 'cancelled', { sub: BUYER_1_ID, role: 'USER' });

    pB1 = await query(`SELECT variants FROM products WHERE id = 'p-b1'`);
    vRow = await query(`SELECT used_count FROM vouchers WHERE code = 'LASTONE50'`);
    assert.equal(Number(pB1[0].variants[0].stock), 5, 'Double cancel must not double-restore stock');
    assert.equal(Number(vRow[0].used_count), 0, 'Double cancel must not underflow voucher used_count');

    // 3) Stale unpaid order (> 20 min) expired twice -> restores stock & voucher used_count exactly once
    const created2 = await orderRepository.createPayPalCheckoutGroup({
      customerId: BUYER_1_ID,
      customerName: 'Buyer 1',
      recipient: RECIPIENT,
      couponCode: 'LASTONE50',
      items: [{ product_id: 'p-b1', variant_id: 'v-b1-m', size_label: 'M', quantity: 1 }],
    });
    const ordId2 = created2.orders[0].id;
    await query(`UPDATE orders SET created_at = NOW() - INTERVAL '30 minutes' WHERE id = $1`, [ordId2]);
    await expireStaleUnpaidPayPalOrders(true);
    await expireStaleUnpaidPayPalOrders(true);

    pB1 = await query(`SELECT variants FROM products WHERE id = 'p-b1'`);
    vRow = await query(`SELECT used_count FROM vouchers WHERE code = 'LASTONE50'`);
    const ord2 = await query(`SELECT status FROM orders WHERE id = $1`, [ordId2]);
    assert.equal(ord2[0].status, 'cancelled');
    assert.equal(Number(pB1[0].variants[0].stock), 5, 'Expiry must restore stock exactly once');
    assert.equal(Number(vRow[0].used_count), 0, 'Expiry must restore voucher used_count exactly once');
  });

  it('TC-INT-COMBO-07: negative, zero, fractional quantity and >50 items are rejected with 400 in both preview and checkout', async () => {
    for (const badQty of [-1, 0, 1.5, 'abc']) {
      await assert.rejects(
        () =>
          comboRepository.previewCheckoutPricing({
            customerId: BUYER_1_ID,
            items: [{ product_id: 'p-b1', variant_id: 'v-b1-m', size_label: 'M', quantity: badQty }],
          }),
        (err) => err?.statusCode === 400
      );
      await assert.rejects(
        () =>
          orderRepository.createPayPalCheckoutGroup({
            customerId: BUYER_1_ID,
            customerName: 'Buyer 1',
            recipient: RECIPIENT,
            items: [{ product_id: 'p-b1', variant_id: 'v-b1-m', size_label: 'M', quantity: badQty }],
          }),
        (err) => err?.statusCode === 400
      );
    }

    const tooManyItems = Array.from({ length: 51 }, () => ({
      product_id: 'p-b1',
      variant_id: 'v-b1-m',
      size_label: 'M',
      quantity: 1,
    }));
    await assert.rejects(
      () => comboRepository.previewCheckoutPricing({ customerId: BUYER_1_ID, items: tooManyItems }),
      (err) => err?.statusCode === 400
    );
  });

  it('TC-INT-COMBO-08: preview and checkout produce identical numbers (including shipping & USD) and preview never mutates DB', async () => {
    const items = [
      { product_id: 'p-a1', variant_id: 'v-a1-m', size_label: 'M', quantity: 1 },
      { product_id: 'p-a2', variant_id: 'v-a2-m', size_label: 'M', quantity: 1 },
      { product_id: 'p-b1', variant_id: 'v-b1-m', size_label: 'M', quantity: 1 },
    ];

    const preview = await comboRepository.previewCheckoutPricing({
      customerId: BUYER_1_ID,
      items,
      couponCode: 'LASTONE50',
    });

    // Verify preview did NOT mutate stock or voucher used_count
    const pA1AfterPreview = await query(`SELECT variants FROM products WHERE id = 'p-a1'`);
    const vAfterPreview = await query(`SELECT used_count FROM vouchers WHERE code = 'LASTONE50'`);
    assert.equal(Number(pA1AfterPreview[0].variants[0].stock), 1);
    assert.equal(Number(vAfterPreview[0].used_count), 0);

    const checkout = await orderRepository.createPayPalCheckoutGroup({
      customerId: BUYER_1_ID,
      customerName: 'Buyer 1',
      recipient: RECIPIENT,
      couponCode: 'LASTONE50',
      items,
      expectedPricing: {
        totalAmountVnd: preview.totalAmountVnd,
        comboDiscountVnd: preview.comboDiscountVnd,
        appliedComboIds: preview.subOrders.map((s) => s.appliedComboId).filter(Boolean),
      },
    });

    assert.equal(checkout.totalVnd, preview.totalAmountVnd);
    assert.equal(checkout.totalUsd, preview.totalAmountUsd);
    assert.equal(checkout.orders.length, preview.subOrders.length);
    for (let i = 0; i < preview.subOrders.length; i++) {
      const pSub = preview.subOrders[i];
      const cOrd = checkout.orders.find((o) => o.shop_id === pSub.shopId);
      assert.ok(cOrd);
      assert.equal(Number(cOrd.subtotal), pSub.subtotalVnd);
      assert.equal(Number(cOrd.shipping_fee), pSub.shippingFeeVnd);
      assert.equal(Number(cOrd.discount_amount), pSub.discountAmount);
      assert.equal(Number(cOrd.combo_discount_amount), pSub.comboDiscountAmount);
      assert.equal(Number(cOrd.total_amount), pSub.totalAmountVnd);
      assert.equal(Number(cOrd.paid_amount_usd), pSub.totalAmountUsd);
    }
  });

  it('TC-INT-COMBO-09: listPublicCombos returns only active combos and leaks zero internal shop fields', async () => {
    // Add an inactive combo to verify it is excluded
    await query(
      `INSERT INTO shop_combos (id, shop_id, title_vi, title_en, discount_amount_vnd, is_active)
       VALUES ('combo-inactive', $1, 'Disabled', 'Disabled', 100000, FALSE)`,
      [SHOP_A_ID]
    );
    await query(
      `INSERT INTO shop_combo_items (combo_id, product_id, required_quantity, sort_order)
       VALUES ('combo-inactive', 'p-a1', 1, 1), ('combo-inactive', 'p-a2', 1, 2)`
    );

    const list = await comboRepository.listPublicCombos();
    assert.equal(list.length, 1);
    assert.equal(list[0].id, 'combo-a');
    assert.equal(list[0].originalTotalVnd, 1_355_000);
    assert.equal(list[0].effectiveDiscountVnd, 175_000);
    assert.equal(list[0].comboPriceVnd, 1_180_000);
    assert.equal(list[0].isAvailable, true);

    const serialized = JSON.stringify(list[0]);
    assert.doesNotMatch(serialized, /paypal_payout_email|owner_id|shopa@example\.com|0901111111/i);
  });

  it('TC-INT-COMBO-10: cancelled/expired sub-order blocks PayPal capture and auto-refunds late webhook without reviving order', async () => {
    const checkout = await orderRepository.createPayPalCheckoutGroup({
      customerId: BUYER_1_ID,
      customerName: 'Buyer 1',
      recipient: RECIPIENT,
      items: [
        { product_id: 'p-a1', variant_id: 'v-a1-m', size_label: 'M', quantity: 1 },
        { product_id: 'p-a2', variant_id: 'v-a2-m', size_label: 'M', quantity: 1 },
        { product_id: 'p-b1', variant_id: 'v-b1-m', size_label: 'M', quantity: 1 },
      ],
    });

    // Cancel ONLY sub-order #1 in the 2-shop group
    await orderRepository.updateOrderStatus(checkout.orders[0].id, 'cancelled', {
      sub: BUYER_1_ID,
      role: 'USER',
    });

    // 1) Client attempts capture -> blocked with 409 BEFORE calling PayPal captureOrder
    await assert.rejects(
      () => paypalRepository.capturePayPalOrderForActor(checkout.paypalOrderId, { sub: BUYER_1_ID, role: 'USER' }),
      (err) => err?.statusCode === 409
    );
    assert.equal(captureAttemptCount, 0, 'Must NOT call PayPal capture when any sub-order is cancelled');

    // 2) Late PAYMENT.CAPTURE.COMPLETED webhook arrives -> NEVER revives cancelled order & auto-refunds capture
    const whRes = await paypalRepository.handlePayPalWebhookEvent({
      event_type: 'PAYMENT.CAPTURE.COMPLETED',
      resource: {
        id: 'CAP-LATE-999',
        amount: { value: String(checkout.totalUsd) },
        supplementary_data: { related_ids: { order_id: checkout.paypalOrderId } },
      },
    });
    assert.equal(whRes.autoRefundedCancelledOrder, true);
    assert.equal(capturedRefundCalls.length, 1);
    assert.equal(capturedRefundCalls[0].captureId, 'CAP-LATE-999');
    assert.equal(capturedRefundCalls[0].amountUsd, checkout.totalUsd);

    const ordAfter = await query(`SELECT status, payment_status FROM orders WHERE id = $1`, [checkout.orders[0].id]);
    assert.equal(ordAfter[0].status, 'cancelled', 'Cancelled order must NEVER be revived');
    assert.equal(ordAfter[0].payment_status, 'refunded');
    assert.equal(capturedRefundCalls[0].idempotencyKey, 'fv3d-autorefund-CAP-LATE-999');
  });

  it('TC-INT-COMBO-11: auto-refund failure keeps retryable refund_failed (never refunded) and concurrent/replayed webhooks refund exactly once', async () => {
    const checkout = await orderRepository.createPayPalCheckoutGroup({
      customerId: BUYER_1_ID,
      customerName: 'Buyer 1',
      recipient: RECIPIENT,
      items: [{ product_id: 'p-b1', variant_id: 'v-b1-m', size_label: 'M', quantity: 1 }],
    });
    const orderId = checkout.orders[0].id;
    await orderRepository.updateOrderStatus(orderId, 'cancelled', { sub: BUYER_1_ID, role: 'USER' });

    const webhookEvent = {
      event_type: 'PAYMENT.CAPTURE.COMPLETED',
      resource: {
        id: 'CAP-RETRY-777',
        amount: { value: String(checkout.totalUsd) },
        supplementary_data: { related_ids: { order_id: checkout.paypalOrderId } },
      },
    };

    // 1) Simulate PayPal refundCapture failure -> webhook throws 503 for PayPal retry & DB stores retryable 'refund_failed'
    const okStub = paypalService.refundCapture;
    paypalService.refundCapture = async (args) => {
      capturedRefundCalls.push(args);
      throw new Error('PayPal 503 temporary failure');
    };
    await assert.rejects(
      () => paypalRepository.handlePayPalWebhookEvent(webhookEvent),
      (err) => err?.statusCode === 503
    );
    let ordRow = await query(`SELECT status, payment_status FROM orders WHERE id = $1`, [orderId]);
    assert.equal(ordRow[0].status, 'cancelled');
    assert.equal(ordRow[0].payment_status, 'refund_failed', 'Failed refund must NOT be marked refunded');
    assert.equal(capturedRefundCalls.length, 1);

    // 2) Retry succeeds; fire 2 concurrent webhook deliveries + 1 replay -> refundCapture runs ONLY ONCE more
    capturedRefundCalls = [];
    paypalService.refundCapture = async (args) => {
      await new Promise((r) => setTimeout(r, 40));
      return okStub(args);
    };

    await Promise.all([
      paypalRepository.handlePayPalWebhookEvent(webhookEvent),
      paypalRepository.handlePayPalWebhookEvent(webhookEvent),
    ]);
    // Replay after already refunded
    const replayRes = await paypalRepository.handlePayPalWebhookEvent(webhookEvent);
    assert.equal(replayRes.autoRefundStatus, 'ALREADY_REFUNDED');
    assert.equal(capturedRefundCalls.length, 1, 'Concurrent + replayed webhooks must execute refundCapture ONLY ONCE');
    assert.equal(capturedRefundCalls[0].idempotencyKey, 'fv3d-autorefund-CAP-RETRY-777');

    ordRow = await query(`SELECT status, payment_status FROM orders WHERE id = $1`, [orderId]);
    assert.equal(ordRow[0].status, 'cancelled');
    assert.equal(ordRow[0].payment_status, 'refunded');

    paypalService.refundCapture = okStub;
  });

  it('TC-INT-COMBO-12: PayPal PENDING refund keeps refund_pending (not refunded); CAPTURE_FULLY_REFUNDED treated as refunded', async () => {
    const { PayPalApiError } = await import('../../services/commerce-service/dist/modules/commerce/paypal.service.js');
    const checkout = await orderRepository.createPayPalCheckoutGroup({
      customerId: BUYER_1_ID,
      customerName: 'Buyer 1',
      recipient: RECIPIENT,
      items: [{ product_id: 'p-b1', variant_id: 'v-b1-m', size_label: 'M', quantity: 1 }],
    });
    const orderId = checkout.orders[0].id;
    await orderRepository.updateOrderStatus(orderId, 'cancelled', { sub: BUYER_1_ID, role: 'USER' });

    const okStub = paypalService.refundCapture;
    try {
      // 1) PayPal returns PENDING -> must NOT mark 'refunded'
      paypalService.refundCapture = async (args) => {
        capturedRefundCalls.push(args);
        return { refundId: 'REF-PEND-1', status: 'PENDING' };
      };
      const pendRes = await paypalRepository.autoRefundCancelledCapture({
        paypalOrderId: checkout.paypalOrderId,
        captureId: 'CAP-PEND-888',
        amountUsd: checkout.totalUsd,
        noteToPayer: 'Auto refund test',
      });
      assert.equal(pendRes.refunded, false);
      assert.equal(pendRes.pending, true);
      let ordRow = await query(`SELECT payment_status FROM orders WHERE id = $1`, [orderId]);
      assert.equal(ordRow[0].payment_status, 'refund_pending', 'PENDING refund must stay refund_pending');

      // 2) Simulate stale > 5min and PayPal returns CAPTURE_FULLY_REFUNDED -> treated as SUCCESS -> 'refunded'
      await query(`UPDATE orders SET updated_at = NOW() - INTERVAL '6 minutes' WHERE id = $1`, [orderId]);
      paypalService.refundCapture = async (args) => {
        capturedRefundCalls.push(args);
        throw new PayPalApiError(502, 422, 'Capture already refunded', 'CAPTURE_FULLY_REFUNDED');
      };
      const alreadyRes = await paypalRepository.adminRetryAutoRefund(orderId);
      assert.equal(alreadyRes.autoRefund.refunded, true);
      assert.equal(alreadyRes.autoRefund.alreadyRefundedAtPayPal, true);
      ordRow = await query(`SELECT payment_status FROM orders WHERE id = $1`, [orderId]);
      assert.equal(ordRow[0].payment_status, 'refunded');
    } finally {
      paypalService.refundCapture = okStub;
    }
  });

  it('TC-INT-COMBO-13: fresh refund_pending (<5m) blocks retry with 409; stale refund_pending (>5m) is reclaimed with same idempotencyKey', async () => {
    const checkout = await orderRepository.createPayPalCheckoutGroup({
      customerId: BUYER_1_ID,
      customerName: 'Buyer 1',
      recipient: RECIPIENT,
      items: [{ product_id: 'p-b1', variant_id: 'v-b1-m', size_label: 'M', quantity: 1 }],
    });
    const orderId = checkout.orders[0].id;
    await orderRepository.updateOrderStatus(orderId, 'cancelled', { sub: BUYER_1_ID, role: 'USER' });

    // Simulate server crash mid-refund: order is stuck in 'refund_pending' with captureId
    await query(
      `UPDATE orders SET payment_status = 'refund_pending', paypal_capture_id = 'CAP-CRASH-555', updated_at = NOW() WHERE id = $1`,
      [orderId]
    );

    // 1) Fresh (< 5 min): admin retry rejected with 409 and refundCapture NOT called
    await assert.rejects(
      () => paypalRepository.adminRetryAutoRefund(orderId),
      (err) => err?.statusCode === 409
    );
    assert.equal(capturedRefundCalls.length, 0);

    // 2) Stale (> 5 min): admin retry reclaims lock & calls refundCapture with same capture-scoped idempotencyKey
    await query(`UPDATE orders SET updated_at = NOW() - INTERVAL '6 minutes' WHERE id = $1`, [orderId]);
    const retryRes = await paypalRepository.adminRetryAutoRefund(orderId);
    assert.equal(retryRes.autoRefund.refunded, true);
    assert.equal(capturedRefundCalls.length, 1);
    assert.equal(capturedRefundCalls[0].idempotencyKey, 'fv3d-autorefund-CAP-CRASH-555');

    const ordRow = await query(`SELECT status, payment_status FROM orders WHERE id = $1`, [orderId]);
    assert.equal(ordRow[0].status, 'cancelled');
    assert.equal(ordRow[0].payment_status, 'refunded');
  });

  it('TC-INT-COMBO-14: adminCompleteOrderRefund refunds ONLY sub-order paid_amount_usd with per-order key, saves refund_id, and polls status on retry without double refund', async () => {
    const checkout = await orderRepository.createPayPalCheckoutGroup({
      customerId: BUYER_1_ID,
      customerName: 'Buyer 1',
      recipient: RECIPIENT,
      couponCode: 'LASTONE50',
      items: [
        { product_id: 'p-a1', variant_id: 'v-a1-m', size_label: 'M', quantity: 1 },
        { product_id: 'p-a2', variant_id: 'v-a2-m', size_label: 'M', quantity: 1 },
        { product_id: 'p-b1', variant_id: 'v-b1-m', size_label: 'M', quantity: 1 },
      ],
    });
    const shopAOrder = checkout.orders.find((o) => o.shop_id === SHOP_A_ID);
    const shopBOrder = checkout.orders.find((o) => o.shop_id === SHOP_B_ID);

    // Mark both orders paid under the same multi-shop capture, and Shop A return SHOP_APPROVED
    await query(
      `UPDATE orders SET payment_status = 'paid', paypal_capture_id = 'CAP-MULTI-1', status = 'shipping', tracking_code = 'TRK-M1' WHERE payment_group_id = $1`,
      [checkout.paymentGroupId]
    );
    await query(`UPDATE orders SET return_status = 'SHOP_APPROVED' WHERE id = $1`, [shopAOrder.id]);

    const okRefundStub = paypalService.refundCapture;
    const okGetStub = paypalService.getRefundDetails;
    try {
      // 1) First call: PayPal returns PENDING -> saves refund_id, keeps refund_pending, does NOT restore stock
      paypalService.refundCapture = async (args) => {
        capturedRefundCalls.push(args);
        return { refundId: 'REF-SUB-A1', status: 'PENDING' };
      };
      const res1 = await orderRepository.adminCompleteOrderRefund(shopAOrder.id);
      assert.equal(res1.payment_status, 'refund_pending');
      assert.equal(res1.paypal_refund_id, 'REF-SUB-A1');
      assert.equal(capturedRefundCalls.length, 1);
      assert.equal(capturedRefundCalls[0].amountUsd, 46.46, 'Must refund ONLY Shop A paid_amount_usd, not $66.15');
      assert.equal(capturedRefundCalls[0].idempotencyKey, `fv3d-subrefund-${shopAOrder.id}`);

      // Verify stock was NOT restored while PENDING
      let pA1 = await query(`SELECT variants FROM products WHERE id = 'p-a1'`);
      assert.equal(Number(pA1[0].variants[0].stock), 0, 'Stock must NOT be restored while refund is PENDING');

      // 2) Second call: order already has paypal_refund_id -> polls getRefundDetails, does NOT call refundCapture again
      paypalService.getRefundDetails = async (rid) => {
        capturedGetRefundCalls.push(rid);
        return { refundId: rid, status: 'COMPLETED', amountUsd: 46.46 };
      };
      const res2 = await orderRepository.adminCompleteOrderRefund(shopAOrder.id);
      assert.equal(res2.status, 'cancelled');
      assert.equal(res2.payment_status, 'refunded');
      assert.equal(res2.return_status, 'REFUNDED');
      assert.equal(capturedRefundCalls.length, 1, 'Must NOT call refundCapture a second time when refund_id exists');
      assert.deepEqual(capturedGetRefundCalls, ['REF-SUB-A1']);

      // Stock restored EXACTLY ONCE, Shop B untouched
      pA1 = await query(`SELECT variants FROM products WHERE id = 'p-a1'`);
      assert.equal(Number(pA1[0].variants[0].stock), 1);
      const bRow = await query(`SELECT status, payment_status FROM orders WHERE id = $1`, [shopBOrder.id]);
      assert.equal(bRow[0].status, 'shipping');
      assert.equal(bRow[0].payment_status, 'paid');
    } finally {
      paypalService.refundCapture = okRefundStub;
      paypalService.getRefundDetails = okGetStub;
    }
  });

  it('TC-INT-COMBO-15: multi-shop CAPTURE_FULLY_REFUNDED requires reconciliation (409), PAID_OUT blocks refund, and auto-refund rejects SHOP_APPROVED', async () => {
    const { PayPalApiError } = await import('../../services/commerce-service/dist/modules/commerce/paypal.service.js');
    const checkout = await orderRepository.createPayPalCheckoutGroup({
      customerId: BUYER_1_ID,
      customerName: 'Buyer 1',
      recipient: RECIPIENT,
      couponCode: 'LASTONE50',
      items: [
        { product_id: 'p-a1', variant_id: 'v-a1-m', size_label: 'M', quantity: 1 },
        { product_id: 'p-a2', variant_id: 'v-a2-m', size_label: 'M', quantity: 1 },
        { product_id: 'p-b1', variant_id: 'v-b1-m', size_label: 'M', quantity: 1 },
      ],
    });
    const shopAOrder = checkout.orders.find((o) => o.shop_id === SHOP_A_ID);
    const shopBOrder = checkout.orders.find((o) => o.shop_id === SHOP_B_ID);

    await query(
      `UPDATE orders SET payment_status = 'paid', paypal_capture_id = 'CAP-MULTI-2', status = 'shipping', tracking_code = 'TRK-M2' WHERE payment_group_id = $1`,
      [checkout.paymentGroupId]
    );
    await query(`UPDATE orders SET return_status = 'SHOP_APPROVED' WHERE id = $1`, [shopBOrder.id]);

    // 1) Multi-shop CAPTURE_FULLY_REFUNDED -> must NOT mark refunded; throws 409 for manual reconciliation, stock & voucher untouched
    const okRefundStub = paypalService.refundCapture;
    try {
      paypalService.refundCapture = async () => {
        throw new PayPalApiError(502, 422, 'Capture fully refunded', 'CAPTURE_FULLY_REFUNDED');
      };
      await assert.rejects(
        () => orderRepository.adminCompleteOrderRefund(shopBOrder.id),
        (err) => err?.statusCode === 409
      );
      const bRow = await query(`SELECT status, payment_status FROM orders WHERE id = $1`, [shopBOrder.id]);
      assert.equal(bRow[0].status, 'shipping');
      assert.equal(bRow[0].payment_status, 'refund_failed');
      const vRow = await query(`SELECT used_count FROM vouchers WHERE code = 'LASTONE50'`);
      assert.equal(Number(vRow[0].used_count), 1, 'Voucher must NOT be restored on failed refund');
    } finally {
      paypalService.refundCapture = okRefundStub;
    }

    // 2) auto-refund endpoint must reject SHOP_APPROVED return orders (cannot mix up retry flows)
    await assert.rejects(
      () => paypalRepository.adminRetryAutoRefund(shopBOrder.id),
      (err) => err?.statusCode === 400
    );

    // 3) Payout already PAID_OUT -> blocked with 409
    await query(`UPDATE orders SET return_status = 'SHOP_APPROVED', payout_status = 'PAID_OUT' WHERE id = $1`, [shopAOrder.id]);
    await assert.rejects(
      () => orderRepository.adminCompleteOrderRefund(shopAOrder.id),
      (err) => err?.statusCode === 409 && /giải ngân cho Shop/.test(err.message)
    );
  });

  it('TC-INT-COMBO-16: stale refund_pending (>5m) in adminCompleteOrderRefund recovers cleanly, and buyer self-cancel in multi-shop refunds ONLY that sub-order USD', async () => {
    const checkout = await orderRepository.createPayPalCheckoutGroup({
      customerId: BUYER_1_ID,
      customerName: 'Buyer 1',
      recipient: RECIPIENT,
      couponCode: 'LASTONE50',
      items: [
        { product_id: 'p-a1', variant_id: 'v-a1-m', size_label: 'M', quantity: 1 },
        { product_id: 'p-a2', variant_id: 'v-a2-m', size_label: 'M', quantity: 1 },
        { product_id: 'p-b1', variant_id: 'v-b1-m', size_label: 'M', quantity: 1 },
      ],
    });
    const shopAOrder = checkout.orders.find((o) => o.shop_id === SHOP_A_ID);
    const shopBOrder = checkout.orders.find((o) => o.shop_id === SHOP_B_ID);

    // Mark both paid under same capture
    await query(
      `UPDATE orders SET payment_status = 'paid', paypal_capture_id = 'CAP-MULTI-3' WHERE payment_group_id = $1`,
      [checkout.paymentGroupId]
    );

    // 1) Buyer self-cancels ONLY Shop B while 'pending' -> refunds ONLY Shop B's $19.69 (NOT $66.15!), restores Shop B stock + voucher
    await orderRepository.updateOrderStatus(shopBOrder.id, 'cancelled', { sub: BUYER_1_ID, role: 'USER' });
    assert.equal(capturedRefundCalls.length, 1);
    assert.equal(capturedRefundCalls[0].amountUsd, 19.69, 'Buyer cancel in multi-shop must refund ONLY Shop B paid_amount_usd');
    const bAfter = await query(`SELECT status, payment_status, paypal_refund_id FROM orders WHERE id = $1`, [shopBOrder.id]);
    assert.equal(bAfter[0].status, 'cancelled');
    assert.equal(bAfter[0].payment_status, 'refunded');
    assert.equal(bAfter[0].paypal_refund_id, 'REF-TEST-1');
    const vAfter = await query(`SELECT used_count FROM vouchers WHERE code = 'LASTONE50'`);
    assert.equal(Number(vAfter[0].used_count), 0);

    // 2) Shop A moves to SHOP_APPROVED and crashes mid-refund (stale refund_pending > 5m, no refund_id) -> adminCompleteOrderRefund reclaims & completes
    await query(
      `UPDATE orders SET status = 'shipping', tracking_code = 'TRK-A3', return_status = 'SHOP_APPROVED', payment_status = 'refund_pending', updated_at = NOW() - INTERVAL '6 minutes' WHERE id = $1`,
      [shopAOrder.id]
    );
    const aRes = await orderRepository.adminCompleteOrderRefund(shopAOrder.id);
    assert.equal(aRes.status, 'cancelled');
    assert.equal(aRes.payment_status, 'refunded');
    assert.equal(capturedRefundCalls.length, 2);
    assert.equal(capturedRefundCalls[1].amountUsd, 46.46);
    assert.equal(capturedRefundCalls[1].idempotencyKey, `fv3d-subrefund-${shopAOrder.id}`);
  });

  it('TC-INT-COMBO-17: FAILED/CANCELLED paypal_refund_id clears refund_id so admin retry issues a new refund and succeeds', async () => {
    const checkout = await orderRepository.createPayPalCheckoutGroup({
      customerId: BUYER_1_ID,
      customerName: 'Buyer 1',
      recipient: RECIPIENT,
      items: [{ product_id: 'p-b1', variant_id: 'v-b1-m', size_label: 'M', quantity: 1 }],
    });
    const orderId = checkout.orders[0].id;
    await query(
      `UPDATE orders
       SET status = 'shipping', tracking_code = 'TRK-F1', return_status = 'SHOP_APPROVED',
           payment_status = 'refund_pending', paypal_capture_id = 'CAP-F1', paypal_refund_id = 'REF-DEAD-1'
       WHERE id = $1`,
      [orderId]
    );

    const okGetStub = paypalService.getRefundDetails;
    const okRefundStub = paypalService.refundCapture;
    try {
      // 1) Poll existing refund_id -> PayPal reports FAILED -> clears paypal_refund_id & sets refund_failed
      paypalService.getRefundDetails = async (rid) => {
        capturedGetRefundCalls.push(rid);
        return { refundId: rid, status: 'FAILED', amountUsd: checkout.totalUsd };
      };
      await assert.rejects(
        () => orderRepository.adminCompleteOrderRefund(orderId),
        (err) => err?.statusCode === 502
      );
      let row = await query(`SELECT status, payment_status, paypal_refund_id FROM orders WHERE id = $1`, [orderId]);
      assert.equal(row[0].status, 'shipping');
      assert.equal(row[0].payment_status, 'refund_failed');
      assert.equal(row[0].paypal_refund_id, null, 'Terminal FAILED refund_id must be cleared so retry does not get stuck');

      // 2) Admin retries -> no paypal_refund_id -> calls refundCapture -> COMPLETED -> refunded & stock restored once
      paypalService.refundCapture = async (args) => {
        capturedRefundCalls.push(args);
        return { refundId: 'REF-NEW-2', status: 'COMPLETED' };
      };
      const retried = await orderRepository.adminCompleteOrderRefund(orderId);
      assert.equal(retried.status, 'cancelled');
      assert.equal(retried.payment_status, 'refunded');
      assert.equal(retried.paypal_refund_id, 'REF-NEW-2');
      assert.equal(capturedRefundCalls.length, 1);

      const pB1 = await query(`SELECT variants FROM products WHERE id = 'p-b1'`);
      assert.equal(Number(pB1[0].variants[0].stock), 5);
    } finally {
      paypalService.getRefundDetails = okGetStub;
      paypalService.refundCapture = okRefundStub;
    }
  });
});
