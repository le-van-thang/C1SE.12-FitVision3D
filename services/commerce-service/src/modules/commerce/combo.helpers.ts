const DEFAULT_PAYPAL_VND_RATE = 25_400;
const DEFAULT_PLATFORM_FEE_RATE = 0.05;
const DEFAULT_FREESHIP_THRESHOLD_VND = 1_000_000;
const DEFAULT_STANDARD_SHIPPING_FEE_VND = 30_000;

function convertVndToUsdLocal(amountVnd: number, exchangeRateVnd = DEFAULT_PAYPAL_VND_RATE): number {
  const safeRate = Number.isFinite(exchangeRateVnd) && exchangeRateVnd >= 1000 ? exchangeRateVnd : DEFAULT_PAYPAL_VND_RATE;
  const safeVnd = Number(amountVnd) || 0;
  if (safeVnd <= 0) return 0;
  return Math.max(0.01, Math.round((safeVnd / safeRate) * 100) / 100);
}

function calculateCouponDiscountLocal(
  subtotalVnd: number,
  discountType: string,
  discountValue: number,
  maxDiscountAmount?: number | null
): number {
  const safeSub = Math.max(0, Math.round(Number(subtotalVnd) || 0));
  const safeVal = Math.max(0, Number(discountValue) || 0);
  let rawDiscount: number;
  if (discountType === 'percent') {
    rawDiscount = Math.min(safeSub, Math.round((safeSub * Math.min(100, safeVal)) / 100));
  } else {
    rawDiscount = Math.min(safeSub, Math.round(safeVal));
  }
  const safeMax =
    maxDiscountAmount !== undefined && maxDiscountAmount !== null && Number(maxDiscountAmount) > 0
      ? Math.round(Number(maxDiscountAmount))
      : null;
  return safeMax !== null ? Math.min(rawDiscount, safeMax) : rawDiscount;
}

function computeSubOrderShippingFeeLocal(
  subtotalVnd: number,
  tierId?: string | null,
  appliedCouponCode?: string | null,
  isCouponEligibleSubOrder = true,
  policy?: { standardShippingFeeVnd?: number; freeshipThresholdVnd?: number }
): number {
  const safeSubtotal = Math.max(0, Math.round(Number(subtotalVnd) || 0));
  const cleanTier = String(tierId || '').trim().toLowerCase();
  const cleanCoupon = String(appliedCouponCode || '').trim().toUpperCase();
  const threshold =
    policy?.freeshipThresholdVnd !== undefined && Number.isFinite(Number(policy.freeshipThresholdVnd))
      ? Math.max(0, Math.round(Number(policy.freeshipThresholdVnd)))
      : DEFAULT_FREESHIP_THRESHOLD_VND;
  const standardFee =
    policy?.standardShippingFeeVnd !== undefined && Number.isFinite(Number(policy.standardShippingFeeVnd))
      ? Math.max(0, Math.round(Number(policy.standardShippingFeeVnd)))
      : DEFAULT_STANDARD_SHIPPING_FEE_VND;
  const isFreeShipping =
    safeSubtotal >= threshold ||
    cleanTier === 'gold' ||
    cleanTier === 'vip' ||
    (isCouponEligibleSubOrder && cleanCoupon === 'FREESHIP3D');
  return isFreeShipping ? 0 : standardFee;
}

export type DiscountSource = 'NONE' | 'COMBO' | 'VOUCHER';

export interface ComboItemRule {
  productId: string;
  requiredQuantity: number;
}

export interface ComboDefinition {
  id: string;
  shopId: string;
  titleVi?: string;
  titleEn?: string;
  subtitleVi?: string;
  subtitleEn?: string;
  discountAmountVnd: number;
  isActive: boolean;
  items: ComboItemRule[];
}

export interface PricingLineInput {
  lineKey?: string;
  productId: string;
  shopId: string | null;
  storeName: string;
  variantId?: string | null;
  sizeLabel?: string | null;
  /** Authoritative unit price from DB (integer VND). Never pass untrusted client price. */
  unitPriceVnd: number;
  quantity: number;
}

export interface VoucherPricingRule {
  code: string;
  discountType: 'fixed' | 'percent' | string;
  discountValue: number;
  maxDiscountAmount?: number | null;
  minOrderAmount?: number;
  shopId?: string | null;
  shopName?: string | null;
}

export interface PricedLineResult {
  lineKey: string;
  productId: string;
  shopId: string | null;
  variantId: string | null;
  sizeLabel: string | null;
  unitPriceVnd: number;
  quantity: number;
  lineSubtotalVnd: number;
  bundleQuantity: number;
  comboId: string | null;
  comboDiscountVnd: number;
  lineNetVnd: number;
}

export interface SubOrderComboEvaluation {
  comboId: string;
  titleVi: string;
  titleEn: string;
  bundleCount: number;
  perBundleDiscountVnd: number;
  bundleItemsSubtotalVnd: number;
  comboDiscountVnd: number;
  lineBundleQuantities: number[];
  lineAllocations: number[];
}

export interface PricedSubOrderResult {
  shopKey: string;
  shopId: string | null;
  storeName: string;
  subtotalVnd: number;
  discountSource: DiscountSource;
  discountAmount: number;
  appliedComboId: string | null;
  appliedComboTitleVi: string | null;
  appliedComboTitleEn: string | null;
  comboBundleCount: number;
  comboDiscountAmount: number;
  appliedCouponCode: string | null;
  voucherDiscountAmount: number;
  shippingFeeVnd: number;
  totalAmountVnd: number;
  exchangeRateVnd: number;
  totalAmountUsd: number;
  platformFeeRate: number;
  platformFeeVnd: number;
  netPayoutVnd: number;
  netPayoutUsd: number;
  lines: PricedLineResult[];
}

export interface CartPricingResult {
  subtotalVnd: number;
  comboDiscountVnd: number;
  voucherDiscountVnd: number;
  discountAmountVnd: number;
  shippingFeeVnd: number;
  freeshipThresholdVnd: number;
  totalAmountVnd: number;
  exchangeRateVnd: number;
  totalAmountUsd: number;
  voucherUsed: boolean;
  appliedCouponCode: string | null;
  voucherTargetShopKey: string | null;
  subOrders: PricedSubOrderResult[];
}

export interface CartPricingOptions {
  lines: PricingLineInput[];
  combos: ComboDefinition[];
  voucher?: VoucherPricingRule | null;
  tierId?: string | null;
  shippingPolicy?: { standardShippingFeeVnd?: number; freeshipThresholdVnd?: number };
  exchangeRateVnd?: number;
  platformFeeRate?: number;
}

/**
 * Distributes an integer VND discount across participating bundle lines proportionally
 * to each line's bundle subtotal (bundleQty * unitPriceVnd).
 * Any integer rounding remainder is placed on the last participating line,
 * guaranteeing sum(allocations) === discountVnd and 0 <= alloc[i] <= bundleSubtotals[i].
 */
export function allocateDiscountProportionally(
  bundleSubtotals: number[],
  totalDiscountVnd: number
): number[] {
  const allocations = bundleSubtotals.map(() => 0);
  const safeDiscount = Math.max(0, Math.round(Number(totalDiscountVnd) || 0));
  if (safeDiscount <= 0) return allocations;

  const activeIndices: number[] = [];
  let sumSubtotals = 0;
  for (let i = 0; i < bundleSubtotals.length; i++) {
    const val = Math.max(0, Math.round(Number(bundleSubtotals[i]) || 0));
    if (val > 0) {
      activeIndices.push(i);
      sumSubtotals += val;
    }
  }
  if (activeIndices.length === 0 || sumSubtotals <= 0) return allocations;

  const cappedDiscount = Math.min(safeDiscount, sumSubtotals);
  let distributed = 0;

  for (let k = 0; k < activeIndices.length - 1; k++) {
    const idx = activeIndices[k];
    const lineSub = Math.max(0, Math.round(bundleSubtotals[idx]));
    const share = Math.min(lineSub, Math.floor((cappedDiscount * lineSub) / sumSubtotals));
    allocations[idx] = share;
    distributed += share;
  }

  const lastIdx = activeIndices[activeIndices.length - 1];
  const lastLineSub = Math.max(0, Math.round(bundleSubtotals[lastIdx]));
  let remainder = cappedDiscount - distributed;

  if (remainder <= lastLineSub) {
    allocations[lastIdx] = remainder;
  } else {
    allocations[lastIdx] = lastLineSub;
    let excess = remainder - lastLineSub;
    for (let k = activeIndices.length - 2; k >= 0 && excess > 0; k--) {
      const idx = activeIndices[k];
      const room = Math.max(0, Math.round(bundleSubtotals[idx]) - allocations[idx]);
      const add = Math.min(room, excess);
      allocations[idx] += add;
      excess -= add;
    }
  }

  return allocations;
}

/**
 * Evaluates all active combos belonging to a single sub-order's shop and picks:
 * 1. Highest effective total combo discount VND (capped at bundle items' subtotal).
 * 2. Tie-breaker: combo.id ascending (lexicographical).
 *
 * Aggregates quantities per productId across lines (so 2 sizes of the same product combine),
 * and allocates discount ONLY to the quantities belonging to the matched bundle(s).
 */
export function evaluateBestComboForSubOrder(
  shopId: string | null,
  lines: PricingLineInput[],
  combos: ComboDefinition[]
): SubOrderComboEvaluation | null {
  if (!shopId || lines.length === 0 || combos.length === 0) return null;

  const qtyByProduct = new Map<string, number>();
  for (const line of lines) {
    const qty = Math.max(0, Math.floor(Number(line.quantity) || 0));
    if (qty <= 0) continue;
    qtyByProduct.set(line.productId, (qtyByProduct.get(line.productId) || 0) + qty);
  }

  let best: SubOrderComboEvaluation | null = null;

  for (const combo of combos) {
    if (!combo.isActive) continue;
    if (String(combo.shopId) !== String(shopId)) continue;
    const perBundleDiscount = Math.round(Number(combo.discountAmountVnd) || 0);
    if (perBundleDiscount <= 0) continue;
    if (!Array.isArray(combo.items) || combo.items.length === 0) continue;

    let bundleCount = Infinity;
    for (const rule of combo.items) {
      const reqQty = Math.max(1, Math.floor(Number(rule.requiredQuantity) || 1));
      const haveQty = qtyByProduct.get(rule.productId) || 0;
      const sets = Math.floor(haveQty / reqQty);
      if (sets < bundleCount) bundleCount = sets;
    }

    if (!Number.isFinite(bundleCount) || bundleCount <= 0) continue;

    // Assign bundle quantities strictly to the needed units of each combo product
    const remainingNeeded = new Map<string, number>();
    for (const rule of combo.items) {
      const reqQty = Math.max(1, Math.floor(Number(rule.requiredQuantity) || 1));
      remainingNeeded.set(rule.productId, bundleCount * reqQty);
    }

    const lineBundleQuantities = lines.map(() => 0);
    const lineBundleSubtotals = lines.map(() => 0);
    let bundleItemsSubtotalVnd = 0;

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      const need = remainingNeeded.get(line.productId) || 0;
      if (need <= 0) continue;
      const lineQty = Math.max(0, Math.floor(Number(line.quantity) || 0));
      const take = Math.min(lineQty, need);
      if (take > 0) {
        const unitPrice = Math.max(0, Math.round(Number(line.unitPriceVnd) || 0));
        lineBundleQuantities[i] = take;
        lineBundleSubtotals[i] = take * unitPrice;
        bundleItemsSubtotalVnd += take * unitPrice;
        remainingNeeded.set(line.productId, need - take);
      }
    }

    const rawDiscount = perBundleDiscount * bundleCount;
    const effectiveDiscount = Math.min(rawDiscount, bundleItemsSubtotalVnd);
    if (effectiveDiscount <= 0) continue;

    const candidate: SubOrderComboEvaluation = {
      comboId: combo.id,
      titleVi: combo.titleVi || combo.id,
      titleEn: combo.titleEn || combo.titleVi || combo.id,
      bundleCount,
      perBundleDiscountVnd: perBundleDiscount,
      bundleItemsSubtotalVnd,
      comboDiscountVnd: effectiveDiscount,
      lineBundleQuantities,
      lineAllocations: allocateDiscountProportionally(lineBundleSubtotals, effectiveDiscount),
    };

    if (
      !best ||
      candidate.comboDiscountVnd > best.comboDiscountVnd ||
      (candidate.comboDiscountVnd === best.comboDiscountVnd &&
        candidate.comboId < best.comboId)
    ) {
      best = candidate;
    }
  }

  return best;
}

/**
 * Shared pure pricing engine for both Checkout Preview and PayPal Checkout Order Creation.
 *
 * Rules:
 * - Groups lines into sub-orders by shop_id (or fallback brand key).
 * - Evaluates best active same-shop combo per sub-order.
 * - Each sub-order applies ONLY Combo OR Voucher (never both, never double-subtracted).
 * - Shop-scoped voucher: compares voucher vs combo on that shop's sub-order (apply only if voucher > combo).
 * - Platform-wide voucher: for each sub-order computes benefit = voucherDiscount - comboDiscount;
 *   assigns voucher to the sub-order with highest positive benefit (tie-break: shop_id ascending).
 *   If no sub-order has positive benefit, voucher is NOT applied (voucherUsed = false).
 * - Computes exact integer VND totals, USD conversion, 5% platform fee, and net payout matching payout.helpers.ts.
 */
export function priceCheckoutCart(options: CartPricingOptions): CartPricingResult {
  const exchangeRateVnd =
    options.exchangeRateVnd && Number.isFinite(options.exchangeRateVnd) && options.exchangeRateVnd >= 1000
      ? Math.round(options.exchangeRateVnd)
      : DEFAULT_PAYPAL_VND_RATE;
  const platformFeeRate =
    options.platformFeeRate !== undefined && Number.isFinite(options.platformFeeRate)
      ? Number(options.platformFeeRate)
      : DEFAULT_PLATFORM_FEE_RATE;

  // Group lines into sub-orders preserving insertion order
  const groupMap = new Map<
    string,
    { shopKey: string; shopId: string | null; storeName: string; lines: PricingLineInput[] }
  >();

  for (let i = 0; i < options.lines.length; i++) {
    const raw = options.lines[i];
    const qty = Math.max(1, Math.floor(Number(raw.quantity) || 1));
    const unitPriceVnd = Math.max(0, Math.round(Number(raw.unitPriceVnd) || 0));
    const normalizedLine: PricingLineInput = {
      ...raw,
      lineKey: raw.lineKey || `line-${i}`,
      unitPriceVnd,
      quantity: qty,
    };

    const shopKey = normalizedLine.shopId
      ? `shop:${normalizedLine.shopId}`
      : `brand:${String(normalizedLine.storeName || 'FitVision Store').trim().toLowerCase()}`;

    const existing = groupMap.get(shopKey);
    if (existing) {
      existing.lines.push(normalizedLine);
    } else {
      groupMap.set(shopKey, {
        shopKey,
        shopId: normalizedLine.shopId || null,
        storeName: normalizedLine.storeName || 'FitVision Store',
        lines: [normalizedLine],
      });
    }
  }

  const groups = Array.from(groupMap.values());
  const groupDrafts = groups.map((g) => {
    const subtotalVnd = g.lines.reduce((sum, l) => sum + l.unitPriceVnd * l.quantity, 0);
    const bestCombo = evaluateBestComboForSubOrder(g.shopId, g.lines, options.combos);
    return {
      ...g,
      subtotalVnd,
      bestCombo,
      comboDiscountVnd: bestCombo ? bestCombo.comboDiscountVnd : 0,
    };
  });

  const cartSubtotalVnd = groupDrafts.reduce((sum, g) => sum + g.subtotalVnd, 0);

  // Resolve Voucher vs Combo competition
  let voucherWinnerIndex = -1;
  let voucherWinnerDiscountVnd = 0;
  const voucher = options.voucher || null;

  if (voucher && voucher.code) {
    const cleanCode = voucher.code.trim().toUpperCase();
    const effectiveMinOrder = Math.max(
      Math.round(Number(voucher.minOrderAmount || 0)),
      cleanCode === 'FITVISION50' ? 600_000 : 0
    );

    if (voucher.shopId) {
      // Shop-scoped voucher: evaluate only on matching shop sub-order
      const targetIdx = groupDrafts.findIndex(
        (g) =>
          (g.shopId && String(g.shopId) === String(voucher.shopId)) ||
          (voucher.shopName &&
            g.storeName.trim().toLowerCase() === voucher.shopName.trim().toLowerCase())
      );
      if (targetIdx >= 0) {
        const g = groupDrafts[targetIdx];
        if (effectiveMinOrder <= 0 || g.subtotalVnd >= effectiveMinOrder) {
          const vDiscount = calculateCouponDiscountLocal(
            g.subtotalVnd,
            voucher.discountType,
            Number(voucher.discountValue || 0),
            voucher.maxDiscountAmount
          );
          const benefit = vDiscount - g.comboDiscountVnd;
          if (benefit > 0) {
            voucherWinnerIndex = targetIdx;
            voucherWinnerDiscountVnd = vDiscount;
          }
        }
      }
    } else {
      // Platform-wide voucher: min_order checked against full cart subtotal;
      // benefit = voucherDiscount(subOrder) - comboDiscount(subOrder);
      // pick highest positive benefit, tie-break by shop_id ascending.
      if (effectiveMinOrder <= 0 || cartSubtotalVnd >= effectiveMinOrder) {
        let bestBenefit = 0;
        let bestTieKey = '';

        for (let i = 0; i < groupDrafts.length; i++) {
          const g = groupDrafts[i];
          const vDiscount = calculateCouponDiscountLocal(
            g.subtotalVnd,
            voucher.discountType,
            Number(voucher.discountValue || 0),
            voucher.maxDiscountAmount
          );
          const benefit = vDiscount - g.comboDiscountVnd;
          if (benefit <= 0) continue;

          const tieKey = String(g.shopId || g.storeName || '');
          if (
            voucherWinnerIndex < 0 ||
            benefit > bestBenefit ||
            (benefit === bestBenefit && tieKey < bestTieKey)
          ) {
            bestBenefit = benefit;
            bestTieKey = tieKey;
            voucherWinnerIndex = i;
            voucherWinnerDiscountVnd = vDiscount;
          }
        }
      }
    }
  }

  const voucherUsed = voucherWinnerIndex >= 0 && voucherWinnerDiscountVnd > 0;
  const cleanVoucherCode = voucherUsed && voucher ? voucher.code.trim().toUpperCase() : null;

  const subOrders: PricedSubOrderResult[] = groupDrafts.map((g, idx) => {
    const usesVoucher = voucherUsed && idx === voucherWinnerIndex;
    const usesCombo = !usesVoucher && Boolean(g.bestCombo) && g.comboDiscountVnd > 0;

    const discountSource: DiscountSource = usesVoucher
      ? 'VOUCHER'
      : usesCombo
        ? 'COMBO'
        : 'NONE';

    const comboDiscountAmount = usesCombo ? g.comboDiscountVnd : 0;
    const voucherDiscountAmount = usesVoucher ? voucherWinnerDiscountVnd : 0;
    const discountAmount = usesVoucher ? voucherDiscountAmount : comboDiscountAmount;
    const appliedComboId = usesCombo && g.bestCombo ? g.bestCombo.comboId : null;
    const appliedCouponCode = usesVoucher ? cleanVoucherCode : null;

    const shippingFeeVnd = computeSubOrderShippingFeeLocal(
      g.subtotalVnd,
      options.tierId,
      appliedCouponCode,
      usesVoucher,
      options.shippingPolicy
    );
    const totalAmountVnd = Math.max(0, g.subtotalVnd - discountAmount + shippingFeeVnd);
    const totalAmountUsd = convertVndToUsdLocal(totalAmountVnd, exchangeRateVnd);
    const platformFeeVnd = Math.round(totalAmountVnd * platformFeeRate);
    const netPayoutVnd = Math.max(0, totalAmountVnd - platformFeeVnd);
    const netPayoutUsd = netPayoutVnd > 0 ? convertVndToUsdLocal(netPayoutVnd, exchangeRateVnd) : 0;

    const lines: PricedLineResult[] = g.lines.map((line, lIdx) => {
      const lineSubtotalVnd = line.unitPriceVnd * line.quantity;
      const bundleQuantity = usesCombo && g.bestCombo ? g.bestCombo.lineBundleQuantities[lIdx] : 0;
      const comboDiscountVnd = usesCombo && g.bestCombo ? g.bestCombo.lineAllocations[lIdx] : 0;
      return {
        lineKey: line.lineKey || `line-${lIdx}`,
        productId: line.productId,
        shopId: line.shopId,
        variantId: line.variantId ?? null,
        sizeLabel: line.sizeLabel ?? null,
        unitPriceVnd: line.unitPriceVnd,
        quantity: line.quantity,
        lineSubtotalVnd,
        bundleQuantity,
        comboId: bundleQuantity > 0 ? appliedComboId : null,
        comboDiscountVnd,
        lineNetVnd: lineSubtotalVnd - comboDiscountVnd,
      };
    });

    return {
      shopKey: g.shopKey,
      shopId: g.shopId,
      storeName: g.storeName,
      subtotalVnd: g.subtotalVnd,
      discountSource,
      discountAmount,
      appliedComboId,
      appliedComboTitleVi: usesCombo && g.bestCombo ? g.bestCombo.titleVi : null,
      appliedComboTitleEn: usesCombo && g.bestCombo ? g.bestCombo.titleEn : null,
      comboBundleCount: usesCombo && g.bestCombo ? g.bestCombo.bundleCount : 0,
      comboDiscountAmount,
      appliedCouponCode,
      voucherDiscountAmount,
      shippingFeeVnd,
      totalAmountVnd,
      exchangeRateVnd,
      totalAmountUsd,
      platformFeeRate,
      platformFeeVnd,
      netPayoutVnd,
      netPayoutUsd,
      lines,
    };
  });

  const comboDiscountVnd = subOrders.reduce((s, o) => s + o.comboDiscountAmount, 0);
  const voucherDiscountVnd = subOrders.reduce((s, o) => s + o.voucherDiscountAmount, 0);
  const discountAmountVnd = subOrders.reduce((s, o) => s + o.discountAmount, 0);
  const shippingFeeVnd = subOrders.reduce((s, o) => s + o.shippingFeeVnd, 0);
  const totalAmountVnd = subOrders.reduce((s, o) => s + o.totalAmountVnd, 0);
  const totalAmountUsd =
    Math.round(subOrders.reduce((s, o) => s + o.totalAmountUsd, 0) * 100) / 100;

  const freeshipThresholdVnd = Math.max(
    0,
    Math.round(Number(options.shippingPolicy?.freeshipThresholdVnd ?? DEFAULT_FREESHIP_THRESHOLD_VND))
  );

  return {
    subtotalVnd: cartSubtotalVnd,
    comboDiscountVnd,
    voucherDiscountVnd,
    discountAmountVnd,
    shippingFeeVnd,
    freeshipThresholdVnd,
    totalAmountVnd,
    exchangeRateVnd,
    totalAmountUsd,
    voucherUsed,
    appliedCouponCode: cleanVoucherCode,
    voucherTargetShopKey: voucherUsed ? subOrders[voucherWinnerIndex].shopKey : null,
    subOrders,
  };
}
