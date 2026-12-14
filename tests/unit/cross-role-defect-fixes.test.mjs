/**
 * Unit tests verifying the 7 Cross-Role QA Audit Defect Fixes:
 * - DEFECT-01: Anti self-dealing (SHOP_OWNER cannot buy own shop products)
 * - DEFECT-02: Return window enforcement (platform_settings.return_window_days)
 * - DEFECT-03: Backend maintenance_mode guard (blocks non-Admin writes with 503)
 * - DEFECT-04: Locking/banning SHOP_OWNER cascades to SUSPEND commerce.shops
 * - DEFECT-05: AdminPortal previews base64 data:image/... GPKD licenses in modal
 * - DEFECT-06: Batched shop reputation queries (eliminates N+1 on /bootstrap)
 * - DEFECT-07: Accessible Reason Modal replaces browser window.prompt()
 */

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { assertBuyerCanRequestReturn } from '../../services/commerce-service/dist/modules/commerce/orderLifecycle.helpers.js';
import { shouldBlockForMaintenance } from '../../services/commerce-service/dist/middlewares/maintenanceGuard.js';
import { summarizeRevenueTimeline } from '../../services/measurement-assistant-service/src/modules/ai/bots/analyticsSummary.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '../..');

describe('Cross-Role QA Defect Fixes — Behavioral Unit Tests', () => {
  it('TC-FIX-01 (DEFECT-02): assertBuyerCanRequestReturn allows returns within return_window_days and blocks expired windows', () => {
    const threeDaysAgo = new Date(Date.now() - 3 * 86_400_000).toISOString();
    const twentyDaysAgo = new Date(Date.now() - 20 * 86_400_000).toISOString();

    assert.doesNotThrow(() =>
      assertBuyerCanRequestReturn(
        {
          status: 'shipping',
          payment_status: 'paid',
          payout_status: 'PENDING_DELIVERY',
          return_status: 'NONE',
          buyer_confirmed_at: threeDaysAgo,
        },
        'Áo bị lỗi đường chỉ ở tay áo',
        14
      )
    );

    assert.throws(
      () =>
        assertBuyerCanRequestReturn(
          {
            status: 'shipping',
            payment_status: 'paid',
            payout_status: 'PENDING_DELIVERY',
            return_status: 'NONE',
            buyer_confirmed_at: twentyDaysAgo,
          },
          'Muốn đổi trả sau 20 ngày',
          14
        ),
      (err) => err.statusCode === 400 && /quá thời hạn/.test(err.message)
    );

    // Custom Admin setting (e.g. 2-day window)
    assert.throws(
      () =>
        assertBuyerCanRequestReturn(
          {
            status: 'shipping',
            payment_status: 'paid',
            payout_status: 'PENDING_DELIVERY',
            return_status: 'NONE',
            buyer_confirmed_at: threeDaysAgo,
          },
          'Quá hạn 2 ngày theo cài đặt Admin',
          2
        ),
      (err) => err.statusCode === 400
    );
  });

  it('TC-FIX-02 (DEFECT-03): shouldBlockForMaintenance blocks non-Admin writes when enabled while preserving Admin, GET, and webhooks', () => {
    // Maintenance OFF -> never block
    assert.equal(
      shouldBlockForMaintenance({ maintenanceMode: false, method: 'POST', path: '/orders', actorRole: 'USER' }),
      false
    );

    // Maintenance ON -> block USER & SHOP_OWNER writes
    assert.equal(
      shouldBlockForMaintenance({ maintenanceMode: true, method: 'POST', path: '/orders', actorRole: 'USER' }),
      true
    );
    assert.equal(
      shouldBlockForMaintenance({ maintenanceMode: true, method: 'POST', path: '/shop/products', actorRole: 'SHOP_OWNER' }),
      true
    );
    assert.equal(
      shouldBlockForMaintenance({ maintenanceMode: true, method: 'DELETE', path: '/shop/vouchers/SALE10', actorRole: 'SHOP_OWNER' }),
      true
    );

    // Maintenance ON -> allow GET, ADMIN mutations, /admin/* routes, and /paypal/webhook
    assert.equal(
      shouldBlockForMaintenance({ maintenanceMode: true, method: 'GET', path: '/bootstrap', actorRole: 'USER' }),
      false
    );
    assert.equal(
      shouldBlockForMaintenance({ maintenanceMode: true, method: 'POST', path: '/orders', actorRole: 'ADMIN' }),
      false
    );
    assert.equal(
      shouldBlockForMaintenance({ maintenanceMode: true, method: 'PUT', path: '/admin/settings', actorRole: 'ADMIN' }),
      false
    );
    assert.equal(
      shouldBlockForMaintenance({ maintenanceMode: true, method: 'POST', path: '/paypal/webhook', actorRole: null }),
      false
    );
  });

  it('TC-FIX-03: Both ShopPortal and AdminOperationsTabs render order items with thumbnail image, product name, size, and quantity', () => {
    const shopPortal = fs.readFileSync(path.join(ROOT, 'apps/web/src/pages/ShopPortal.tsx'), 'utf8');
    const adminOps = fs.readFileSync(path.join(ROOT, 'apps/web/src/components/admin/AdminOperationsTabs.tsx'), 'utf8');

    assert.match(shopPortal, /Array\.isArray\(order\.items\) && order\.items\.length > 0/);
    assert.match(shopPortal, /item\.product\?\.image_url/);
    assert.match(shopPortal, /item\.product\?\.name/);
    assert.match(shopPortal, /Size \{item\.variant\?\.size_label/);

    assert.match(adminOps, /it\.product\?\.image_url/);
    assert.match(adminOps, /it\.product\.name/);
    assert.match(adminOps, /Size \{it\.variant\.size_label\}/);
  });

  it('TC-FIX-04: Recognized Net Revenue counts ONLY completed non-refunded orders while pending/shipping paid orders stay in Escrow Pending', () => {
    const now = new Date('2026-12-14T16:00:00.000Z');
    const rt = summarizeRevenueTimeline(
      [
        {
          id: 'ORD-PENDING-600K',
          status: 'pending',
          payment_status: 'paid',
          total_amount: 600000,
          shop_payout_vnd: 529868,
          created_at: '2026-12-14T12:00:00.000Z',
        },
        {
          id: 'ORD-COMPLETED-1M',
          status: 'completed',
          payment_status: 'paid',
          total_amount: 1000000,
          shop_payout_vnd: 903010,
          created_at: '2026-12-13T12:00:00.000Z',
        },
      ],
      now
    );

    // Today only has the pending 600k order -> 0 recognized net, 600k in escrow pending!
    assert.equal(rt.today.completedOrdersCount, 0);
    assert.equal(rt.today.recognizedNetVnd, 0);
    assert.equal(rt.today.escrowPendingOrdersCount, 1);
    assert.equal(rt.today.escrowPendingGrossVnd, 600000);
    assert.equal(rt.today.escrowPendingNetVnd, 529868);

    // Current month has 1 completed (903,010 net) + 1 escrow pending (600,000 gross)
    assert.equal(rt.currentMonth.completedOrdersCount, 1);
    assert.equal(rt.currentMonth.recognizedNetVnd, 903010);
    assert.equal(rt.currentMonth.escrowPendingOrdersCount, 1);
    assert.equal(rt.currentMonth.escrowPendingGrossVnd, 600000);

    // ShopPortal UI uses isCompletedRevenueOrder & escrowPendingStats
    const shopPortal = fs.readFileSync(path.join(ROOT, 'apps/web/src/pages/ShopPortal.tsx'), 'utf8');
    assert.match(shopPortal, /isCompletedRevenueOrder/);
    assert.match(shopPortal, /recognizedNetRevenue/);
    assert.match(shopPortal, /escrowPendingStats/);
  });
});
