import React, { useEffect, useState } from 'react';
import { Building2, Check, Copy, CreditCard, AlertCircle, X, Loader2 } from 'lucide-react';
import { commerceApi, type OrderRefundBankResponse } from '@/services/commerceApi';

interface OrderRefundBankModalProps {
  orderId: string | null;
  onClose: () => void;
}

export const OrderRefundBankModal: React.FC<OrderRefundBankModalProps> = ({ orderId, onClose }) => {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<OrderRefundBankResponse | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!orderId) {
      setData(null);
      setError(null);
      setCopied(false);
      return;
    }

    let cancelled = false;
    setLoading(true);
    setError(null);
    setData(null);

    commerceApi
      .getOrderRefundBank(orderId)
      .then((res) => {
        if (cancelled) return;
        if (!res.success || !res.data) {
          setError(res.error?.message || 'Không thể tải thông tin tài khoản hoàn tiền của khách hàng.');
        } else {
          setData(res.data);
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [orderId]);

  if (!orderId) return null;

  const handleCopyAccount = async () => {
    if (!data?.refundBank?.accountNumber) return;
    try {
      await navigator.clipboard.writeText(data.refundBank.accountNumber);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // ignore clipboard errors
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/55 backdrop-blur-xs flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="bg-white rounded-2xl border border-slate-200 shadow-2xl max-w-md w-full p-6 space-y-4"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-slate-100 pb-3">
          <div className="flex items-center gap-2">
            <CreditCard size={18} className="text-blue-700" />
            <div>
              <h3 className="text-sm font-black text-slate-900">Tài Khoản Hoàn Tiền Khách Hàng</h3>
              <p className="text-[11px] font-mono text-slate-500">Đơn hàng #{orderId}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng"
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
          >
            <X size={16} />
          </button>
        </div>

        {loading && (
          <div className="py-8 flex flex-col items-center justify-center gap-2 text-xs text-slate-500">
            <Loader2 size={20} className="animate-spin text-blue-600" />
            <span>Đang truy vấn tài khoản ngân hàng hoàn tiền...</span>
          </div>
        )}

        {!loading && error && (
          <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs flex items-start gap-2">
            <AlertCircle size={15} className="shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        {!loading && !error && data && (
          <div className="space-y-3.5">
            <div className="flex items-center justify-between text-xs bg-slate-50 rounded-xl px-3.5 py-2.5 border border-slate-200/80">
              <div>
                <div className="text-[10px] uppercase font-bold text-slate-500">Khách hàng</div>
                <div className="font-bold text-slate-900">{data.customerName}</div>
              </div>
              <div className="text-right">
                <div className="text-[10px] uppercase font-bold text-slate-500">Giá trị đơn</div>
                <div className="font-mono font-black text-emerald-700">
                  {data.totalAmount.toLocaleString('vi-VN')} ₫
                </div>
              </div>
            </div>

            {data.refundBank &&
            typeof data.refundBank.accountNumber === 'string' &&
            data.refundBank.accountNumber.trim().length > 0 ? (
              <div className="p-4 rounded-xl bg-[#26356B] text-white space-y-3 shadow-sm">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Building2 size={16} className="text-blue-200" />
                    <span className="font-bold text-sm">{data.refundBank.bankCode}</span>
                  </div>
                  <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-white/15">
                    Đã liên kết
                  </span>
                </div>

                <div className="flex items-center justify-between gap-2 bg-white/10 rounded-lg px-3 py-2">
                  <div>
                    <div className="text-[10px] text-white/70">Số tài khoản nhận hoàn tiền</div>
                    <div className="font-mono text-base font-bold tracking-wider">
                      {data.refundBank.accountNumber}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={handleCopyAccount}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white/15 hover:bg-white/25 text-[11px] font-bold transition cursor-pointer"
                  >
                    {copied ? <Check size={13} /> : <Copy size={13} />}
                    <span>{copied ? 'Đã chép' : 'Sao chép'}</span>
                  </button>
                </div>

                <div className="flex items-end justify-between text-xs pt-1 border-t border-white/15">
                  <div>
                    <div className="text-[10px] text-white/70">Chủ tài khoản</div>
                    <div className="font-mono font-bold">{data.refundBank.accountHolderName}</div>
                  </div>
                  <div className="text-[10px] text-white/75 text-right max-w-[170px] truncate">
                    {data.refundBank.bankName}
                  </div>
                </div>
              </div>
            ) : (
              <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs flex items-start gap-2.5">
                <AlertCircle size={16} className="shrink-0 mt-0.5 text-amber-600" />
                <div>
                  <div className="font-bold">Khách hàng chưa liên kết tài khoản hoàn tiền</div>
                  <p className="text-[11px] text-amber-800 mt-0.5 leading-relaxed">
                    Khách hàng chưa khai báo STK ngân hàng trong mục Cài đặt tài khoản (/settings → Tài khoản ngân hàng).
                  </p>
                </div>
              </div>
            )}
          </div>
        )}

        <div className="flex justify-end pt-2 border-t border-slate-100">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold cursor-pointer"
          >
            Đóng
          </button>
        </div>
      </div>
    </div>
  );
};
