import test from 'node:test';
import assert from 'node:assert/strict';

import {
  buildTransactionalEmail,
  escapeHtml,
} from '../../services/auth-service/src/services/transactionalEmailTemplates.ts';

test('escapeHtml neutralizes HTML and script injection', () => {
  const raw = `<script>alert("xss")</script> & 'test'`;
  const escaped = escapeHtml(raw);
  assert.equal(escaped.includes('<script>'), false);
  assert.equal(escaped.includes('&lt;script&gt;'), true);
  assert.equal(escaped.includes('&quot;xss&quot;'), true);
  assert.equal(escaped.includes('&#39;test&#39;'), true);
});

test('ORDER_PAID_CUSTOMER renders itemized PayPal receipt safely', () => {
  const res = buildTransactionalEmail('ORDER_PAID_CUSTOMER', 'Lê Văn Thắng', {
    orderId: 'FV3D-88888',
    shopName: 'Sartoria Milan',
    items: [
      {
        name: 'Áo Sơ Mi Oxford <b>VIP</b>',
        size: 'L',
        color: 'Trắng',
        quantity: 2,
        unitPriceVnd: 590000,
      },
    ],
    subtotalVnd: 1180000,
    shippingFeeVnd: 0,
    discountVnd: 100000,
    totalVnd: 1080000,
    paidAmountUsd: 42.52,
    recipientName: 'Lê Văn Thắng',
    recipientPhone: '0901234567',
    shippingAddress: '123 Nguyễn Văn Linh, Đà Nẵng',
  });

  assert.match(res.subject, /FV3D-88888/);
  assert.match(res.html, /Sartoria Milan/);
  assert.match(res.html, /42\.52 USD/);
  assert.match(res.html, /&lt;b&gt;VIP&lt;\/b&gt;/);
  assert.equal(res.html.includes('<b>VIP</b>'), false);
});

test('ORDER_PAID_SHOP, ORDER_STATUS_UPDATED, ORDER_REFUNDED, SHOP_REVIEWED, SHOP_PAYOUT_DISBURSED render cleanly', () => {
  const shopNew = buildTransactionalEmail('ORDER_PAID_SHOP', 'Chủ Shop Milan', {
    orderId: 'FV3D-12345',
    shopName: 'Sartoria Milan',
    customerName: 'Nguyễn Văn A',
    items: [{ name: 'Quần Tây Ý', size: 'M', quantity: 1, unitPriceVnd: 765000 }],
    totalVnd: 765000,
  });
  assert.match(shopNew.subject, /FV3D-12345/);
  assert.match(shopNew.html, /\/shop/);

  const shipping = buildTransactionalEmail('ORDER_STATUS_UPDATED', 'Nguyễn Văn A', {
    orderId: 'FV3D-12345',
    status: 'shipping',
    shopName: 'Sartoria Milan',
    shippingCarrier: 'GHN Express',
    trackingCode: 'GHN99887766',
    totalVnd: 765000,
  });
  assert.match(shipping.subject, /đang trên đường giao/i);
  assert.match(shipping.html, /GHN Express/);
  assert.match(shipping.html, /GHN99887766/);

  const refunded = buildTransactionalEmail('ORDER_REFUNDED', 'Nguyễn Văn A', {
    orderId: 'FV3D-12345',
    shopName: 'Sartoria Milan',
    refundAmountVnd: 765000,
    refundAmountUsd: 30.12,
    paypalRefundId: 'REFUND-PP-01',
  });
  assert.match(refunded.subject, /Hoàn tiền thành công/);
  assert.match(refunded.html, /REFUND-PP-01/);

  const shopApproved = buildTransactionalEmail('SHOP_REVIEWED', 'Chủ Shop', {
    shopName: 'Nordic Thread',
    decision: 'APPROVED',
  });
  assert.match(shopApproved.subject, /phê duyệt/i);

  const shopRejected = buildTransactionalEmail('SHOP_REVIEWED', 'Chủ Shop', {
    shopName: 'Nordic Thread',
    decision: 'REJECTED',
    reason: 'Thiếu ảnh GPKD <img src=x onerror=alert(1)>',
  });
  assert.match(shopRejected.subject, /cần bổ sung/i);
  assert.equal(shopRejected.html.includes('<img src=x'), false);

  const payout = buildTransactionalEmail('SHOP_PAYOUT_DISBURSED', 'Chủ Shop', {
    shopName: 'Sartoria Milan',
    batchId: 'BATCH-001',
    status: 'SUCCESS',
    orderCount: 3,
    receiverEmail: 'shop1.milan@fitvision3d.com',
    netAmountVnd: 1900000,
    netAmountUsd: 74.8,
  });
  assert.match(payout.subject, /giải ngân/i);
  assert.match(payout.html, /BATCH-001/);
  assert.match(payout.html, /74\.80 USD/);
});
