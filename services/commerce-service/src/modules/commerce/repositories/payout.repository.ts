import crypto from 'crypto';
import { pool, query } from '../../../config/database.js';
import { env } from '../../../config/env.js';
import { ensureCommerceTablesAndSeed } from '../commerce.bootstrap.js';
import { PayPalApiError, paypalService } from '../paypal.service.js';
import { AppError } from '@fitvision3d/service-kit';
import { ErrorCode } from '@fitvision3d/service-kit';
import {
  computeOrderPayoutBreakdown,
  evaluateOrderPayoutEligibility,
  resolvePayPalPayoutItemOutcome,
} from './commerce.shared.js';
import { shopRepository } from './shop.repository.js';
import { settingsCatalogRepository } from './settingsCatalog.repository.js';

async function getDynamicPayPalPolicy() {
  const settings = await settingsCatalogRepository.getSettings().catch(() => null);
  return {
    vndRate: settings?.paypal_vnd_rate ? Number(settings.paypal_vnd_rate) : env.PAYPAL_VND_RATE,
    platformFeeRate:
      settings?.paypal_platform_fee_rate !== undefined && settings?.paypal_platform_fee_rate !== null
        ? Number(settings.paypal_platform_fee_rate)
        : env.PAYPAL_PLATFORM_FEE_RATE,
    holdDays:
      settings?.paypal_hold_days !== undefined && settings?.paypal_hold_days !== null
        ? Number(settings.paypal_hold_days)
        : env.PAYPAL_HOLD_DAYS,
  };
}

export const payoutRepository = {
  async getShopPayoutLedger(userId: string) {
    await ensureCommerceTablesAndSeed();
    const shop = await shopRepository.ensureShopForUser(userId);
    if (!shop) {
      throw new AppError(404, ErrorCode.RESOURCE_NOT_FOUND, 'Không tìm thấy hồ sơ Shop.');
    }

    const [orders, payouts] = await Promise.all([
      query<any>(
        `SELECT id, customer_name, items, subtotal, shipping_fee, discount_amount, total_amount,
                payment_status, status, store_name, shop_id,
                paypal_order_id, paypal_capture_id, exchange_rate_vnd,
                paid_amount_usd::float, paypal_fee_usd::float, platform_fee_rate::float,
                completed_at, payout_status, created_at, updated_at
         FROM orders
         WHERE (shop_id = $1 OR LOWER(COALESCE(store_name, '')) = LOWER($2))
           AND payment_status = 'paid'
           AND status <> 'cancelled'
         ORDER BY created_at DESC`,
        [shop.id, shop.shop_name]
      ),
      query<any>(
        `SELECT * FROM shop_payouts WHERE shop_id = $1 ORDER BY created_at DESC LIMIT 50`,
        [shop.id]
      ),
    ]);

    let readyVnd = 0;
    let readyUsd = 0;
    let processingVnd = 0;
    let escrowHoldVnd = 0;
    let paidOutVnd = 0;
    let totalPlatformFeeVnd = 0;
    let totalPaypalFeeVnd = 0;

    const ppPolicy = await getDynamicPayPalPolicy();
    const orderLedgers = orders.map((ord) => {
      const bd = computeOrderPayoutBreakdown(ord, ppPolicy.vndRate, ppPolicy.platformFeeRate);
      const elig = evaluateOrderPayoutEligibility(ord, shop, ppPolicy.holdDays);
      totalPlatformFeeVnd += bd.platformFeeVnd;
      totalPaypalFeeVnd += bd.paypalFeeVnd;

      if (ord.payout_status === 'PAID_OUT') {
        paidOutVnd += bd.netPayoutVnd;
      } else if (ord.payout_status === 'PROCESSING') {
        processingVnd += bd.netPayoutVnd;
      } else if (elig.eligible) {
        readyVnd += bd.netPayoutVnd;
        readyUsd = Math.round((readyUsd + bd.netPayoutUsd) * 100) / 100;
      } else {
        escrowHoldVnd += bd.netPayoutVnd;
      }

      return {
        ...bd,
        orderStatus: ord.status,
        payoutStatus: ord.payout_status,
        paypalCaptureId: ord.paypal_capture_id,
        completedAt: ord.completed_at,
        eligibleForPayout: elig.eligible,
        ineligibleReason: elig.reason,
        eligibleAt: elig.eligibleAt,
        itemsCount: Array.isArray(ord.items)
          ? ord.items.reduce((s: number, it: any) => s + Number(it?.quantity || 1), 0)
          : 0,
        itemsSummary: Array.isArray(ord.items)
          ? ord.items.map((it: any) => ({
              name: it?.product?.name || 'Sản phẩm',
              size: it?.variant?.size_label || 'M',
              qty: Number(it?.quantity || 1),
              unitPriceVnd: Number(it?.product?.sale_price ?? it?.product?.price ?? 0),
            }))
          : [],
        createdAt: ord.created_at,
      };
    });

    return {
      shop: {
        id: shop.id,
        shopName: shop.shop_name,
        status: shop.status,
        paypalPayoutEmail: shop.paypal_payout_email || null,
      },
      policy: {
        exchangeRateVnd: ppPolicy.vndRate,
        platformFeeRate: ppPolicy.platformFeeRate,
        holdDays: ppPolicy.holdDays,
        mode: env.PAYPAL_MODE,
      },
      summary: {
        readyVnd,
        readyUsd,
        processingVnd,
        escrowHoldVnd,
        paidOutVnd,
        totalPlatformFeeVnd,
        totalPaypalFeeVnd,
      },
      orderLedgers,
      payoutBatches: payouts,
    };
  },

  async getAdminPayoutOverview() {
    await ensureCommerceTablesAndSeed();
    const [shops, orders, payoutHistory] = await Promise.all([
      query<any>(
        `SELECT id, owner_id, shop_name, brand_slug, status, paypal_payout_email, is_mall
         FROM shops
         ORDER BY created_at DESC`
      ),
      query<any>(
        `SELECT id, customer_name, items, total_amount, payment_method, payment_status, status, store_name, shop_id,
                paypal_capture_id, exchange_rate_vnd, paid_amount_usd::float, paypal_fee_usd::float,
                platform_fee_rate::float, completed_at, payout_status, created_at, updated_at
         FROM orders
         WHERE payment_status = 'paid' AND status <> 'cancelled'
         ORDER BY created_at DESC`
      ),
      query<any>(`SELECT * FROM shop_payouts ORDER BY created_at DESC LIMIT 80`),
    ]);

    const shopBuckets = new Map<
      string,
      {
        shop: any;
        readyOrders: any[];
        processingOrders: any[];
        holdingOrders: any[];
        paidOutOrders: any[];
        readyNetVnd: number;
        readyNetUsd: number;
        processingNetVnd: number;
        holdingNetVnd: number;
        paidOutNetVnd: number;
        platformCommissionVnd: number;
        paypalFeeVnd: number;
      }
    >();

    const adminPpPolicy = await getDynamicPayPalPolicy();
    for (const s of shops) {
      shopBuckets.set(String(s.id), {
        shop: s,
        readyOrders: [],
        processingOrders: [],
        holdingOrders: [],
        paidOutOrders: [],
        readyNetVnd: 0,
        readyNetUsd: 0,
        processingNetVnd: 0,
        holdingNetVnd: 0,
        paidOutNetVnd: 0,
        platformCommissionVnd: 0,
        paypalFeeVnd: 0,
      });
    }

    let totalEscrowHoldVnd = 0;
    let totalProcessingVnd = 0;
    let totalReadyDisburseVnd = 0;
    let totalPlatformCommissionVnd = 0;
    let totalPayPalFeeVnd = 0;
    let totalPaidOutVnd = 0;

    for (const ord of orders) {
      const matchedShop =
        shops.find((s) => s.id && ord.shop_id && String(s.id) === String(ord.shop_id)) ||
        shops.find(
          (s) =>
            String(s.shop_name || '').trim().toLowerCase() ===
            String(ord.store_name || '').trim().toLowerCase()
        ) ||
        null;

      if (!matchedShop) continue;
      const bucket = shopBuckets.get(String(matchedShop.id))!;
      const bd = computeOrderPayoutBreakdown(ord, adminPpPolicy.vndRate, adminPpPolicy.platformFeeRate);
      const elig = evaluateOrderPayoutEligibility(ord, matchedShop, adminPpPolicy.holdDays);

      bucket.platformCommissionVnd += bd.platformFeeVnd;
      bucket.paypalFeeVnd += bd.paypalFeeVnd;
      totalPlatformCommissionVnd += bd.platformFeeVnd;
      totalPayPalFeeVnd += bd.paypalFeeVnd;

      if (ord.payout_status === 'PAID_OUT') {
        bucket.paidOutOrders.push({ ...bd, orderStatus: ord.status });
        bucket.paidOutNetVnd += bd.netPayoutVnd;
        totalPaidOutVnd += bd.netPayoutVnd;
      } else if (ord.payout_status === 'PROCESSING') {
        bucket.processingOrders.push({ ...bd, orderStatus: ord.status });
        bucket.processingNetVnd += bd.netPayoutVnd;
        totalProcessingVnd += bd.netPayoutVnd;
      } else if (elig.eligible) {
        bucket.readyOrders.push({ ...bd, orderStatus: ord.status, completedAt: ord.completed_at });
        bucket.readyNetVnd += bd.netPayoutVnd;
        bucket.readyNetUsd = Math.round((bucket.readyNetUsd + bd.netPayoutUsd) * 100) / 100;
        totalReadyDisburseVnd += bd.netPayoutVnd;
      } else {
        bucket.holdingOrders.push({
          ...bd,
          orderStatus: ord.status,
          ineligibleReason: elig.reason,
          eligibleAt: elig.eligibleAt,
        });
        bucket.holdingNetVnd += bd.netPayoutVnd;
        totalEscrowHoldVnd += bd.netPayoutVnd;
      }
    }

    return {
      policy: paypalService.getPublicConfig(adminPpPolicy),
      summary: {
        totalEscrowHoldVnd,
        totalProcessingVnd,
        totalReadyDisburseVnd,
        totalPlatformCommissionVnd,
        totalPayPalFeeVnd,
        totalPaidOutVnd,
      },
      shops: Array.from(shopBuckets.values()),
      payoutHistory,
    };
  },

  async disburseShopPayouts(shopIds: string[] | undefined, adminUserId: string) {
    await ensureCommerceTablesAndSeed();
    const overview = await payoutRepository.getAdminPayoutOverview();
    const targetBuckets = overview.shops.filter(
      (b) =>
        b.readyOrders.length > 0 &&
        b.readyNetUsd > 0 &&
        (!Array.isArray(shopIds) || shopIds.length === 0 || shopIds.includes(String(b.shop.id)))
    );

    if (targetBuckets.length === 0) {
      throw new AppError(
        400,
        ErrorCode.VALIDATION_FAILED,
        'Không có Shop nào đủ cả 4 điều kiện giải ngân (Paid + Completed + Approved + Có Email PayPal + Hết thời hạn giữ tiền).'
      );
    }

    const senderBatchId = `FV3DBATCH-${Date.now()}`;
    const batchItems = targetBuckets.map((b) => {
      const usdAmount = Number(b.readyNetUsd.toFixed(2));
      const grossVnd = b.readyOrders.reduce((s, o) => s + o.grossVnd, 0);
      const paypalFeeVnd = b.readyOrders.reduce((s, o) => s + o.paypalFeeVnd, 0);
      const platformFeeVnd = b.readyOrders.reduce((s, o) => s + o.platformFeeVnd, 0);
      const orderIds = b.readyOrders.map((o) => o.orderId);
      const payoutRowId = crypto.randomUUID();
      return {
        payoutRowId,
        bucket: b,
        usdAmount,
        grossVnd,
        paypalFeeVnd,
        platformFeeVnd,
        orderIds,
        item: {
          senderItemId: payoutRowId,
          receiverEmail: String(b.shop.paypal_payout_email || '').trim(),
          amountUsd: usdAmount,
          note: `Giải ngân FitVision 3D cho ${b.shop.shop_name} (${b.readyOrders.length} đơn)`,
        },
      };
    });

    const allOrderIds = batchItems.flatMap((x) => x.orderIds);
    const disbursePpPolicy = await getDynamicPayPalPolicy();
    const lockedEntries: Array<{ entry: (typeof batchItems)[number]; payoutRow: any }> = [];

    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const lockRes = await client.query(
        `SELECT id, payment_method, payment_status, status, payout_status, paypal_capture_id
         FROM orders
         WHERE id = ANY($1::varchar[])
         FOR UPDATE`,
        [allOrderIds]
      );
      const allEligible =
        lockRes.rows.length === allOrderIds.length &&
        lockRes.rows.every((row: any) => {
          const isPayPal = String(row.payment_method || 'paypal').toLowerCase() === 'paypal';
          const hasCapture = !isPayPal || Boolean(String(row.paypal_capture_id || '').trim());
          return (
            hasCapture &&
            row.payment_status === 'paid' &&
            row.status === 'completed' &&
            row.payout_status === 'READY_FOR_PAYOUT'
          );
        });
      if (!allEligible) {
        throw new AppError(
          409,
          ErrorCode.VALIDATION_FAILED,
          'Một số đơn hàng đã được xử lý, thiếu PayPal Capture ID hợp lệ, hoặc đang trong tiến trình giải ngân PayPal.'
        );
      }

      await client.query(
        `UPDATE orders SET payout_status = 'PROCESSING', updated_at = NOW() WHERE id = ANY($1::varchar[])`,
        [allOrderIds]
      );

      for (const entry of batchItems) {
        const b = entry.bucket;
        const insRes = await client.query(
          `INSERT INTO shop_payouts (
             id, shop_id, shop_name, recipient_paypal_email, order_ids,
             exchange_rate_vnd, platform_fee_rate,
             gross_vnd, paypal_fee_vnd, platform_fee_vnd, net_payout_vnd, net_payout_usd,
             sender_item_id, paypal_payout_batch_id, paypal_payout_item_id, status, note, raw_response, created_by, paid_at
           ) VALUES (
             $1::uuid, $2::uuid, $3, $4, $5::jsonb,
             $6, $7,
             $8, $9, $10, $11, $12,
             $13::varchar, NULL, NULL, 'PROCESSING'::varchar, $14, $15::jsonb, $16::uuid, NULL
           )
           RETURNING *`,
          [
            entry.payoutRowId,
            b.shop.id,
            b.shop.shop_name,
            entry.item.receiverEmail,
            JSON.stringify(entry.orderIds),
            disbursePpPolicy.vndRate,
            disbursePpPolicy.platformFeeRate,
            entry.grossVnd,
            entry.paypalFeeVnd,
            entry.platformFeeVnd,
            b.readyNetVnd,
            entry.usdAmount,
            entry.item.senderItemId,
            entry.item.note,
            JSON.stringify({ senderBatchId, phase: 'LOCKED_PROCESSING' }),
            adminUserId !== 'system' ? adminUserId : null,
          ]
        );
        lockedEntries.push({ entry, payoutRow: insRes.rows[0] });
      }
      await client.query('COMMIT');
    } catch (lockErr) {
      await client.query('ROLLBACK').catch(() => undefined);
      throw lockErr;
    } finally {
      client.release();
    }

    let paypalRes: Awaited<ReturnType<typeof paypalService.createBatchPayout>>;
    try {
      paypalRes = await paypalService.createBatchPayout({
        senderBatchId,
        emailSubject: 'FitVision 3D - Giải ngân doanh thu gian hàng',
        emailMessage: 'Sàn FitVision 3D đã giải ngân doanh thu đơn hàng hoàn tất về ví PayPal của Shop.',
        items: batchItems.map((x) => x.item),
      });
    } catch (apiErr: any) {
      const errMsg = String(apiErr?.message || 'PayPal Payouts API error').slice(0, 500);
      const isDefinitiveClientRejection =
        apiErr instanceof PayPalApiError &&
        apiErr.httpStatus >= 400 &&
        apiErr.httpStatus < 500 &&
        apiErr.httpStatus !== 408 &&
        apiErr.httpStatus !== 429;

      if (isDefinitiveClientRejection) {
        for (const { entry, payoutRow } of lockedEntries) {
          await query(
            `UPDATE shop_payouts
             SET status = 'FAILED'::varchar, note = $2, raw_response = $3::jsonb
             WHERE id = $1`,
            [payoutRow.id, errMsg, JSON.stringify({ senderBatchId, error: errMsg })]
          );
          await query(
            `UPDATE orders SET payout_status = 'READY_FOR_PAYOUT', updated_at = NOW() WHERE id = ANY($1::varchar[])`,
            [entry.orderIds]
          );
        }
        throw apiErr;
      }

      for (const { payoutRow } of lockedEntries) {
        await query(
          `UPDATE shop_payouts
           SET note = CONCAT(COALESCE(note, ''), ' | [UNCERTAIN_TIMEOUT] ', $2),
               raw_response = $3::jsonb
           WHERE id = $1`,
          [payoutRow.id, errMsg, JSON.stringify({ senderBatchId, uncertainTimeoutError: errMsg })]
        );
      }
      throw new AppError(
        502,
        ErrorCode.VALIDATION_FAILED,
        'Kết nối PayPal bị gián đoạn khi gửi lệnh giải ngân. Hệ thống giữ nguyên khóa PROCESSING để chống chuyển tiền 2 lần — hãy kiểm tra PayPal Dashboard và bấm Đồng Bộ.'
      );
    }

    const updatedPayouts: any[] = [];
    for (const { entry, payoutRow } of lockedEntries) {
      const matchedPpItem = paypalRes.items.find(
        (pi) =>
          (pi.senderItemId && pi.senderItemId === entry.item.senderItemId) ||
          String(pi.receiver || '').toLowerCase() === entry.item.receiverEmail.toLowerCase()
      );
      const outcome = resolvePayPalPayoutItemOutcome(
        matchedPpItem?.transactionStatus,
        matchedPpItem ? null : paypalRes.batchStatus,
        matchedPpItem?.itemError
      );

      const updRows = await query(
        `UPDATE shop_payouts
         SET paypal_payout_batch_id = $2,
             paypal_payout_item_id = COALESCE($3, paypal_payout_item_id),
             status = $4::varchar,
             note = $5,
             raw_response = $6::jsonb,
             paid_at = CASE WHEN $4::varchar = 'SUCCESS' THEN COALESCE(paid_at, NOW()) ELSE NULL END
         WHERE id = $1
         RETURNING *`,
        [
          payoutRow.id,
          paypalRes.batchId,
          matchedPpItem?.payoutItemId || null,
          outcome.status,
          outcome.failureReason || entry.item.note,
          JSON.stringify(paypalRes.raw),
        ]
      );
      updatedPayouts.push(updRows[0]);

      await query(
        `UPDATE orders SET payout_status = $2::varchar, updated_at = NOW() WHERE id = ANY($1::varchar[])`,
        [entry.orderIds, outcome.orderPayoutStatus]
      );
    }

    return {
      batchId: paypalRes.batchId,
      batchStatus: paypalRes.batchStatus,
      payouts: updatedPayouts,
    };
  },

  async syncAdminPayoutStatus(
    payoutId: string,
    options?: { paypalPayoutBatchId?: string; markFailedIfNotFoundOnPayPal?: boolean }
  ) {
    await ensureCommerceTablesAndSeed();
    const rows = await query<any>(`SELECT * FROM shop_payouts WHERE id = $1 LIMIT 1`, [payoutId]);
    const payout = rows[0];
    if (!payout) {
      throw new AppError(404, ErrorCode.RESOURCE_NOT_FOUND, 'Không tìm thấy đợt giải ngân PayPal.');
    }

    const providedBatchId = String(options?.paypalPayoutBatchId || '').trim();
    const effectiveBatchId = String(payout.paypal_payout_batch_id || providedBatchId).trim();

    // Recovery path when createBatchPayout timed out before PayPal Batch ID was saved
    if (!effectiveBatchId) {
      if (options?.markFailedIfNotFoundOnPayPal) {
        const client = await pool.connect();
        try {
          await client.query('BEGIN');
          const lockRes = await client.query<any>(
            `SELECT * FROM shop_payouts WHERE id = $1 FOR UPDATE`,
            [payoutId]
          );
          const lockedPayout = lockRes.rows[0];
          if (!lockedPayout) {
            throw new AppError(404, ErrorCode.RESOURCE_NOT_FOUND, 'Không tìm thấy đợt giải ngân PayPal.');
          }
          if (lockedPayout.status !== 'PROCESSING') {
            throw new AppError(
              409,
              ErrorCode.VALIDATION_FAILED,
              `Đợt giải ngân đang ở trạng thái ${lockedPayout.status}, không thể đánh dấu thất bại.`
            );
          }
          const updFailed = await client.query(
            `UPDATE shop_payouts
             SET status = 'FAILED'::varchar,
                 note = CONCAT(COALESCE(note, ''), ' | [ADMIN_RECOVERY] Đã xác nhận chưa có giao dịch trên PayPal.')
             WHERE id = $1 AND status = 'PROCESSING'
             RETURNING *`,
            [payoutId]
          );
          const orderIds = Array.isArray(lockedPayout.order_ids)
            ? lockedPayout.order_ids.map(String)
            : [];
          if (orderIds.length > 0) {
            await client.query(
              `UPDATE orders SET payout_status = 'READY_FOR_PAYOUT', updated_at = NOW()
               WHERE id = ANY($1::varchar[]) AND payout_status = 'PROCESSING'`,
              [orderIds]
            );
          }
          await client.query('COMMIT');
          return updFailed.rows[0];
        } catch (err) {
          await client.query('ROLLBACK');
          throw err;
        } finally {
          client.release();
        }
      }
      throw new AppError(
        409,
        ErrorCode.VALIDATION_FAILED,
        'Đợt giải ngân này bị gián đoạn trước khi nhận PayPal Batch ID. Hãy kiểm tra PayPal Dashboard và nhập Batch ID để đồng bộ, hoặc xác nhận đánh dấu FAILED để giải ngân lại.'
      );
    }

    const pp = await paypalService.getBatchPayoutStatus(effectiveBatchId);
    const matchedItem = pp.items.find(
      (it) =>
        (payout.sender_item_id && it.senderItemId === payout.sender_item_id) ||
        (payout.paypal_payout_item_id && it.payoutItemId === payout.paypal_payout_item_id) ||
        String(it.receiver || '').toLowerCase() ===
          String(payout.recipient_paypal_email || '').toLowerCase()
    );
    const outcome = resolvePayPalPayoutItemOutcome(
      matchedItem?.transactionStatus,
      matchedItem ? null : pp.batchStatus,
      matchedItem?.itemError
    );

    const upd = await query(
      `UPDATE shop_payouts
       SET status = $2::varchar,
           paypal_payout_batch_id = COALESCE(NULLIF($6, ''), paypal_payout_batch_id),
           paypal_payout_item_id = COALESCE($3, paypal_payout_item_id),
           note = CASE WHEN $5::text IS NOT NULL THEN $5 ELSE note END,
           paid_at = CASE WHEN $2::varchar = 'SUCCESS' THEN COALESCE(paid_at, NOW()) ELSE NULL END,
           raw_response = $4::jsonb
       WHERE id = $1
       RETURNING *`,
      [
        payoutId,
        outcome.status,
        matchedItem?.payoutItemId || null,
        JSON.stringify(pp.raw),
        outcome.failureReason,
        effectiveBatchId,
      ]
    );

    const orderIds = Array.isArray(payout.order_ids) ? payout.order_ids.map(String) : [];
    if (orderIds.length > 0) {
      await query(
        `UPDATE orders SET payout_status = $2::varchar, updated_at = NOW() WHERE id = ANY($1::varchar[])`,
        [orderIds, outcome.orderPayoutStatus]
      );
    }

    return upd[0];
  },
};

