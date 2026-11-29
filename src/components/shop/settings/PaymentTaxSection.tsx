import React, { useEffect, useState } from 'react';
import { Wallet, ShieldCheck, CheckCircle2, KeyRound, Mail, Save } from 'lucide-react';
import { commerceApi, type DbShopBankAccount, type DbShopProfile } from '@/services/commerceApi';
import { showGlobalToast } from '@/components/common/GlobalToastHost';

interface PaymentTaxSectionProps {
  shop: DbShopProfile;
  bankAccount: DbShopBankAccount | null;
  isApproved: boolean;
  isGoogleAccount: boolean;
  userEmail?: string;
  onShopUpdated?: (updated: DbShopProfile) => void;
  onBankUpdated?: (updated: DbShopBankAccount) => void;
  onReloadDashboard: () => Promise<void> | void;
}

export const PaymentTaxSection: React.FC<PaymentTaxSectionProps> = ({
  shop,
  isApproved,
  isGoogleAccount,
  userEmail,
  onShopUpdated,
  onReloadDashboard,
}) => {
  const [paypalEmail, setPaypalEmail] = useState(shop.paypal_payout_email || '');
  const [currentPassword, setCurrentPassword] = useState('');
  const [otpCode, setOtpCode] = useState('');
  const [otpSentInfo, setOtpSentInfo] = useState<string | null>(null);
  const [otpCooldown, setOtpCooldown] = useState(0);
  const [sendingOtp, setSendingOtp] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setPaypalEmail(shop.paypal_payout_email || '');
  }, [shop.paypal_payout_email]);

  useEffect(() => {
    if (otpCooldown <= 0) return;
    const timer = window.setInterval(() => {
      setOtpCooldown((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [otpCooldown]);

  const handleRequestOtp = async () => {
    if (!isApproved || sendingOtp || otpCooldown > 0) return;
    setSendingOtp(true);
    const res = await commerceApi.requestShopBankOtp();
    setSendingOtp(false);
    if (res.success && res.data) {
      setOtpCooldown(60);
      setOtpSentInfo(
        res.data.devOtp
          ? `Đã gửi OTP tới ${res.data.maskedEmail} (Dev OTP: ${res.data.devOtp})`
          : `Đã gửi mã OTP 6 chữ số tới ${res.data.maskedEmail} (hiệu lực 5 phút).`
      );
      showGlobalToast({
        type: 'success',
        title: 'Đã gửi mã OTP xác nhận!',
        message: `Vui lòng kiểm tra hộp thư ${res.data.maskedEmail}.`,
      });
    } else {
      showGlobalToast({
        type: 'error',
        title: 'Không thể gửi mã OTP',
        message: res.error?.message || 'Vui lòng thử lại sau giây lát.',
      });
    }
  };

  const handleSavePayPal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isApproved) return;
    const cleaned = paypalEmail.trim().toLowerCase();
    if (!cleaned || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleaned)) {
      showGlobalToast({
        type: 'warning',
        title: 'Email PayPal không hợp lệ',
        message: 'Vui lòng nhập đúng định dạng email tài khoản PayPal nhận giải ngân.',
      });
      return;
    }

    if (isGoogleAccount) {
      if (!/^\d{6}$/.test(otpCode.trim())) {
        showGlobalToast({
          type: 'warning',
          title: 'Cần xác thực mã OTP Email',
          message: 'Tài khoản Google: vui lòng bấm "Gửi mã OTP" và nhập mã 6 chữ số.',
        });
        return;
      }
    } else if (!currentPassword) {
      showGlobalToast({
        type: 'warning',
        title: 'Cần xác thực mật khẩu',
        message: 'Vui lòng nhập mật khẩu đăng nhập hiện tại để bảo vệ ví PayPal.',
      });
      return;
    }

    setSaving(true);
    const res = await commerceApi.updateShopPayPalAccount(
      cleaned,
      isGoogleAccount ? undefined : currentPassword,
      isGoogleAccount ? otpCode.trim() : undefined
    );
    setSaving(false);

    if (res.success && res.data) {
      setCurrentPassword('');
      setOtpCode('');
      setOtpSentInfo(null);
      onShopUpdated?.({ ...shop, paypal_payout_email: res.data.paypal_payout_email });
      showGlobalToast({
        type: 'success',
        title: 'Đã lưu Email PayPal giải ngân!',
        message: `Admin sẽ chuyển tiền đối soát qua PayPal về ví ${res.data.paypal_payout_email}.`,
      });
      void onReloadDashboard();
    } else {
      showGlobalToast({
        type: 'error',
        title: 'Không thể cập nhật ví PayPal',
        message: res.error?.message || 'Vui lòng thử lại.',
      });
    }
  };

  return (
    <div className="space-y-5">
      <div className="bg-white rounded-3xl border border-slate-200 p-6 shadow-2xs space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-black text-slate-950 flex items-center gap-1.5">
              <ShieldCheck size={16} className="text-blue-600" /> Chính Sách Giải Ngân PayPal Marketplace
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              FitVision 3D sử dụng cơ chế ký quỹ PayPal Escrow — không yêu cầu MST hay giấy phép hộ kinh doanh.
            </p>
          </div>
          <span
            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold border ${
              shop.paypal_payout_email
                ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                : 'bg-amber-50 text-amber-800 border-amber-200'
            }`}
          >
            <CheckCircle2 size={12} />
            {shop.paypal_payout_email ? 'Đã liên kết ví PayPal' : 'Chưa liên kết ví PayPal'}
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
          <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200">
            <p className="text-[11px] text-slate-500">Email PayPal hiện tại</p>
            <p className="font-mono font-bold text-slate-900 mt-1 truncate">
              {shop.paypal_payout_email || 'Chưa cấu hình'}
            </p>
          </div>
          <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200">
            <p className="text-[11px] text-slate-500">Phương thức xác thực bảo mật</p>
            <p className="font-bold text-slate-900 mt-1">
              {isGoogleAccount
                ? `OTP 6 chữ số qua Email (${userEmail || 'Google'})`
                : 'Mật khẩu tài khoản Chủ Shop'}
            </p>
          </div>
        </div>
      </div>

      <form
        onSubmit={handleSavePayPal}
        className="bg-white rounded-3xl border border-slate-200 p-6 shadow-2xs space-y-4"
      >
        <div>
          <h3 className="text-sm font-black text-slate-950 flex items-center gap-1.5">
            <Wallet size={16} className="text-[#003087]" /> Cập Nhật Email PayPal Nhận Tiền
          </h3>
          <p className="text-xs text-slate-500 mt-0.5">
            Admin FitVision 3D sẽ chuyển USD qua PayPal Payouts API trực tiếp vào địa chỉ email này khi đơn đủ điều kiện.
          </p>
        </div>

        <div>
          <label className="text-[11px] font-bold text-slate-800 block mb-1.5">
            Email PayPal nhận giải ngân *
          </label>
          <input
            type="email"
            required
            disabled={!isApproved}
            value={paypalEmail}
            onChange={(e) => setPaypalEmail(e.target.value)}
            placeholder="VD: sb-shop1@personal.example.com"
            className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white text-xs font-mono text-slate-950 outline-none focus:border-blue-600 disabled:bg-slate-100"
          />
        </div>

        {isGoogleAccount ? (
          <div className="space-y-2">
            <label className="text-[11px] font-bold text-slate-800 flex items-center gap-1">
              <Mail size={12} /> Mã OTP xác nhận 6 chữ số (Tài khoản Google) *
            </label>
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                type="text"
                inputMode="numeric"
                maxLength={6}
                required
                disabled={!isApproved}
                value={otpCode}
                onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                placeholder="Nhập 6 chữ số OTP đã gửi về Email"
                className="flex-1 px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white text-xs font-mono text-slate-950 outline-none focus:border-blue-600 disabled:bg-slate-100"
              />
              <button
                type="button"
                disabled={!isApproved || sendingOtp || otpCooldown > 0}
                onClick={() => void handleRequestOtp()}
                className="px-4 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 border border-slate-300 text-slate-900 text-xs font-bold cursor-pointer disabled:opacity-60 whitespace-nowrap"
              >
                {sendingOtp
                  ? 'Đang gửi...'
                  : otpCooldown > 0
                    ? `Gửi lại (${otpCooldown}s)`
                    : 'Gửi mã OTP'}
              </button>
            </div>
            {otpSentInfo && (
              <p className="text-[11px] font-semibold text-blue-700 bg-blue-50 border border-blue-200 rounded-xl px-3 py-2">
                {otpSentInfo}
              </p>
            )}
          </div>
        ) : (
          <div>
            <label className="text-[11px] font-bold text-slate-800 flex items-center gap-1 mb-1.5">
              <KeyRound size={12} /> Mật khẩu đăng nhập hiện tại để xác thực *
            </label>
            <input
              type="password"
              required
              disabled={!isApproved}
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              placeholder="Nhập mật khẩu tài khoản Shop"
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white text-xs text-slate-950 outline-none focus:border-blue-600 disabled:bg-slate-100"
            />
          </div>
        )}

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={!isApproved || saving}
            className="px-5 py-2.5 rounded-xl bg-[#003087] hover:bg-[#002366] disabled:opacity-60 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer transition-colors"
          >
            <Save size={14} /> {saving ? 'Đang lưu...' : 'Lưu Email PayPal'}
          </button>
        </div>
      </form>
    </div>
  );
};
