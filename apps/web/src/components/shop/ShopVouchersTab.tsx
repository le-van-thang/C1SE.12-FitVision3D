import React, { useEffect, useState } from 'react';
import { Tag, Plus, Trash2, RefreshCw } from 'lucide-react';
import { commerceApi, type DbVoucher } from '@/services/commerceApi';
import { useI18n } from '@/i18n';
import { VoucherMetaSummary } from '@/components/commerce/VoucherMetaSummary';
import { getVoucherRuntimeMeta, validateVoucherFormInput } from '@/utils/voucherDisplay';

interface ShopVouchersTabProps {
  shopName: string;
  onNotify: (type: 'success' | 'error', text: string) => void;
}

export const ShopVouchersTab: React.FC<ShopVouchersTabProps> = ({ shopName, onNotify }) => {
  const { locale } = useI18n();
  const isEn = locale === 'en';

  const [vouchers, setVouchers] = useState<DbVoucher[]>([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);

  const [code, setCode] = useState('');
  const [discountType, setDiscountType] = useState<'fixed' | 'percent'>('fixed');
  const [discountValue, setDiscountValue] = useState('50000');
  const [minOrder, setMinOrder] = useState('300000');
  const [maxDiscount, setMaxDiscount] = useState('');
  const [usageLimit, setUsageLimit] = useState('50');
  const [expiresAt, setExpiresAt] = useState('');
  const [title, setTitle] = useState('');

  const loadVouchers = async () => {
    setLoading(true);
    try {
      const res = await commerceApi.listShopVouchers();
      if (res.success && Array.isArray(res.data)) {
        setVouchers(res.data);
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadVouchers();
  }, []);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = validateVoucherFormInput(
      {
        code,
        discountType,
        discountValue,
        minOrder,
        maxDiscount,
        usageLimit,
        expiresAt,
      },
      locale
    );
    if (!parsed.ok) {
      onNotify('error', parsed.error);
      return;
    }

    const { cleanCode, discountValue: val, minOrderAmount, maxDiscountAmount, usageLimit: parsedLimit, expiresAtIso } =
      parsed;

    const defaultTitleVi =
      title.trim() ||
      (discountType === 'percent'
        ? `Giảm ${val}% cho sản phẩm ${shopName}`
        : `Giảm ${val.toLocaleString('vi-VN')}₫ cho sản phẩm ${shopName}`);
    const defaultTitleEn =
      title.trim() ||
      (discountType === 'percent'
        ? `${val}% off ${shopName} items`
        : `${val.toLocaleString('en-US')}₫ off ${shopName} items`);

    setSubmitting(true);
    try {
      const res = await commerceApi.createShopVoucher({
        code: cleanCode,
        discountType,
        discountValue: val,
        titleVi: defaultTitleVi,
        titleEn: defaultTitleEn,
        subVi: `Chỉ áp dụng cho sản phẩm của ${shopName}`,
        subEn: `Valid only for ${shopName} products`,
        minOrderAmount,
        maxDiscountAmount,
        usageLimit: parsedLimit,
        expiresAt: expiresAtIso,
      });
      if (!res.success || !res.data) {
        onNotify('error', res.error?.message || (isEn ? 'Failed to submit voucher.' : 'Không thể gửi yêu cầu tạo voucher.'));
        return;
      }
      setVouchers((prev) => [res.data!, ...prev]);
      setCode('');
      setTitle('');
      setMaxDiscount('');
      setExpiresAt('');
      onNotify(
        'success',
        isEn
          ? `Submitted voucher ${cleanCode} for Admin approval.`
          : `Đã gửi mã ${cleanCode} cho Quản trị viên duyệt. Sau khi duyệt, khách có thể dùng cho sản phẩm của ${shopName}.`
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleActive = async (v: DbVoucher) => {
    const res = await commerceApi.updateShopVoucher(v.code, { active: !v.is_active });
    if (!res.success || !res.data) {
      onNotify('error', res.error?.message || (isEn ? 'Cannot update voucher.' : 'Không thể cập nhật trạng thái mã.'));
      return;
    }
    setVouchers((prev) => prev.map((item) => (item.code === v.code ? res.data! : item)));
  };

  const handleDelete = async (voucherCode: string) => {
    const res = await commerceApi.deleteShopVoucher(voucherCode);
    if (!res.success) {
      onNotify('error', res.error?.message || (isEn ? 'Failed to delete voucher.' : 'Không thể xóa mã.'));
      return;
    }
    setVouchers((prev) => prev.filter((item) => item.code !== voucherCode));
    onNotify('success', isEn ? `Deleted voucher ${voucherCode}.` : `Đã xóa mã ${voucherCode}.`);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-black text-slate-950 flex items-center gap-2">
            <Tag size={18} className="text-[#C8963E]" />
            <span>{isEn ? 'Shop Vouchers & Promotions' : 'Voucher Gian Hàng (Chờ Sàn Duyệt)'}</span>
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            {isEn
              ? `Create vouchers exclusive to ${shopName}. Admin reviews and approves them before customers can redeem them on your products.`
              : `Tạo mã giảm giá dành riêng cho sản phẩm của ${shopName}. Quản trị viên sàn sẽ duyệt trước khi hiển thị cho khách toàn sàn sử dụng đúng trong gian hàng của bạn.`}
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadVouchers()}
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white border border-slate-200 hover:bg-slate-50 text-xs font-bold text-slate-700 cursor-pointer"
        >
          <RefreshCw size={13} className={loading ? 'animate-spin' : ''} />
          <span>{isEn ? 'Refresh' : 'Làm mới'}</span>
        </button>
      </div>

      {/* Create Shop Voucher Form */}
      <form
        onSubmit={handleCreate}
        className="bg-white rounded-3xl border border-slate-200 p-5 shadow-2xs space-y-4"
      >
        <div className="flex items-center justify-between border-b border-slate-100 pb-3">
          <h3 className="text-sm font-black text-slate-950">
            {isEn ? 'Request New Shop Voucher' : 'Tạo Yêu Cầu Phát Hành Voucher Mới'}
          </h3>
          <span className="text-[10.5px] font-bold px-2.5 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200">
            {isEn ? `Scope: ${shopName} only` : `Phạm vi: Chỉ sản phẩm ${shopName}`}
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div>
            <label className="block text-[11px] font-bold text-slate-600 mb-1">
              {isEn ? 'Voucher Code *' : 'Mã voucher *'}
            </label>
            <input
              type="text"
              value={code}
              onChange={(e) => setCode(e.target.value.toUpperCase())}
              placeholder="MYSHOP50K"
              className="w-full h-9 px-3 rounded-xl bg-[#F7F7F5] border border-slate-200 text-xs font-mono uppercase text-slate-900 focus:bg-white focus:border-blue-500 focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-[11px] font-bold text-slate-600 mb-1">
              {isEn ? 'Discount Type' : 'Loại giảm giá'}
            </label>
            <select
              value={discountType}
              onChange={(e) => setDiscountType(e.target.value === 'percent' ? 'percent' : 'fixed')}
              className="w-full h-9 px-3 rounded-xl bg-[#F7F7F5] border border-slate-200 text-xs text-slate-900 focus:bg-white focus:border-blue-500 focus:outline-none"
            >
              <option value="fixed">{isEn ? 'Fixed amount (₫)' : 'Giảm tiền mặt (₫)'}</option>
              <option value="percent">{isEn ? 'Percentage (%)' : 'Giảm theo phần trăm (%)'}</option>
            </select>
          </div>
          <div>
            <label className="block text-[11px] font-bold text-slate-600 mb-1">
              {discountType === 'percent' ? (isEn ? 'Percent (1-100%) *' : 'Phần trăm (1-100%) *') : (isEn ? 'Discount (₫) *' : 'Số tiền giảm (₫) *')}
            </label>
            <input
              type="number"
              min={1}
              max={discountType === 'percent' ? 100 : undefined}
              value={discountValue}
              onChange={(e) => setDiscountValue(e.target.value)}
              className="w-full h-9 px-3 rounded-xl bg-[#F7F7F5] border border-slate-200 text-xs font-mono text-slate-900 focus:bg-white focus:border-blue-500 focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-[11px] font-bold text-slate-600 mb-1">
              {isEn ? 'Min Shop Order (₫)' : 'Đơn tối thiểu của Shop (₫)'}
            </label>
            <input
              type="number"
              min={0}
              value={minOrder}
              onChange={(e) => setMinOrder(e.target.value)}
              className="w-full h-9 px-3 rounded-xl bg-[#F7F7F5] border border-slate-200 text-xs font-mono text-slate-900 focus:bg-white focus:border-blue-500 focus:outline-none"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          {discountType === 'percent' && (
            <div>
              <label className="block text-[11px] font-bold text-slate-600 mb-1">
                {isEn ? 'Max Discount (₫)' : 'Giảm tối đa (₫)'}
              </label>
              <input
                type="number"
                min={1000}
                value={maxDiscount}
                onChange={(e) => setMaxDiscount(e.target.value)}
                placeholder="100000"
                className="w-full h-9 px-3 rounded-xl bg-[#F7F7F5] border border-slate-200 text-xs font-mono text-slate-900 focus:bg-white focus:border-blue-500 focus:outline-none"
              />
            </div>
          )}
          <div>
            <label className="block text-[11px] font-bold text-slate-600 mb-1">
              {isEn ? 'Usage Limit' : 'Giới hạn lượt dùng'}
            </label>
            <input
              type="number"
              min={1}
              value={usageLimit}
              onChange={(e) => setUsageLimit(e.target.value)}
              placeholder="50"
              className="w-full h-9 px-3 rounded-xl bg-[#F7F7F5] border border-slate-200 text-xs font-mono text-slate-900 focus:bg-white focus:border-blue-500 focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-[11px] font-bold text-slate-600 mb-1">
              {isEn ? 'Expires At' : 'Hạn sử dụng'}
            </label>
            <input
              type="datetime-local"
              value={expiresAt}
              onChange={(e) => setExpiresAt(e.target.value)}
              className="w-full h-9 px-3 rounded-xl bg-[#F7F7F5] border border-slate-200 text-xs font-mono text-slate-900 focus:bg-white focus:border-blue-500 focus:outline-none"
            />
          </div>
        </div>

        <div className="flex flex-col sm:flex-row gap-2.5">
          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder={isEn ? 'Short description shown to buyers (optional)' : 'Mô tả ngắn hiển thị cho khách (không bắt buộc)'}
            className="flex-1 h-9 px-3 rounded-xl bg-[#F7F7F5] border border-slate-200 text-xs text-slate-900 focus:bg-white focus:border-blue-500 focus:outline-none"
          />
          <button
            type="submit"
            disabled={submitting}
            className="px-4 h-9 rounded-xl bg-[#14171C] hover:bg-blue-600 disabled:opacity-50 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer shrink-0 transition"
          >
            <Plus size={14} />
            <span>{submitting ? (isEn ? 'Submitting...' : 'Đang gửi...') : (isEn ? 'Submit for Admin Approval' : 'Gửi Admin Duyệt Voucher')}</span>
          </button>
        </div>
      </form>

      {/* Shop Voucher List */}
      <div className="bg-white rounded-3xl border border-slate-200 overflow-hidden shadow-2xs">
        <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
          <h3 className="text-sm font-black text-slate-950">
            {isEn ? `Your Shop Vouchers (${vouchers.length})` : `Danh Sách Voucher Gian Hàng (${vouchers.length})`}
          </h3>
        </div>
        <div className="divide-y divide-slate-100">
          {vouchers.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500">
              {isEn ? 'No shop vouchers yet. Create one above to request Admin approval.' : 'Gian hàng chưa có voucher nào. Tạo mã ở trên để gửi Quản trị viên phê duyệt.'}
            </div>
          ) : (
            vouchers.map((v) => {
              const meta = getVoucherRuntimeMeta(v, locale);
              return (
                <div
                  key={v.code}
                  className={`p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                    meta.isExpired || meta.isDepleted ? 'bg-rose-50/40' : ''
                  }`}
                >
                  <VoucherMetaSummary
                    voucher={v}
                    title={isEn ? v.title_en : v.title_vi}
                    locale={locale}
                    showScopeBadge={false}
                  />
                  <div className="flex items-center gap-2 shrink-0">
                    {meta.approvalStatus === 'APPROVED' &&
                      (meta.isExpired || meta.isDepleted ? (
                        <span className="px-2.5 py-1 rounded-lg text-[11px] font-bold bg-slate-100 text-slate-500 border border-slate-200">
                          {isEn ? 'Ended' : 'Đã kết thúc'}
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => void handleToggleActive(v)}
                          className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border cursor-pointer ${
                            meta.isActive
                              ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                              : 'bg-slate-100 text-slate-600 border-slate-200'
                          }`}
                        >
                          {meta.isActive ? (isEn ? 'Active' : 'Đang bật') : (isEn ? 'Paused' : 'Tạm tắt')}
                        </button>
                      ))}
                    <button
                      type="button"
                      onClick={() => void handleDelete(v.code)}
                      className="p-1.5 rounded-lg bg-white hover:bg-rose-50 text-slate-500 hover:text-rose-600 border border-slate-200 cursor-pointer"
                      title={isEn ? 'Delete voucher' : 'Xóa voucher'}
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};
