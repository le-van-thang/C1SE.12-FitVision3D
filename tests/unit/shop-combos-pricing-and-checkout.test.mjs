import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  allocateDiscountProportionally,
  evaluateBestComboForSubOrder,
  priceCheckoutCart,
} from '../../services/commerce-service/src/modules/commerce/combo.helpers.ts';
import {
  computeOrderPayoutBreakdown,
  convertVndToUsd,
} from '../../services/commerce-service/src/modules/commerce/payout.helpers.ts';

const SHOP_MILAN = 'shop-01-milan';
const SHOP_NORDIC = 'shop-02-nordic';

const COMBO_MILAN = {
  id: 'combo-milan-office',
  shopId: SHOP_MILAN,
  titleVi: 'Bộ Công Sở Milan Chuẩn Phom Ý',
  titleEn: 'Milan Office Signature Set',
  discountAmountVnd: 175_000,
  isActive: true,
  items: [
    { productId: 'prod-01', requiredQuantity: 1 },
    { productId: 'prod-03', requiredQuantity: 1 },
  ],
};

const COMBO_NORDIC = {
  id: 'combo-nordic-casual',
  shopId: SHOP_NORDIC,
  titleVi: 'Bộ Smart-Casual Bắc Âu Thanh Lịch',
  titleEn: 'Nordic Smart-Casual Signature Set',
  discountAmountVnd: 150_000,
  isActive: true,
  items: [
    { productId: 'prod-02', requiredQuantity: 1 },
    { productId: 'prod-06', requiredQuantity: 1 },
  ],
};

describe('Shop Combos Pure Pricing Engine (MVP)', () => {
  it('TC-COMBO-01: full bundle applies exact fixed discount, pro-rata allocation, PayPal USD, 5% fee & payout', () => {
    const res = priceCheckoutCart({
      lines: [
        { lineKey: 'l1', productId: 'prod-01', shopId: SHOP_MILAN, storeName: 'Sartoria Milan', sizeLabel: 'M', unitPriceVnd: 590_000, quantity: 1 },
        { lineKey: 'l2', productId: 'prod-03', shopId: SHOP_MILAN, storeName: 'Sartoria Milan', sizeLabel: 'M', unitPriceVnd: 765_000, quantity: 1 },
      ],
      combos: [COMBO_MILAN, COMBO_NORDIC],
      exchangeRateVnd: 25_400,
      platformFeeRate: 0.05,
    });

    assert.equal(res.subOrders.length, 1);
    const sub = res.subOrders[0];
    assert.equal(sub.subtotalVnd, 1_355_000);
    assert.equal(sub.discountSource, 'COMBO');
    assert.equal(sub.appliedComboId, 'combo-milan-office');
    assert.equal(sub.comboBundleCount, 1);
    assert.equal(sub.comboDiscountAmount, 175_000);
    assert.equal(sub.discountAmount, 175_000);
    assert.equal(sub.voucherDiscountAmount, 0);
    assert.equal(sub.shippingFeeVnd, 0);
    assert.equal(sub.totalAmountVnd, 1_180_000);
    assert.equal(sub.totalAmountUsd, 46.46);
    assert.equal(sub.platformFeeVnd, 59_000);
    assert.equal(sub.netPayoutVnd, 1_121_000);
    assert.equal(sub.netPayoutUsd, 44.13);

    // Pro-rata allocation: floor(175000 * 590000 / 1355000) = 76199; remainder = 98801
    assert.equal(sub.lines[0].bundleQuantity, 1);
    assert.equal(sub.lines[0].comboId, 'combo-milan-office');
    assert.equal(sub.lines[0].comboDiscountVnd, 76_199);
    assert.equal(sub.lines[0].lineNetVnd, 513_801);

    assert.equal(sub.lines[1].bundleQuantity, 1);
    assert.equal(sub.lines[1].comboId, 'combo-milan-office');
    assert.equal(sub.lines[1].comboDiscountVnd, 98_801);
    assert.equal(sub.lines[1].lineNetVnd, 666_199);

    const allocSum = sub.lines.reduce((s, l) => s + l.comboDiscountVnd, 0);
    assert.equal(allocSum, 175_000);

    // Verify exact parity with payout.helpers.ts & refund snapshot at 25,400 (even if current rate changes to 26,000)
    const payout = computeOrderPayoutBreakdown(
      {
        id: 'FV3D-TEST1',
        shop_id: SHOP_MILAN,
        store_name: 'Sartoria Milan',
        total_amount: sub.totalAmountVnd,
        exchange_rate_vnd: 25_400,
        paid_amount_usd: sub.totalAmountUsd,
        platform_fee_rate: 0.05,
        paypal_fee_usd: 0,
      },
      26_000,
      0.05
    );
    assert.equal(payout.grossVnd, 1_180_000);
    assert.equal(payout.grossUsd, 46.46);
    assert.equal(payout.platformFeeVnd, 59_000);
    assert.equal(payout.netPayoutVnd, 1_121_000);
    assert.equal(payout.netPayoutUsd, 44.13);
    assert.equal(convertVndToUsd(sub.totalAmountVnd, sub.exchangeRateVnd), 46.46);
  });

  it('TC-COMBO-02: 2 shirts + 1 trouser applies exactly 1 bundle and keeps 2nd shirt at full price', () => {
    const res = priceCheckoutCart({
      lines: [
        { lineKey: 'shirt', productId: 'prod-01', shopId: SHOP_MILAN, storeName: 'Sartoria Milan', sizeLabel: 'M', unitPriceVnd: 590_000, quantity: 2 },
        { lineKey: 'pants', productId: 'prod-03', shopId: SHOP_MILAN, storeName: 'Sartoria Milan', sizeLabel: 'M', unitPriceVnd: 765_000, quantity: 1 },
      ],
      combos: [COMBO_MILAN],
      exchangeRateVnd: 25_400,
    });

    const sub = res.subOrders[0];
    assert.equal(sub.subtotalVnd, 1_945_000);
    assert.equal(sub.comboBundleCount, 1);
    assert.equal(sub.comboDiscountAmount, 175_000);
    assert.equal(sub.totalAmountVnd, 1_770_000);

    // Discount allocated ONLY on 1 shirt (590k) + 1 trouser (765k), NOT 2 shirts (1,180k)
    assert.equal(sub.lines[0].bundleQuantity, 1);
    assert.equal(sub.lines[0].comboDiscountVnd, 76_199);
    assert.equal(sub.lines[0].lineNetVnd, 1_103_801); // 513_801 (bundled) + 590_000 (extra full price)

    assert.equal(sub.lines[1].bundleQuantity, 1);
    assert.equal(sub.lines[1].comboDiscountVnd, 98_801);
    assert.equal(sub.lines[1].lineNetVnd, 666_199);
    assert.equal(sub.lines[0].comboDiscountVnd + sub.lines[1].comboDiscountVnd, 175_000);
  });

  it('TC-COMBO-03: same product bought in two sizes aggregates quantities cleanly (1 bundle and 2 bundles)', () => {
    // 1 shirt size M + 1 shirt size L + 1 trouser => 1 bundle (size L gets 0 discount)
    const oneSet = priceCheckoutCart({
      lines: [
        { lineKey: 's-m', productId: 'prod-01', shopId: SHOP_MILAN, storeName: 'Sartoria Milan', sizeLabel: 'M', unitPriceVnd: 590_000, quantity: 1 },
        { lineKey: 's-l', productId: 'prod-01', shopId: SHOP_MILAN, storeName: 'Sartoria Milan', sizeLabel: 'L', unitPriceVnd: 590_000, quantity: 1 },
        { lineKey: 'p-m', productId: 'prod-03', shopId: SHOP_MILAN, storeName: 'Sartoria Milan', sizeLabel: 'M', unitPriceVnd: 765_000, quantity: 1 },
      ],
      combos: [COMBO_MILAN],
    });
    const sub1 = oneSet.subOrders[0];
    assert.equal(sub1.comboBundleCount, 1);
    assert.equal(sub1.comboDiscountAmount, 175_000);
    assert.equal(sub1.lines[0].bundleQuantity, 1);
    assert.equal(sub1.lines[0].comboDiscountVnd, 76_199);
    assert.equal(sub1.lines[1].bundleQuantity, 0);
    assert.equal(sub1.lines[1].comboId, null);
    assert.equal(sub1.lines[1].comboDiscountVnd, 0);
    assert.equal(sub1.lines[2].bundleQuantity, 1);
    assert.equal(sub1.lines[2].comboDiscountVnd, 98_801);

    // 1 shirt size M + 1 shirt size L + 2 trousers => 2 bundles (-350,000)
    const twoSets = priceCheckoutCart({
      lines: [
        { lineKey: 's-m', productId: 'prod-01', shopId: SHOP_MILAN, storeName: 'Sartoria Milan', sizeLabel: 'M', unitPriceVnd: 590_000, quantity: 1 },
        { lineKey: 's-l', productId: 'prod-01', shopId: SHOP_MILAN, storeName: 'Sartoria Milan', sizeLabel: 'L', unitPriceVnd: 590_000, quantity: 1 },
        { lineKey: 'p-m', productId: 'prod-03', shopId: SHOP_MILAN, storeName: 'Sartoria Milan', sizeLabel: 'M', unitPriceVnd: 765_000, quantity: 2 },
      ],
      combos: [COMBO_MILAN],
    });
    const sub2 = twoSets.subOrders[0];
    assert.equal(sub2.subtotalVnd, 2_710_000);
    assert.equal(sub2.comboBundleCount, 2);
    assert.equal(sub2.comboDiscountAmount, 350_000);
    assert.equal(sub2.totalAmountVnd, 2_360_000);
    assert.equal(sub2.lines[0].comboDiscountVnd, 76_199);
    assert.equal(sub2.lines[1].comboDiscountVnd, 76_199);
    assert.equal(sub2.lines[2].comboDiscountVnd, 197_602);
    assert.equal(
      sub2.lines.reduce((s, l) => s + l.comboDiscountVnd, 0),
      350_000
    );
  });

  it('TC-COMBO-04: items from different shops never combine into a combo', () => {
    const res = priceCheckoutCart({
      lines: [
        { lineKey: 'l1', productId: 'prod-01', shopId: SHOP_MILAN, storeName: 'Sartoria Milan', unitPriceVnd: 590_000, quantity: 1 },
        { lineKey: 'l2', productId: 'prod-06', shopId: SHOP_NORDIC, storeName: 'Nordic Thread', unitPriceVnd: 590_000, quantity: 1 },
      ],
      combos: [COMBO_MILAN, COMBO_NORDIC],
    });

    assert.equal(res.subOrders.length, 2);
    assert.equal(res.comboDiscountVnd, 0);
    assert.equal(res.subOrders[0].discountSource, 'NONE');
    assert.equal(res.subOrders[0].appliedComboId, null);
    assert.equal(res.subOrders[0].shippingFeeVnd, 30_000);
    assert.equal(res.subOrders[0].totalAmountVnd, 620_000);
    assert.equal(res.subOrders[1].discountSource, 'NONE');
    assert.equal(res.subOrders[1].totalAmountVnd, 620_000);
    assert.equal(res.totalAmountVnd, 1_240_000);
  });

  it('TC-COMBO-05: unselecting one item of a combo removes the combo discount completely', () => {
    const res = priceCheckoutCart({
      lines: [
        { lineKey: 'l1', productId: 'prod-01', shopId: SHOP_MILAN, storeName: 'Sartoria Milan', unitPriceVnd: 590_000, quantity: 1 },
      ],
      combos: [COMBO_MILAN],
    });

    const sub = res.subOrders[0];
    assert.equal(sub.discountSource, 'NONE');
    assert.equal(sub.appliedComboId, null);
    assert.equal(sub.comboDiscountAmount, 0);
    assert.equal(sub.discountAmount, 0);
    assert.equal(sub.shippingFeeVnd, 30_000);
    assert.equal(sub.totalAmountVnd, 620_000);
  });

  it('TC-COMBO-06: two combos in the same shop pick highest discount, tie-breaking by combo id ascending', () => {
    const comboLow = { ...COMBO_MILAN, id: 'combo-a-low', discountAmountVnd: 150_000 };
    const comboHigh = { ...COMBO_MILAN, id: 'combo-z-high', discountAmountVnd: 175_000 };
    const lines = [
      { lineKey: 'l1', productId: 'prod-01', shopId: SHOP_MILAN, storeName: 'Sartoria Milan', unitPriceVnd: 590_000, quantity: 1 },
      { lineKey: 'l2', productId: 'prod-03', shopId: SHOP_MILAN, storeName: 'Sartoria Milan', unitPriceVnd: 765_000, quantity: 1 },
    ];

    const higher = evaluateBestComboForSubOrder(SHOP_MILAN, lines, [comboLow, comboHigh]);
    assert.equal(higher?.comboId, 'combo-z-high');
    assert.equal(higher?.comboDiscountVnd, 175_000);

    const comboTieB = { ...COMBO_MILAN, id: 'combo-b-tie', discountAmountVnd: 175_000 };
    const comboTieA = { ...COMBO_MILAN, id: 'combo-a-tie', discountAmountVnd: 175_000 };
    const tied = evaluateBestComboForSubOrder(SHOP_MILAN, lines, [comboTieB, comboTieA]);
    assert.equal(tied?.comboId, 'combo-a-tie');
    assert.equal(tied?.comboDiscountVnd, 175_000);
  });

  it('TC-COMBO-07: inactive combo is ignored', () => {
    const res = priceCheckoutCart({
      lines: [
        { lineKey: 'l1', productId: 'prod-01', shopId: SHOP_MILAN, storeName: 'Sartoria Milan', unitPriceVnd: 590_000, quantity: 1 },
        { lineKey: 'l2', productId: 'prod-03', shopId: SHOP_MILAN, storeName: 'Sartoria Milan', unitPriceVnd: 765_000, quantity: 1 },
      ],
      combos: [{ ...COMBO_MILAN, isActive: false }],
    });

    const sub = res.subOrders[0];
    assert.equal(sub.discountSource, 'NONE');
    assert.equal(sub.appliedComboId, null);
    assert.equal(sub.comboDiscountAmount, 0);
    assert.equal(sub.totalAmountVnd, 1_355_000);
  });

  it('TC-COMBO-08: combo discount is capped at bundle items subtotal and rounding sum equals exact discount', () => {
    // Rounding with 3 equal items (100,000 x 3), discount 100,000 => 33,333 + 33,333 + 33,334 = 100,000
    const alloc3 = allocateDiscountProportionally([100_000, 100_000, 100_000], 100_000);
    assert.deepEqual(alloc3, [33_333, 33_333, 33_334]);
    assert.equal(alloc3.reduce((s, n) => s + n, 0), 100_000);

    // Cap at bundle subtotal: items 50k + 40k = 90k, combo discount 120k => capped at 90k
    const cappedCombo = {
      id: 'combo-overcap',
      shopId: SHOP_MILAN,
      discountAmountVnd: 120_000,
      isActive: true,
      items: [
        { productId: 'p-a', requiredQuantity: 1 },
        { productId: 'p-b', requiredQuantity: 1 },
      ],
    };
    const res = priceCheckoutCart({
      lines: [
        { lineKey: 'a', productId: 'p-a', shopId: SHOP_MILAN, storeName: 'Sartoria Milan', unitPriceVnd: 50_000, quantity: 1 },
        { lineKey: 'b', productId: 'p-b', shopId: SHOP_MILAN, storeName: 'Sartoria Milan', unitPriceVnd: 40_000, quantity: 1 },
      ],
      combos: [cappedCombo],
    });
    const sub = res.subOrders[0];
    assert.equal(sub.comboDiscountAmount, 90_000);
    assert.equal(sub.lines[0].comboDiscountVnd, 50_000);
    assert.equal(sub.lines[1].comboDiscountVnd, 40_000);
    assert.equal(sub.lines[0].lineNetVnd, 0);
    assert.equal(sub.lines[1].lineNetVnd, 0);
    assert.equal(sub.shippingFeeVnd, 30_000);
    assert.equal(sub.totalAmountVnd, 30_000);
  });

  it('TC-COMBO-09: single-shop voucher vs combo picks better deal and never double-subtracts', () => {
    const lines = [
      { lineKey: 'l1', productId: 'prod-01', shopId: SHOP_MILAN, storeName: 'Sartoria Milan', unitPriceVnd: 590_000, quantity: 1 },
      { lineKey: 'l2', productId: 'prod-03', shopId: SHOP_MILAN, storeName: 'Sartoria Milan', unitPriceVnd: 765_000, quantity: 1 },
    ];

    // Voucher 50k < Combo 175k => keeps COMBO, voucherUsed = false
    const keepCombo = priceCheckoutCart({
      lines,
      combos: [COMBO_MILAN],
      voucher: { code: 'FITVISION50', discountType: 'fixed', discountValue: 50_000, minOrderAmount: 600_000, shopId: null },
    });
    assert.equal(keepCombo.voucherUsed, false);
    assert.equal(keepCombo.appliedCouponCode, null);
    assert.equal(keepCombo.subOrders[0].discountSource, 'COMBO');
    assert.equal(keepCombo.subOrders[0].discountAmount, 175_000);
    assert.equal(keepCombo.subOrders[0].comboDiscountAmount, 175_000);
    assert.equal(keepCombo.subOrders[0].voucherDiscountAmount, 0);
    assert.equal(keepCombo.subOrders[0].totalAmountVnd, 1_180_000);

    // Voucher 300k > Combo 175k => switches to VOUCHER, combo_discount_amount = 0, no double subtraction
    const takeVoucher = priceCheckoutCart({
      lines,
      combos: [COMBO_MILAN],
      voucher: { code: 'BIG300', discountType: 'fixed', discountValue: 300_000, shopId: null },
    });
    assert.equal(takeVoucher.voucherUsed, true);
    assert.equal(takeVoucher.appliedCouponCode, 'BIG300');
    assert.equal(takeVoucher.subOrders[0].discountSource, 'VOUCHER');
    assert.equal(takeVoucher.subOrders[0].appliedComboId, null);
    assert.equal(takeVoucher.subOrders[0].comboDiscountAmount, 0);
    assert.equal(takeVoucher.subOrders[0].voucherDiscountAmount, 300_000);
    assert.equal(takeVoucher.subOrders[0].discountAmount, 300_000);
    assert.equal(takeVoucher.subOrders[0].totalAmountVnd, 1_055_000);
    assert.equal(takeVoucher.subOrders[0].lines[0].comboDiscountVnd, 0);
    assert.equal(takeVoucher.subOrders[0].lines[1].comboDiscountVnd, 0);
  });

  it('TC-COMBO-10: platform-wide voucher on multi-shop cart picks max positive benefit, tie-breaks by shop_id ASC, or skips if none positive', () => {
    // 1) Milan has combo (-175k, subtotal 1,355k); Nordic has no combo (subtotal 520k); FITVISION10 (10%)
    //    Milan benefit = 135,500 - 175,000 = -39,500; Nordic benefit = 52,000 - 0 = +52,000 => voucher goes to Nordic!
    const multi1 = priceCheckoutCart({
      lines: [
        { lineKey: 'm1', productId: 'prod-01', shopId: SHOP_MILAN, storeName: 'Sartoria Milan', unitPriceVnd: 590_000, quantity: 1 },
        { lineKey: 'm2', productId: 'prod-03', shopId: SHOP_MILAN, storeName: 'Sartoria Milan', unitPriceVnd: 765_000, quantity: 1 },
        { lineKey: 'n1', productId: 'prod-02', shopId: SHOP_NORDIC, storeName: 'Nordic Thread', unitPriceVnd: 520_000, quantity: 1 },
      ],
      combos: [COMBO_MILAN, COMBO_NORDIC],
      voucher: { code: 'FITVISION10', discountType: 'percent', discountValue: 10, shopId: null },
    });
    assert.equal(multi1.voucherUsed, true);
    assert.equal(multi1.subOrders[0].discountSource, 'COMBO');
    assert.equal(multi1.subOrders[0].discountAmount, 175_000);
    assert.equal(multi1.subOrders[0].totalAmountVnd, 1_180_000);
    assert.equal(multi1.subOrders[1].discountSource, 'VOUCHER');
    assert.equal(multi1.subOrders[1].discountAmount, 52_000);
    assert.equal(multi1.subOrders[1].comboDiscountAmount, 0);
    assert.equal(multi1.subOrders[1].shippingFeeVnd, 30_000);
    assert.equal(multi1.subOrders[1].totalAmountVnd, 498_000);
    assert.equal(multi1.discountAmountVnd, 227_000);
    assert.equal(multi1.totalAmountVnd, 1_678_000);

    // 2) Tie-break by shop_id ASC when both shops have equal positive benefit (+50,000)
    const multiTie = priceCheckoutCart({
      lines: [
        { lineKey: 'n1', productId: 'prod-02', shopId: SHOP_NORDIC, storeName: 'Nordic Thread', unitPriceVnd: 520_000, quantity: 1 },
        { lineKey: 'm1', productId: 'prod-01', shopId: SHOP_MILAN, storeName: 'Sartoria Milan', unitPriceVnd: 590_000, quantity: 1 },
      ],
      combos: [COMBO_MILAN, COMBO_NORDIC],
      voucher: { code: 'FITVISION50', discountType: 'fixed', discountValue: 50_000, minOrderAmount: 600_000, shopId: null },
    });
    assert.equal(multiTie.voucherUsed, true);
    assert.equal(multiTie.voucherTargetShopKey, `shop:${SHOP_MILAN}`); // 'shop-01-milan' < 'shop-02-nordic'
    assert.equal(multiTie.subOrders[0].discountAmount, 0); // Nordic
    assert.equal(multiTie.subOrders[1].discountAmount, 50_000); // Milan

    // 3) Both shops have combos larger than voucher (175k & 150k > 50k) => voucher not used
    const multiNone = priceCheckoutCart({
      lines: [
        { lineKey: 'm1', productId: 'prod-01', shopId: SHOP_MILAN, storeName: 'Sartoria Milan', unitPriceVnd: 590_000, quantity: 1 },
        { lineKey: 'm2', productId: 'prod-03', shopId: SHOP_MILAN, storeName: 'Sartoria Milan', unitPriceVnd: 765_000, quantity: 1 },
        { lineKey: 'n1', productId: 'prod-02', shopId: SHOP_NORDIC, storeName: 'Nordic Thread', unitPriceVnd: 520_000, quantity: 1 },
        { lineKey: 'n2', productId: 'prod-06', shopId: SHOP_NORDIC, storeName: 'Nordic Thread', unitPriceVnd: 590_000, quantity: 1 },
      ],
      combos: [COMBO_MILAN, COMBO_NORDIC],
      voucher: { code: 'FITVISION50', discountType: 'fixed', discountValue: 50_000, minOrderAmount: 600_000, shopId: null },
    });
    assert.equal(multiNone.voucherUsed, false);
    assert.equal(multiNone.voucherDiscountVnd, 0);
    assert.equal(multiNone.comboDiscountVnd, 325_000);
    assert.equal(multiNone.totalAmountVnd, 2_140_000); // (1,355k - 175k) + (1,110k - 150k)
  });

  it('TC-COMBO-11: ignores client-tampered prices when authoritative DB unit prices are supplied', () => {
    // Simulates checkout resolving DB prices from products table rather than trusting client payload
    const dbPriceByProduct = new Map([
      ['prod-01', 590_000],
      ['prod-03', 765_000],
    ]);
    const tamperedClientItems = [
      { productId: 'prod-01', clientPrice: 1_000, clientComboDiscount: 999_999, quantity: 1 },
      { productId: 'prod-03', clientPrice: 1_000, clientComboDiscount: 999_999, quantity: 1 },
    ];

    const res = priceCheckoutCart({
      lines: tamperedClientItems.map((it, idx) => ({
        lineKey: `c-${idx}`,
        productId: it.productId,
        shopId: SHOP_MILAN,
        storeName: 'Sartoria Milan',
        unitPriceVnd: dbPriceByProduct.get(it.productId),
        quantity: it.quantity,
      })),
      combos: [COMBO_MILAN],
      exchangeRateVnd: 25_400,
    });

    assert.equal(res.subtotalVnd, 1_355_000);
    assert.equal(res.comboDiscountVnd, 175_000);
    assert.equal(res.totalAmountVnd, 1_180_000);
    assert.equal(res.totalAmountUsd, 46.46);
  });

  it('TC-COMBO-12: freeship threshold (1,000,000) is evaluated on pre-discount subtotal (1,110,000 - 150,000 = 960,000 stays freeship)', () => {
    const res = priceCheckoutCart({
      lines: [
        { lineKey: 'p2', productId: 'prod-02', shopId: SHOP_NORDIC, storeName: 'Nordic Thread', unitPriceVnd: 520_000, quantity: 1 },
        { lineKey: 'p6', productId: 'prod-06', shopId: SHOP_NORDIC, storeName: 'Nordic Thread', unitPriceVnd: 590_000, quantity: 1 },
      ],
      combos: [COMBO_NORDIC],
      exchangeRateVnd: 25_400,
    });

    const sub = res.subOrders[0];
    assert.equal(sub.subtotalVnd, 1_110_000);
    assert.equal(sub.comboDiscountAmount, 150_000);
    assert.equal(sub.shippingFeeVnd, 0);
    assert.equal(sub.totalAmountVnd, 960_000);
    assert.equal(sub.totalAmountUsd, 37.8);
    assert.equal(sub.platformFeeVnd, 48_000);
    assert.equal(sub.netPayoutVnd, 912_000);
  });
});
