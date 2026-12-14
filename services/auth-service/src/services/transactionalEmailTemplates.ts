export type TransactionalEmailEventType =
  | 'ORDER_PAID_CUSTOMER'
  | 'ORDER_PAID_SHOP'
  | 'ORDER_STATUS_UPDATED'
  | 'ORDER_REFUNDED'
  | 'SHOP_REVIEWED'
  | 'SHOP_PAYOUT_DISBURSED';

export interface TransactionalEmailItem {
  name: string;
  size?: string;
  color?: string;
  quantity: number;
  unitPriceVnd: number;
}

export interface RenderedTransactionalEmail {
  subject: string;
  html: string;
}

export function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function formatVnd(amount: unknown): string {
  const num = Math.round(Number(amount) || 0);
  return `${num.toLocaleString('vi-VN')} ₫`;
}

export function formatUsd(amount: unknown): string {
  const num = Number(amount);
  if (!Number.isFinite(num) || num <= 0) return '';
  return `$${num.toFixed(2)} USD`;
}

function renderShell(options: {
  badge: string;
  accentColor: string;
  subtitle: string;
  title: string;
  bodyHtml: string;
}): string {
  const { badge, accentColor, subtitle, title, bodyHtml } = options;
  return `
    <div style="font-family: 'Segoe UI', Arial, sans-serif; max-width: 620px; margin: 0 auto; background: #0A0F12; color: #FFFFFF; border-radius: 16px; overflow: hidden; border: 1px solid rgba(255,255,255,0.12);">
      <div style="padding: 24px 30px; background: linear-gradient(135deg, rgba(79, 209, 197, 0.16) 0%, rgba(10, 15, 18, 0) 100%); border-bottom: 1px solid rgba(255,255,255,0.12);">
        <div style="display: inline-block; padding: 3px 10px; border-radius: 999px; background: rgba(255,255,255,0.08); border: 1px solid ${accentColor}; color: ${accentColor}; font-size: 11px; font-weight: 700; letter-spacing: 0.04em; text-transform: uppercase; margin-bottom: 10px;">
          ${escapeHtml(badge)}
        </div>
        <h1 style="margin: 0; font-size: 22px; color: #FFFFFF; letter-spacing: -0.02em;">
          FitVision <span style="color: ${accentColor};">3D</span>
        </h1>
        <p style="margin: 4px 0 0 0; font-size: 12px; color: #94A3B8;">${escapeHtml(subtitle)}</p>
      </div>
      <div style="padding: 28px 30px;">
        <h2 style="font-size: 18px; color: #FFFFFF; margin: 0 0 14px 0;">${escapeHtml(title)}</h2>
        ${bodyHtml}
      </div>
      <div style="padding: 18px 30px; background: #070B0E; border-top: 1px solid rgba(255,255,255,0.08); font-size: 11px; color: #64748B; text-align: center;">
        © 2026 FitVision 3D · Chuẩn nhân trắc học ISO 8559-1 · Bảo mật Zero-Photo Retention<br/>
        Email tự động từ hệ thống FitVision 3D (fitvision.id.vn) — vui lòng không trả lời trực tiếp email này.
      </div>
    </div>
  `;
}

function renderItemsTable(items: TransactionalEmailItem[]): string {
  if (!Array.isArray(items) || items.length === 0) return '';
  const rows = items
    .map((it) => {
      const qty = Math.max(1, Number(it.quantity) || 1);
      const lineTotal = (Number(it.unitPriceVnd) || 0) * qty;
      const variantMeta = [it.size ? `Size ${it.size}` : '', it.color || ''].filter(Boolean).join(' · ');
      return `
        <tr>
          <td style="padding: 10px 8px; border-bottom: 1px solid rgba(255,255,255,0.08); color: #F8FAFC; font-size: 13px;">
            <strong>${escapeHtml(it.name || 'Sản phẩm')}</strong>
            ${variantMeta ? `<div style="font-size: 11px; color: #94A3B8; margin-top: 2px;">${escapeHtml(variantMeta)}</div>` : ''}
          </td>
          <td style="padding: 10px 8px; border-bottom: 1px solid rgba(255,255,255,0.08); color: #CBD5E1; font-size: 13px; text-align: center;">x${qty}</td>
          <td style="padding: 10px 8px; border-bottom: 1px solid rgba(255,255,255,0.08); color: #4FD1C5; font-size: 13px; text-align: right; font-family: monospace; white-space: nowrap;">${formatVnd(lineTotal)}</td>
        </tr>
      `;
    })
    .join('');

  return `
    <table style="width: 100%; border-collapse: collapse; margin: 16px 0; background: rgba(255,255,255,0.03); border-radius: 10px; overflow: hidden;">
      <thead>
        <tr style="background: rgba(255,255,255,0.06);">
          <th style="padding: 8px; text-align: left; font-size: 11px; color: #94A3B8; text-transform: uppercase;">Sản phẩm</th>
          <th style="padding: 8px; text-align: center; font-size: 11px; color: #94A3B8; text-transform: uppercase;">SL</th>
          <th style="padding: 8px; text-align: right; font-size: 11px; color: #94A3B8; text-transform: uppercase;">Thành tiền</th>
        </tr>
      </thead>
      <tbody>${rows}</tbody>
    </table>
  `;
}

export function buildTransactionalEmail(
  eventType: TransactionalEmailEventType,
  recipientName: string,
  data: Record<string, any>,
  clientOrigin = 'https://fitvision.id.vn'
): RenderedTransactionalEmail {
  const safeName = escapeHtml(recipientName || 'Quý khách');
  const safeOrigin = escapeHtml(clientOrigin.replace(/\/+$/, ''));

  switch (eventType) {
    case 'ORDER_PAID_CUSTOMER': {
      const orderId = String(data.orderId || '');
      const shopName = String(data.shopName || 'Gian hàng FitVision 3D');
      const items: TransactionalEmailItem[] = Array.isArray(data.items) ? data.items : [];
      const usdText = formatUsd(data.paidAmountUsd);
      const shippingAddress = String(data.shippingAddress || '');
      const recipientPhone = String(data.recipientPhone || '');
      const recipientFullName = String(data.recipientName || recipientName || '');
      const estimatedDelivery = String(data.estimatedDelivery || '');

      const subject = `[FitVision 3D] Xác nhận đặt hàng & thanh toán thành công #${orderId}`;
      const bodyHtml = `
        <p style="font-size: 14px; color: #CBD5E1; line-height: 1.6; margin-top: 0;">
          Xin chào <strong>${safeName}</strong>,<br/>
          Đơn hàng <strong style="color: #4FD1C5;">#${escapeHtml(orderId)}</strong> tại gian hàng <strong>${escapeHtml(shopName)}</strong> đã được thanh toán thành công qua <strong>PayPal Escrow</strong>. Tiền của bạn được FitVision 3D bảo vệ cho đến khi bạn nhận được đúng hàng vừa phom.
        </p>
        ${renderItemsTable(items)}
        <div style="padding: 14px 16px; background: rgba(79, 209, 197, 0.08); border: 1px solid rgba(79, 209, 197, 0.28); border-radius: 10px; font-size: 13px; color: #E2E8F0; line-height: 1.7;">
          <div>Tạm tính: <strong>${formatVnd(data.subtotalVnd)}</strong></div>
          <div>Phí vận chuyển: <strong>${formatVnd(data.shippingFeeVnd)}</strong></div>
          ${Number(data.discountVnd) > 0 ? `<div>Giảm giá / Voucher: <strong style="color: #34D399;">-${formatVnd(data.discountVnd)}</strong></div>` : ''}
          <div style="margin-top: 6px; padding-top: 6px; border-top: 1px solid rgba(255,255,255,0.12); font-size: 15px;">
            Tổng thanh toán: <strong style="color: #4FD1C5;">${formatVnd(data.totalVnd)}</strong>${usdText ? ` <span style="color: #94A3B8; font-size: 12px;">(${escapeHtml(usdText)})</span>` : ''}
          </div>
        </div>
        ${
          shippingAddress
            ? `<div style="margin-top: 16px; padding: 12px 16px; background: rgba(255,255,255,0.04); border-radius: 10px; font-size: 13px; color: #CBD5E1; line-height: 1.6;">
                <strong style="color: #FFFFFF;">Thông tin giao hàng</strong><br/>
                Người nhận: ${escapeHtml(recipientFullName)}${recipientPhone ? ` · ${escapeHtml(recipientPhone)}` : ''}<br/>
                Địa chỉ: ${escapeHtml(shippingAddress)}
                ${estimatedDelivery ? `<br/>Dự kiến giao: <strong>${escapeHtml(estimatedDelivery)}</strong>` : ''}
              </div>`
            : ''
        }
        <div style="margin-top: 22px; text-align: center;">
          <a href="${safeOrigin}" style="display: inline-block; padding: 11px 24px; background: #2563EB; color: #FFFFFF; text-decoration: none; border-radius: 10px; font-size: 13px; font-weight: 700;">
            Theo dõi đơn hàng trên FitVision 3D
          </a>
        </div>
      `;
      return {
        subject,
        html: renderShell({
          badge: 'Đặt hàng thành công',
          accentColor: '#4FD1C5',
          subtitle: 'Xác nhận thanh toán PayPal Escrow & Biên lai đơn hàng',
          title: `Cảm ơn bạn đã mua sắm — Đơn #${orderId}`,
          bodyHtml,
        }),
      };
    }

    case 'ORDER_PAID_SHOP': {
      const orderId = String(data.orderId || '');
      const shopName = String(data.shopName || 'Gian hàng của bạn');
      const customerName = String(data.customerName || 'Khách hàng');
      const items: TransactionalEmailItem[] = Array.isArray(data.items) ? data.items : [];
      const usdText = formatUsd(data.paidAmountUsd);

      const subject = `[FitVision 3D Seller] Đơn hàng mới #${orderId} đã thanh toán`;
      const bodyHtml = `
        <p style="font-size: 14px; color: #CBD5E1; line-height: 1.6; margin-top: 0;">
          Xin chào <strong>${safeName}</strong>,<br/>
          Gian hàng <strong>${escapeHtml(shopName)}</strong> vừa nhận được đơn hàng mới <strong style="color: #60A5FA;">#${escapeHtml(orderId)}</strong> từ khách hàng <strong>${escapeHtml(customerName)}</strong>. Khách đã thanh toán hoàn tất qua <strong>PayPal Escrow</strong>.
        </p>
        ${renderItemsTable(items)}
        <div style="padding: 12px 16px; background: rgba(59, 130, 246, 0.1); border: 1px solid rgba(96, 165, 250, 0.3); border-radius: 10px; font-size: 14px; color: #E2E8F0;">
          Giá trị đơn hàng: <strong style="color: #93C5FD;">${formatVnd(data.totalVnd)}</strong>${usdText ? ` <span style="color: #94A3B8; font-size: 12px;">(${escapeHtml(usdText)})</span>` : ''}
        </div>
        <p style="font-size: 13px; color: #94A3B8; line-height: 1.6; margin-top: 14px;">
          Vui lòng truy cập <strong>Kênh Người Bán (/shop)</strong> để xác nhận đơn, đóng gói đúng size và cập nhật mã vận đơn sớm nhất.
        </p>
        <div style="margin-top: 20px; text-align: center;">
          <a href="${safeOrigin}/shop" style="display: inline-block; padding: 11px 24px; background: #2563EB; color: #FFFFFF; text-decoration: none; border-radius: 10px; font-size: 13px; font-weight: 700;">
            Mở Kênh Người Bán (/shop)
          </a>
        </div>
      `;
      return {
        subject,
        html: renderShell({
          badge: 'Đơn hàng mới · Đã thanh toán',
          accentColor: '#60A5FA',
          subtitle: 'Thông báo đơn hàng mới cho Chủ Shop',
          title: `Có đơn hàng mới #${orderId} cần xử lý`,
          bodyHtml,
        }),
      };
    }

    case 'ORDER_STATUS_UPDATED': {
      const orderId = String(data.orderId || '');
      const status = String(data.status || '').toLowerCase();
      const shopName = String(data.shopName || 'Gian hàng FitVision 3D');
      const carrier = String(data.shippingCarrier || '').trim();
      const trackingCode = String(data.trackingCode || '').trim();
      const isRefunded = String(data.paymentStatus || '').toLowerCase() === 'refunded';

      const statusMeta: Record<string, { badge: string; accent: string; subject: string; headline: string; desc: string }> = {
        confirmed: {
          badge: 'Đã xác nhận',
          accent: '#60A5FA',
          subject: `[FitVision 3D] Đơn hàng #${orderId} đã được Shop xác nhận`,
          headline: `Đơn #${orderId} đã được xác nhận`,
          desc: `Gian hàng <strong>${escapeHtml(shopName)}</strong> đã xác nhận đơn hàng của bạn và đang chuẩn bị đóng gói đúng size 3D.`,
        },
        shipping: {
          badge: 'Đang giao hàng',
          accent: '#F59E0B',
          subject: `[FitVision 3D] Đơn hàng #${orderId} đang trên đường giao đến bạn`,
          headline: `Đơn #${orderId} đã bàn giao vận chuyển`,
          desc: `Gian hàng <strong>${escapeHtml(shopName)}</strong> đã bàn giao đơn hàng cho đơn vị vận chuyển.`,
        },
        completed: {
          badge: 'Giao thành công',
          accent: '#34D399',
          subject: `[FitVision 3D] Đơn hàng #${orderId} đã hoàn tất`,
          headline: `Đơn #${orderId} đã giao thành công`,
          desc: `Cảm ơn bạn đã xác nhận nhận hàng từ <strong>${escapeHtml(shopName)}</strong>. Bạn có thể gửi đánh giá sản phẩm và kiểm tra điểm thưởng FitPoints trên tài khoản.`,
        },
        cancelled: {
          badge: 'Đã hủy đơn',
          accent: '#F87171',
          subject: `[FitVision 3D] Thông báo hủy đơn hàng #${orderId}`,
          headline: `Đơn #${orderId} đã được hủy`,
          desc: isRefunded
            ? `Đơn hàng tại <strong>${escapeHtml(shopName)}</strong> đã được hủy và hệ thống đã hoàn tiền tự động qua PayPal.`
            : `Đơn hàng tại <strong>${escapeHtml(shopName)}</strong> đã được hủy theo yêu cầu.`,
        },
      };

      const meta = statusMeta[status] || {
        badge: 'Cập nhật đơn hàng',
        accent: '#4FD1C5',
        subject: `[FitVision 3D] Cập nhật trạng thái đơn hàng #${orderId}`,
        headline: `Cập nhật đơn hàng #${orderId}`,
        desc: `Trạng thái đơn hàng của bạn vừa được cập nhật sang <strong>${escapeHtml(status)}</strong>.`,
      };

      const trackingBlock =
        carrier || trackingCode
          ? `<div style="margin: 16px 0; padding: 14px 16px; background: rgba(245, 158, 11, 0.1); border: 1px solid rgba(245, 158, 11, 0.35); border-radius: 10px; font-size: 13px; color: #FEF3C7; line-height: 1.7;">
              ${carrier ? `<div>Đơn vị vận chuyển: <strong>${escapeHtml(carrier)}</strong></div>` : ''}
              ${trackingCode ? `<div>Mã vận đơn: <strong style="font-family: monospace; font-size: 14px;">${escapeHtml(trackingCode)}</strong></div>` : ''}
            </div>`
          : '';

      const bodyHtml = `
        <p style="font-size: 14px; color: #CBD5E1; line-height: 1.6; margin-top: 0;">
          Xin chào <strong>${safeName}</strong>,<br/>
          ${meta.desc}
        </p>
        ${trackingBlock}
        <div style="padding: 12px 16px; background: rgba(255,255,255,0.04); border-radius: 10px; font-size: 13px; color: #CBD5E1;">
          Mã đơn hàng: <strong>#${escapeHtml(orderId)}</strong> · Tổng tiền: <strong style="color: #4FD1C5;">${formatVnd(data.totalVnd)}</strong>
        </div>
        <div style="margin-top: 20px; text-align: center;">
          <a href="${safeOrigin}" style="display: inline-block; padding: 11px 24px; background: #2563EB; color: #FFFFFF; text-decoration: none; border-radius: 10px; font-size: 13px; font-weight: 700;">
            Xem chi tiết đơn hàng
          </a>
        </div>
      `;

      return {
        subject: meta.subject,
        html: renderShell({
          badge: meta.badge,
          accentColor: meta.accent,
          subtitle: 'Thông báo tiến trình đơn hàng FitVision 3D',
          title: meta.headline,
          bodyHtml,
        }),
      };
    }

    case 'ORDER_REFUNDED': {
      const orderId = String(data.orderId || '');
      const shopName = String(data.shopName || 'Gian hàng FitVision 3D');
      const refundUsd = formatUsd(data.refundAmountUsd);
      const refundRef = String(data.paypalRefundId || '').trim();
      const note = String(data.note || '').trim();

      const subject = `[FitVision 3D] Hoàn tiền thành công cho đơn hàng #${orderId}`;
      const bodyHtml = `
        <p style="font-size: 14px; color: #CBD5E1; line-height: 1.6; margin-top: 0;">
          Xin chào <strong>${safeName}</strong>,<br/>
          Yêu cầu hoàn tiền cho đơn hàng <strong>#${escapeHtml(orderId)}</strong> (${escapeHtml(shopName)}) đã được xử lý thành công.
        </p>
        <div style="padding: 14px 16px; background: rgba(52, 211, 153, 0.1); border: 1px solid rgba(52, 211, 153, 0.35); border-radius: 10px; font-size: 13px; color: #ECFDF5; line-height: 1.7;">
          <div>Số tiền hoàn: <strong style="color: #34D399; font-size: 15px;">${formatVnd(data.refundAmountVnd)}</strong>${refundUsd ? ` (${escapeHtml(refundUsd)})` : ''}</div>
          ${refundRef ? `<div>Mã giao dịch hoàn PayPal: <strong style="font-family: monospace;">${escapeHtml(refundRef)}</strong></div>` : ''}
          ${note ? `<div>Ghi chú: ${escapeHtml(note)}</div>` : ''}
        </div>
        <p style="font-size: 12px; color: #94A3B8; margin-top: 14px; line-height: 1.6;">
          Khoản tiền sẽ hiển thị lại trên tài khoản PayPal hoặc thẻ thanh toán của bạn tùy theo thời gian xử lý của ngân hàng phát hành.
        </p>
      `;
      return {
        subject,
        html: renderShell({
          badge: 'Hoàn tiền thành công',
          accentColor: '#34D399',
          subtitle: 'Xác nhận hoàn tiền PayPal Escrow',
          title: `Đã hoàn tiền đơn hàng #${orderId}`,
          bodyHtml,
        }),
      };
    }

    case 'SHOP_REVIEWED': {
      const shopName = String(data.shopName || 'Gian hàng của bạn');
      const approved = String(data.decision || '').toUpperCase() === 'APPROVED';
      const reason = String(data.reason || '').trim();

      const subject = approved
        ? `[FitVision 3D Seller] Chúc mừng! Gian hàng "${shopName}" đã được phê duyệt`
        : `[FitVision 3D Seller] Hồ sơ gian hàng "${shopName}" cần bổ sung thông tin`;

      const bodyHtml = approved
        ? `
          <p style="font-size: 14px; color: #CBD5E1; line-height: 1.6; margin-top: 0;">
            Xin chào <strong>${safeName}</strong>,<br/>
            Quản trị viên FitVision 3D đã <strong style="color: #34D399;">phê duyệt</strong> hồ sơ gian hàng <strong>${escapeHtml(shopName)}</strong>.
          </p>
          <p style="font-size: 13px; color: #CBD5E1; line-height: 1.6;">
            Bạn đã có thể đăng nhập vào <strong>Kênh Người Bán (/shop)</strong> để đăng sản phẩm, cấu hình bảng thông số 6 cỡ (XS–XXL), tạo Combo và nhận đơn hàng từ khách.
          </p>
          <div style="margin-top: 20px; text-align: center;">
            <a href="${safeOrigin}/shop" style="display: inline-block; padding: 11px 24px; background: #10B981; color: #FFFFFF; text-decoration: none; border-radius: 10px; font-size: 13px; font-weight: 700;">
              Vào Kênh Người Bán ngay
            </a>
          </div>
        `
        : `
          <p style="font-size: 14px; color: #CBD5E1; line-height: 1.6; margin-top: 0;">
            Xin chào <strong>${safeName}</strong>,<br/>
            Hồ sơ đăng ký gian hàng <strong>${escapeHtml(shopName)}</strong> hiện chưa được phê duyệt.
          </p>
          <div style="padding: 14px 16px; background: rgba(248, 113, 113, 0.1); border: 1px solid rgba(248, 113, 113, 0.35); border-radius: 10px; font-size: 13px; color: #FEE2E2; line-height: 1.6;">
            <strong>Lý do từ Quản trị viên:</strong><br/>
            ${escapeHtml(reason || 'Vui lòng kiểm tra lại thông tin giấy tờ định danh và nộp lại hồ sơ.')}
          </div>
          <p style="font-size: 13px; color: #94A3B8; margin-top: 14px;">
            Bạn có thể chỉnh sửa và gửi lại hồ sơ xác minh KYC trực tiếp trên hệ thống FitVision 3D.
          </p>
        `;

      return {
        subject,
        html: renderShell({
          badge: approved ? 'Phê duyệt Gian hàng' : 'Yêu cầu bổ sung KYC',
          accentColor: approved ? '#34D399' : '#F87171',
          subtitle: 'Thông báo xét duyệt đối tác bán hàng FitVision 3D',
          title: approved ? `Gian hàng "${shopName}" đã sẵn sàng hoạt động` : `Hồ sơ "${shopName}" chưa đạt yêu cầu`,
          bodyHtml,
        }),
      };
    }

    case 'SHOP_PAYOUT_DISBURSED': {
      const shopName = String(data.shopName || 'Gian hàng của bạn');
      const batchId = String(data.batchId || '');
      const status = String(data.status || 'SUCCESS').toUpperCase();
      const netUsd = formatUsd(data.netAmountUsd);
      const receiverEmail = String(data.receiverEmail || '');
      const orderCount = Number(data.orderCount) || 0;

      const subject = `[FitVision 3D Seller] Thông báo giải ngân ${formatVnd(data.netAmountVnd)} cho ${shopName}`;
      const bodyHtml = `
        <p style="font-size: 14px; color: #CBD5E1; line-height: 1.6; margin-top: 0;">
          Xin chào <strong>${safeName}</strong>,<br/>
          FitVision 3D đã thực hiện đợt giải ngân doanh thu Escrow cho gian hàng <strong>${escapeHtml(shopName)}</strong>.
        </p>
        <div style="padding: 14px 16px; background: rgba(79, 209, 197, 0.08); border: 1px solid rgba(79, 209, 197, 0.3); border-radius: 10px; font-size: 13px; color: #E2E8F0; line-height: 1.7;">
          <div>Mã đợt chi trả: <strong style="font-family: monospace;">${escapeHtml(batchId || 'N/A')}</strong></div>
          <div>Trạng thái PayPal: <strong style="color: #4FD1C5;">${escapeHtml(status)}</strong></div>
          <div>Số đơn hàng đối soát: <strong>${orderCount} đơn</strong></div>
          ${receiverEmail ? `<div>Tài khoản PayPal nhận: <strong>${escapeHtml(receiverEmail)}</strong></div>` : ''}
          <div style="margin-top: 6px; padding-top: 6px; border-top: 1px solid rgba(255,255,255,0.12); font-size: 15px;">
            Thực nhận: <strong style="color: #34D399;">${formatVnd(data.netAmountVnd)}</strong>${netUsd ? ` (${escapeHtml(netUsd)})` : ''}
          </div>
        </div>
      `;
      return {
        subject,
        html: renderShell({
          badge: 'Giải ngân PayPal Escrow',
          accentColor: '#34D399',
          subtitle: 'Biên lai đối soát & chi trả doanh thu Gian hàng',
          title: `Đợt giải ngân cho "${shopName}"`,
          bodyHtml,
        }),
      };
    }
  }
}
