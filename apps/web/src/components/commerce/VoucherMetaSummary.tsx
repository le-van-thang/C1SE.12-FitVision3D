import React from 'react';
import { Clock, CheckCircle2, XCircle, CalendarClock } from 'lucide-react';
import { getVoucherRuntimeMeta, type VoucherLike } from '@/utils/voucherDisplay';

interface VoucherMetaSummaryProps {
  voucher: VoucherLike;
  title: string;
  locale: string;
  showScopeBadge?: boolean;
}

/**
 * Shared voucher header badges + full validity/date/usage strip reused across
 * AdminPortal CMS and ShopPortal Vouchers so both views stay 100% consistent.
 */
export const VoucherMetaSummary: React.FC<VoucherMetaSummaryProps> = ({
  voucher,
  title,
  locale,
  showScopeBadge = true,
}) => {
  const isEn = locale === 'en';
  const meta = getVoucherRuntimeMeta(voucher, locale);

  return (
    <div className="min-w-0">
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="font-mono font-black text-xs px-2 py-0.5 rounded bg-amber-50 border border-amber-300 text-[#9A6E24]">
          {voucher.code}
        </span>
        <span className="font-mono text-xs font-bold text-emerald-700">{meta.discountLabel}</span>

        {showScopeBadge &&
          (meta.shopName ? (
            <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700 border border-indigo-200">
              Shop: {meta.shopName}
            </span>
          ) : (
            <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 border border-slate-200">
              {isEn ? 'Platform' : 'Toàn sàn'}
            </span>
          ))}

        {meta.approvalStatus === 'PENDING' ? (
          <span className="inline-flex items-center gap-1 text-[10px] font-bold px-1.5 py-0.5 rounded bg-amber-100 text-amber-900 border border-amber-300">
            <Clock size={10} />
            {isEn ? 'Pending Approval' : 'Chờ duyệt'}
          </span>
        ) : meta.approvalStatus === 'REJECTED' ? (
          <span className="inline-flex items-center gap-1 text-[10px] font-bold px-1.5 py-0.5 rounded bg-rose-100 text-rose-800 border border-rose-300">
            <XCircle size={10} />
            {isEn ? 'Rejected' : 'Đã từ chối'}
          </span>
        ) : (
          <span className="inline-flex items-center gap-1 text-[10px] font-bold px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-800 border border-emerald-200">
            <CheckCircle2 size={10} />
            {isEn ? 'Approved' : 'Đã duyệt'}
          </span>
        )}

        {/* Validity status badge */}
        {meta.isExpired ? (
          <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-rose-100 text-rose-700 border border-rose-200">
            {isEn ? 'Expired' : 'Hết hạn'}
          </span>
        ) : meta.isDepleted ? (
          <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 border border-amber-200">
            {isEn ? 'Out of uses' : 'Hết lượt'}
          </span>
        ) : meta.isNotStarted ? (
          <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-sky-100 text-sky-800 border border-sky-200">
            {isEn ? 'Scheduled' : 'Chưa bắt đầu'}
          </span>
        ) : meta.approvalStatus === 'APPROVED' && meta.isActive ? (
          <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 border border-emerald-200">
            {isEn ? 'Valid' : 'Còn hạn'}
          </span>
        ) : null}
      </div>

      <p className="text-xs font-semibold text-[#14161A] truncate mt-1">{title}</p>

      {meta.approvalStatus === 'REJECTED' && meta.rejectionReason && (
        <p className="text-[10.5px] text-rose-700 font-semibold mt-0.5">
          {isEn ? 'Rejection reason:' : 'Lý do từ chối:'} {meta.rejectionReason}
        </p>
      )}

      <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 mt-1 text-[10.5px] text-slate-500 font-medium font-mono">
        {meta.minOrderAmount > 0 && (
          <span>
            {isEn ? 'Min:' : 'Đơn tối thiểu:'} {meta.minOrderAmount.toLocaleString('vi-VN')}₫
          </span>
        )}
        {meta.maxDiscountAmount && (
          <span>
            {isEn ? 'Max:' : 'Giảm tối đa:'} {meta.maxDiscountAmount.toLocaleString('vi-VN')}₫
          </span>
        )}
        {meta.startsLabel && (
          <span className="inline-flex items-center gap-1">
            <CalendarClock size={10} />
            {isEn ? 'Starts:' : 'Bắt đầu:'} {meta.startsLabel}
          </span>
        )}
        <span className={`inline-flex items-center gap-1 ${meta.isExpired ? 'text-rose-600 font-bold' : ''}`}>
          <CalendarClock size={10} />
          {meta.expiresLabel
            ? `${isEn ? 'Expires:' : 'Hạn dùng:'} ${meta.expiresLabel}`
            : isEn
              ? 'No expiry'
              : 'Không giới hạn ngày'}
        </span>
        <span>
          {meta.usageLimit
            ? `${isEn ? 'Used:' : 'Đã dùng:'} ${meta.usedCount} / ${meta.usageLimit}`
            : `${isEn ? 'Used:' : 'Đã dùng:'} ${meta.usedCount} (${isEn ? 'Unlimited' : 'Không giới hạn'})`}
        </span>
      </div>
    </div>
  );
};
