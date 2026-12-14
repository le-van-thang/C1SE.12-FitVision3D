import React, { useState, useEffect } from 'react';
import {
  Truck,
  CreditCard,
  ShieldCheck,
  Wrench,
  Save,
  KeyRound,
  LogOut,
  AlertTriangle,
  CheckCircle2,
  Loader2,
  Eye,
  EyeOff,
  RefreshCw,
} from 'lucide-react';
import { useI18n } from '@/i18n';
import {
  commerceApi,
  type AdminPayPalWalletsVerifyResponse,
  type PayPalPublicConfig,
} from '@/services/commerceApi';
import { authApi } from '@/services/authApi';
import type { PlatformConfig } from '@/services/platformConfig';

interface AdminSettingsTabProps {
  config: PlatformConfig;
  onSaveConfig: (next: PlatformConfig) => void;
  onToast: (type: 'success' | 'error', text: string) => void;
  onSignedOutAll: () => void;
}

export const AdminSettingsTab: React.FC<AdminSettingsTabProps> = ({
  config,
  onSaveConfig,
  onToast,
  onSignedOutAll,
}) => {
  const { t, locale } = useI18n();

  // 1. Commerce & Shipping Rules
  const [standardShippingFeeVnd, setStandardShippingFeeVnd] = useState(String(config.standardShippingFeeVnd));
  const [freeshipThresholdVnd, setFreeshipThresholdVnd] = useState(String(config.freeshipThresholdVnd));
  const [returnWindowDays, setReturnWindowDays] = useState(String(config.returnWindowDays));
  const [shopMaxProductsQuota, setShopMaxProductsQuota] = useState(String(config.shopMaxProductsQuota));
  const [tierSilverMinSpend, setTierSilverMinSpend] = useState(String(config.tierSilverMinSpend));
  const [tierGoldMinSpend, setTierGoldMinSpend] = useState(String(config.tierGoldMinSpend));
  const [tierVipMinSpend, setTierVipMinSpend] = useState(String(config.tierVipMinSpend));

  // 2. PayPal Marketplace Escrow Config (matches develop architecture)
  const [paypalVndRate, setPaypalVndRate] = useState(String(config.paypalVndRate));
  const [paypalPlatformFeePercent, setPaypalPlatformFeePercent] = useState(
    String(Math.round((config.paypalPlatformFeeRate ?? 0.05) * 10000) / 100)
  );
  const [paypalHoldDays, setPaypalHoldDays] = useState(String(config.paypalHoldDays));
  const [paypalLiveStatus, setPaypalLiveStatus] = useState<PayPalPublicConfig | null>(null);

  // 4. Maintenance Mode
  const [maintenanceMode, setMaintenanceMode] = useState(Boolean(config.maintenanceMode));
  const [aiMeasurementEnabled, setAiMeasurementEnabled] = useState(
    config.aiMeasurementEnabled !== undefined ? Boolean(config.aiMeasurementEnabled) : true
  );
  const [maintenanceMessageVi, setMaintenanceMessageVi] = useState(config.maintenanceMessageVi || '');
  const [maintenanceMessageEn, setMaintenanceMessageEn] = useState(config.maintenanceMessageEn || '');

  // 3. Admin Security (auth-service)
  const [admin2faEnabled, setAdmin2faEnabled] = useState(false);
  const [maxFailedLoginAttempts, setMaxFailedLoginAttempts] = useState('5');
  const [lockoutDurationMinutes, setLockoutDurationMinutes] = useState('15');
  const [loadingSecurity, setLoadingSecurity] = useState(true);
  const [savingSystem, setSavingSystem] = useState(false);
  const [savingSecurity, setSavingSecurity] = useState(false);

  // Admin Change Password & Logout All
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [showPasswords, setShowPasswords] = useState(false);
  const [changingPassword, setChangingPassword] = useState(false);
  const [loggingOutAll, setLoggingOutAll] = useState(false);
  const [syncingFxRate, setSyncingFxRate] = useState(false);
  const [fxSyncNote, setFxSyncNote] = useState<string | null>(null);
  const [verifyingWallets, setVerifyingWallets] = useState(false);
  const [walletAudit, setWalletAudit] = useState<AdminPayPalWalletsVerifyResponse | null>(null);
  const [disbursePopupMuted, setDisbursePopupMuted] = useState<boolean>(() => {
    try {
      return typeof window !== 'undefined' && window.localStorage.getItem('fv3d_admin_skip_payout_wallet_confirm') === 'true';
    } catch {
      return false;
    }
  });

  const handleVerifyPayPalWallets = async () => {
    setVerifyingWallets(true);
    try {
      const res = await commerceApi.verifyAdminPayPalWallets();
      if (!res.success || !res.data) {
        onToast(
          'error',
          res.error?.message ||
            (locale === 'vi'
              ? 'Không thể kiểm tra kết nối và danh sách ví PayPal.'
              : 'Failed to verify PayPal connection and shop wallets.')
        );
        return;
      }
      setWalletAudit(res.data);
      const issues = res.data.summary.warningCount + res.data.summary.missingOrInvalidCount;
      if (!res.data.platform.connected) {
        onToast(
          'error',
          res.data.platform.errorMessage ||
            (locale === 'vi' ? 'Ví PayPal của sàn chưa kết nối được OAuth.' : 'Platform PayPal OAuth failed.')
        );
      } else if (issues > 0) {
        onToast(
          'error',
          locale === 'vi'
            ? `Ví sàn OK, nhưng phát hiện ${issues} gian hàng có ví PayPal thiếu/mẫu dễ bị kẹt giải ngân.`
            : `Platform wallet OK, but ${issues} shop(s) have missing/placeholder PayPal wallets.`
        );
      } else {
        onToast(
          'success',
          locale === 'vi'
            ? `Kiểm tra hoàn tất: Ví sàn PayPal kết nối tốt và ${res.data.summary.validCount}/${res.data.summary.totalShops} ví gian hàng hợp lệ.`
            : `Verified: Platform PayPal connected and ${res.data.summary.validCount}/${res.data.summary.totalShops} shop wallets valid.`
        );
      }
    } finally {
      setVerifyingWallets(false);
    }
  };

  const handleResetDisburseWalletPopup = () => {
    try {
      window.localStorage.removeItem('fv3d_admin_skip_payout_wallet_confirm');
    } catch {
      // ignore storage errors
    }
    setDisbursePopupMuted(false);
    onToast(
      'success',
      locale === 'vi'
        ? 'Đã bật lại thông báo nhắc kiểm tra ví PayPal trước khi giải ngân.'
        : 'Re-enabled the PayPal wallet check confirmation popup before disbursement.'
    );
  };

  const handleSyncLiveExchangeRate = async () => {
    setSyncingFxRate(true);
    try {
      const res = await commerceApi.getLiveExchangeRate();
      if (!res.success || !res.data) {
        onToast('error', res.error?.message || (locale === 'vi' ? 'Không thể lấy tỷ giá thị trường.' : 'Failed to fetch live exchange rate.'));
        return;
      }
      setPaypalVndRate(String(res.data.rateVnd));
      const note = res.data.isFallback
        ? locale === 'vi'
          ? `Đang dùng tỷ giá dự phòng: ${res.data.rateVnd.toLocaleString('vi-VN')} ₫/USD`
          : `Using fallback rate: ${res.data.rateVnd.toLocaleString('en-US')} VND/USD`
        : locale === 'vi'
          ? `Tỷ giá live (${res.data.source}): ${res.data.rateVnd.toLocaleString('vi-VN')} ₫/USD — bấm Lưu để áp dụng`
          : `Live rate (${res.data.source}): ${res.data.rateVnd.toLocaleString('en-US')} VND/USD — click Save to apply`;
      setFxSyncNote(note);
      onToast('success', note);
    } finally {
      setSyncingFxRate(false);
    }
  };

  useEffect(() => {
    setStandardShippingFeeVnd(String(config.standardShippingFeeVnd));
    setFreeshipThresholdVnd(String(config.freeshipThresholdVnd));
    setReturnWindowDays(String(config.returnWindowDays));
    setShopMaxProductsQuota(String(config.shopMaxProductsQuota));
    setTierSilverMinSpend(String(config.tierSilverMinSpend));
    setTierGoldMinSpend(String(config.tierGoldMinSpend));
    setTierVipMinSpend(String(config.tierVipMinSpend));
    setPaypalVndRate(String(config.paypalVndRate));
    setPaypalPlatformFeePercent(String(Math.round((config.paypalPlatformFeeRate ?? 0.05) * 10000) / 100));
    setPaypalHoldDays(String(config.paypalHoldDays));
    setMaintenanceMode(Boolean(config.maintenanceMode));
    setAiMeasurementEnabled(
      config.aiMeasurementEnabled !== undefined ? Boolean(config.aiMeasurementEnabled) : true
    );
    setMaintenanceMessageVi(config.maintenanceMessageVi || '');
    setMaintenanceMessageEn(config.maintenanceMessageEn || '');
  }, [config]);

  useEffect(() => {
    let active = true;
    setLoadingSecurity(true);
    authApi
      .getAdminSecuritySettings()
      .then((res) => {
        if (!active || !res.success || !res.data) return;
        setAdmin2faEnabled(Boolean(res.data.admin2faEnabled));
        setMaxFailedLoginAttempts(String(res.data.maxFailedLoginAttempts));
        setLockoutDurationMinutes(String(res.data.lockoutDurationMinutes));
      })
      .finally(() => {
        if (active) setLoadingSecurity(false);
      });
    commerceApi.getPayPalConfig().then((res) => {
      if (active && res.success && res.data) {
        setPaypalLiveStatus(res.data);
      }
    });
    return () => {
      active = false;
    };
  }, []);

  const handleSaveSystemSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingSystem(true);
    try {
      const payload = {
        standardShippingFeeVnd: Number(standardShippingFeeVnd),
        freeshipThresholdVnd: Number(freeshipThresholdVnd),
        returnWindowDays: Number(returnWindowDays),
        shopMaxProductsQuota: Number(shopMaxProductsQuota),
        tierSilverMinSpend: Number(tierSilverMinSpend),
        tierGoldMinSpend: Number(tierGoldMinSpend),
        tierVipMinSpend: Number(tierVipMinSpend),
        paypalVndRate: Number(paypalVndRate),
        paypalPlatformFeeRate: Number(paypalPlatformFeePercent) / 100,
        paypalHoldDays: Number(paypalHoldDays),
        maintenanceMode,
        aiMeasurementEnabled,
        maintenanceMessageVi: maintenanceMessageVi.trim(),
        maintenanceMessageEn: maintenanceMessageEn.trim(),
      };
      const res = await commerceApi.saveSystemSettings(payload);
      if (!res.success) {
        onToast('error', res.error?.message || t('adminSettings.saveError'));
        return;
      }
      onSaveConfig({
        ...config,
        ...payload,
      });
      onToast('success', t('adminSettings.toastSystemSaved'));
    } finally {
      setSavingSystem(false);
    }
  };

  const handleSaveSecuritySettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingSecurity(true);
    try {
      const res = await authApi.updateAdminSecuritySettings({
        admin2faEnabled,
        maxFailedLoginAttempts: Number(maxFailedLoginAttempts),
        lockoutDurationMinutes: Number(lockoutDurationMinutes),
      });
      if (!res.success) {
        onToast('error', res.error?.message || t('adminSettings.saveError'));
        return;
      }
      onToast('success', t('adminSettings.toastSecuritySaved'));
    } finally {
      setSavingSecurity(false);
    }
  };

  const handleChangeAdminPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentPassword.trim() || !newPassword.trim()) {
      onToast('error', t('adminSettings.passwordRequiredError'));
      return;
    }
    if (newPassword !== confirmNewPassword) {
      onToast('error', t('adminSettings.passwordMismatchError'));
      return;
    }
    setChangingPassword(true);
    try {
      const res = await authApi.changePassword({
        currentPassword,
        newPassword,
        confirmNewPassword,
      });
      if (!res.success) {
        onToast('error', res.error?.message || t('adminSettings.saveError'));
        return;
      }
      setCurrentPassword('');
      setNewPassword('');
      setConfirmNewPassword('');
      onToast('success', res.data?.message || t('adminSettings.toastPasswordChanged'));
    } finally {
      setChangingPassword(false);
    }
  };

  const handleLogoutAllAdminSessions = async () => {
    setLoggingOutAll(true);
    try {
      const res = await authApi.logoutAll();
      if (!res.success) {
        onToast('error', res.error?.message || t('adminSettings.saveError'));
        return;
      }
      onToast('success', t('adminSettings.toastLoggedOutAll'));
      onSignedOutAll();
    } finally {
      setLoggingOutAll(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Form 1: Platform Commerce, Payment Gateway & Maintenance Mode (commerce-service) */}
      <form onSubmit={handleSaveSystemSettings} className="space-y-6">
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
          {/* 1. Platform Commerce & Shipping Policy */}
          <section className="rounded-2xl bg-white border border-slate-200/90 p-5 shadow-xs space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-xl bg-blue-50 border border-blue-200 flex items-center justify-center text-blue-600">
                  <Truck size={16} />
                </div>
                <div>
                  <h3 className="text-sm font-extrabold text-[#14161A]">
                    {t('adminSettings.commerceRulesTitle')}
                  </h3>
                  <p className="text-[11px] text-slate-500">{t('adminSettings.commerceRulesSub')}</p>
                </div>
              </div>
              <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded-full bg-blue-50 text-blue-700 border border-blue-200">
                P0
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">
                  {t('adminSettings.standardShippingLabel')}
                </label>
                <div className="relative">
                  <input
                    type="number"
                    min={0}
                    max={500000}
                    value={standardShippingFeeVnd}
                    onChange={(e) => setStandardShippingFeeVnd(e.target.value)}
                    className="w-full h-9 pl-3 pr-7 rounded-xl bg-[#F7F7F5] border border-slate-200 text-xs font-mono text-slate-900 focus:bg-white focus:border-blue-500 focus:outline-none"
                  />
                  <span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[11px] font-bold text-slate-400">₫</span>
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">
                  {t('adminSettings.freeshipThresholdLabel')}
                </label>
                <div className="relative">
                  <input
                    type="number"
                    min={0}
                    max={50000000}
                    value={freeshipThresholdVnd}
                    onChange={(e) => setFreeshipThresholdVnd(e.target.value)}
                    className="w-full h-9 pl-3 pr-7 rounded-xl bg-[#F7F7F5] border border-slate-200 text-xs font-mono text-slate-900 focus:bg-white focus:border-blue-500 focus:outline-none"
                  />
                  <span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[11px] font-bold text-slate-400">₫</span>
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">
                  {t('adminSettings.returnWindowLabel')}
                </label>
                <input
                  type="number"
                  min={1}
                  max={90}
                  value={returnWindowDays}
                  onChange={(e) => setReturnWindowDays(e.target.value)}
                  className="w-full h-9 px-3 rounded-xl bg-[#F7F7F5] border border-slate-200 text-xs font-mono text-slate-900 focus:bg-white focus:border-blue-500 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">
                  {t('adminSettings.shopQuotaLabel')}
                </label>
                <input
                  type="number"
                  min={1}
                  max={1000}
                  value={shopMaxProductsQuota}
                  onChange={(e) => setShopMaxProductsQuota(e.target.value)}
                  className="w-full h-9 px-3 rounded-xl bg-[#F7F7F5] border border-slate-200 text-xs font-mono text-slate-900 focus:bg-white focus:border-blue-500 focus:outline-none"
                />
              </div>
            </div>

            <div className="pt-2 border-t border-slate-100">
              <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-2">
                {t('adminSettings.vipThresholdsTitle')}
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <div>
                  <label className="block text-[10.5px] font-bold text-slate-600 mb-1">
                    {t('adminSettings.tierSilverLabel')}
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={tierSilverMinSpend}
                    onChange={(e) => setTierSilverMinSpend(e.target.value)}
                    className="w-full h-9 px-3 rounded-xl bg-[#F7F7F5] border border-slate-200 text-xs font-mono text-slate-900 focus:bg-white focus:border-blue-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[10.5px] font-bold text-amber-700 mb-1">
                    {t('adminSettings.tierGoldLabel')}
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={tierGoldMinSpend}
                    onChange={(e) => setTierGoldMinSpend(e.target.value)}
                    className="w-full h-9 px-3 rounded-xl bg-[#F7F7F5] border border-slate-200 text-xs font-mono text-slate-900 focus:bg-white focus:border-blue-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[10.5px] font-bold text-indigo-700 mb-1">
                    {t('adminSettings.tierVipLabel')}
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={tierVipMinSpend}
                    onChange={(e) => setTierVipMinSpend(e.target.value)}
                    className="w-full h-9 px-3 rounded-xl bg-[#F7F7F5] border border-slate-200 text-xs font-mono text-slate-900 focus:bg-white focus:border-blue-500 focus:outline-none"
                  />
                </div>
              </div>
            </div>
          </section>

          {/* 2. Payment Gateway & VietQR */}
          <section className="rounded-2xl bg-white border border-slate-200/90 p-5 shadow-xs space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-xl bg-emerald-50 border border-emerald-200 flex items-center justify-center text-emerald-600">
                  <CreditCard size={16} />
                </div>
                <div>
                  <h3 className="text-sm font-extrabold text-[#14161A]">
                    {t('adminSettings.paymentGatewayTitle')}
                  </h3>
                  <p className="text-[11px] text-slate-500">{t('adminSettings.paymentGatewaySub')}</p>
                </div>
              </div>
              <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">
                P0
              </span>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-xl bg-[#F7F7F5] border border-slate-200">
              <div className="text-xs">
                <span className="font-bold text-slate-800">{t('adminSettings.paypalStatusLabel')}: </span>
                <span
                  className={`font-mono font-bold ${
                    paypalLiveStatus?.configured ? 'text-emerald-700' : 'text-amber-700'
                  }`}
                >
                  {paypalLiveStatus?.configured
                    ? `${t('adminSettings.paypalConnected')} (${(paypalLiveStatus.mode || 'sandbox').toUpperCase()})`
                    : t('adminSettings.paypalNotConfigured')}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-[10.5px] font-mono text-slate-500 hidden sm:inline">
                  PayPal Orders v2 + Payouts Escrow
                </span>
                <button
                  type="button"
                  disabled={verifyingWallets}
                  onClick={() => void handleVerifyPayPalWallets()}
                  className="inline-flex items-center gap-1.5 text-[11px] font-bold text-[#003087] hover:text-white bg-blue-50 hover:bg-[#003087] border border-blue-200 px-2.5 py-1 rounded-lg cursor-pointer disabled:opacity-50 transition"
                >
                  {verifyingWallets ? <Loader2 size={12} className="animate-spin" /> : <ShieldCheck size={12} />}
                  <span>{locale === 'vi' ? 'Kiểm tra tài khoản ví PayPal' : 'Verify PayPal Wallets'}</span>
                </button>
              </div>
            </div>

            {walletAudit && (
              <div className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/80 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs font-bold">
                    {walletAudit.platform.connected ? (
                      <CheckCircle2 size={15} className="text-emerald-600 shrink-0" />
                    ) : (
                      <AlertTriangle size={15} className="text-rose-600 shrink-0" />
                    )}
                    <span className={walletAudit.platform.connected ? 'text-emerald-800' : 'text-rose-700'}>
                      {walletAudit.platform.connected
                        ? locale === 'vi'
                          ? `Ví sàn PayPal (${walletAudit.platform.mode.toUpperCase()}) xác thực OAuth thành công`
                          : `Platform PayPal (${walletAudit.platform.mode.toUpperCase()}) OAuth verified`
                        : walletAudit.platform.errorMessage ||
                          (locale === 'vi' ? 'Lỗi kết nối ví PayPal sàn' : 'Platform PayPal connection failed')}
                    </span>
                  </div>
                  <span className="text-[10px] font-mono text-slate-500">
                    Client ID: {walletAudit.platform.clientIdMasked || 'N/A'}
                  </span>
                </div>

                <div className="flex flex-wrap gap-2 text-[10.5px] font-bold">
                  <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800">
                    {locale === 'vi' ? 'Hợp lệ' : 'Valid'}: {walletAudit.summary.validCount}/{walletAudit.summary.totalShops}
                  </span>
                  {walletAudit.summary.warningCount > 0 && (
                    <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800">
                      {locale === 'vi' ? 'Cảnh báo ví mẫu / dễ kẹt' : 'Placeholder warning'}: {walletAudit.summary.warningCount}
                    </span>
                  )}
                  {walletAudit.summary.missingOrInvalidCount > 0 && (
                    <span className="px-2 py-0.5 rounded-full bg-rose-100 text-rose-800">
                      {locale === 'vi' ? 'Thiếu / sai ví' : 'Missing / invalid'}: {walletAudit.summary.missingOrInvalidCount}
                    </span>
                  )}
                </div>

                {walletAudit.shops.length > 0 && (
                  <div className="space-y-1.5 max-h-48 overflow-y-auto pr-1">
                    {walletAudit.shops.map((sw) => {
                      const badgeStyle =
                        sw.check.severity === 'ok'
                          ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                          : sw.check.severity === 'warning'
                            ? 'bg-amber-50 text-amber-800 border-amber-200'
                            : 'bg-rose-50 text-rose-700 border-rose-200';
                      const badgeText =
                        sw.check.severity === 'ok'
                          ? locale === 'vi'
                            ? 'Hợp lệ'
                            : 'Valid'
                          : sw.check.severity === 'warning'
                            ? locale === 'vi'
                              ? 'Ví mẫu (dễ kẹt)'
                              : 'Placeholder'
                            : locale === 'vi'
                              ? 'Thiếu / Lỗi'
                              : 'Missing / Invalid';
                      return (
                        <div
                          key={sw.shopId}
                          className="p-2.5 rounded-lg bg-white border border-slate-200 flex flex-col gap-1"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="min-w-0">
                              <span className="text-xs font-bold text-slate-900">{sw.shopName}</span>
                              <span className="ml-2 text-[11px] font-mono text-slate-600 break-all">
                                {sw.paypalPayoutEmail || (locale === 'vi' ? '(Chưa gắn ví PayPal)' : '(No PayPal email)')}
                              </span>
                            </div>
                            <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full border shrink-0 ${badgeStyle}`}>
                              {badgeText}
                            </span>
                          </div>
                          {sw.check.severity !== 'ok' && (
                            <p className="text-[11px] text-amber-800 leading-snug">
                              {locale === 'vi' ? sw.check.reasonVi : sw.check.reasonEn}
                            </p>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {disbursePopupMuted && (
              <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl bg-amber-50 border border-amber-200 text-[11px] text-amber-900">
                <span>
                  {locale === 'vi'
                    ? 'Popup nhắc kiểm tra ví PayPal trước khi giải ngân hiện đang được tắt.'
                    : 'Pre-disbursement PayPal wallet check popup is currently muted.'}
                </span>
                <button
                  type="button"
                  onClick={handleResetDisburseWalletPopup}
                  className="font-bold text-amber-900 underline hover:text-slate-950 cursor-pointer"
                >
                  {locale === 'vi' ? 'Bật lại thông báo' : 'Re-enable popup'}
                </button>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <div className="flex items-center justify-between gap-1 mb-1">
                  <label className="block text-[11px] font-bold text-slate-600">
                    {t('adminSettings.paypalVndRateLabel')}
                  </label>
                  <button
                    type="button"
                    disabled={syncingFxRate}
                    onClick={handleSyncLiveExchangeRate}
                    className="inline-flex items-center gap-1 text-[10px] font-bold text-blue-700 hover:text-blue-900 bg-blue-50 hover:bg-blue-100 border border-blue-200 px-1.5 py-0.5 rounded-md cursor-pointer disabled:opacity-50 transition"
                    title={locale === 'vi' ? 'Lấy tỷ giá USD/VND trực tiếp từ thị trường' : 'Sync live USD/VND market rate'}
                  >
                    <RefreshCw size={10} className={syncingFxRate ? 'animate-spin' : ''} />
                    <span>{locale === 'vi' ? 'Tỷ giá live' : 'Sync live'}</span>
                  </button>
                </div>
                <div className="relative">
                  <input
                    type="number"
                    min={15000}
                    max={40000}
                    value={paypalVndRate}
                    onChange={(e) => setPaypalVndRate(e.target.value)}
                    className="w-full h-9 pl-3 pr-7 rounded-xl bg-[#F7F7F5] border border-slate-200 text-xs font-mono text-slate-900 focus:bg-white focus:border-blue-500 focus:outline-none"
                  />
                  <span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[11px] font-bold text-slate-400">₫</span>
                </div>
                {fxSyncNote && (
                  <p className="text-[10px] text-emerald-700 font-medium mt-1 leading-tight">{fxSyncNote}</p>
                )}
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">
                  {t('adminSettings.paypalFeePercentLabel')}
                </label>
                <div className="relative">
                  <input
                    type="number"
                    min={0}
                    max={30}
                    step="0.1"
                    value={paypalPlatformFeePercent}
                    onChange={(e) => setPaypalPlatformFeePercent(e.target.value)}
                    className="w-full h-9 pl-3 pr-7 rounded-xl bg-[#F7F7F5] border border-slate-200 text-xs font-mono text-slate-900 focus:bg-white focus:border-blue-500 focus:outline-none"
                  />
                  <span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[11px] font-bold text-slate-400">%</span>
                </div>
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">
                  {t('adminSettings.paypalHoldDaysLabel')}
                </label>
                <input
                  type="number"
                  min={0}
                  max={30}
                  value={paypalHoldDays}
                  onChange={(e) => setPaypalHoldDays(e.target.value)}
                  className="w-full h-9 px-3 rounded-xl bg-[#F7F7F5] border border-slate-200 text-xs font-mono text-slate-900 focus:bg-white focus:border-blue-500 focus:outline-none"
                />
              </div>
            </div>

            {/* 4. System Operations & Maintenance Mode */}
            <div className="pt-3 border-t border-slate-100 space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Wrench size={15} className="text-amber-600" />
                  <h4 className="text-xs font-extrabold text-[#14161A]">
                    {t('adminSettings.maintenanceTitle')}
                  </h4>
                </div>
                <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200">
                  P1
                </span>
              </div>

              <label
                className={`flex items-center justify-between p-3 rounded-xl border cursor-pointer transition ${
                  aiMeasurementEnabled
                    ? 'bg-emerald-50 border-emerald-200'
                    : 'bg-amber-50 border-amber-300'
                }`}
              >
                <div>
                  <span className="text-xs font-bold text-slate-900 block">
                    {t('adminSettings.aiMeasurementToggleLabel')}
                  </span>
                  <span className="text-[11px] text-slate-600">
                    {aiMeasurementEnabled
                      ? t('adminSettings.aiMeasurementToggleOnSub')
                      : t('adminSettings.aiMeasurementToggleOffSub')}
                  </span>
                </div>
                <input
                  type="checkbox"
                  checked={aiMeasurementEnabled}
                  onChange={(e) => setAiMeasurementEnabled(e.target.checked)}
                  className="w-4 h-4 accent-emerald-600 cursor-pointer shrink-0 ml-3"
                />
              </label>

              <label
                className={`flex items-center justify-between p-3 rounded-xl border cursor-pointer transition ${
                  maintenanceMode
                    ? 'bg-rose-50 border-rose-300'
                    : 'bg-[#F7F7F5] border-slate-200'
                }`}
              >
                <div>
                  <span className="text-xs font-bold text-slate-900 block">
                    {t('adminSettings.maintenanceToggleLabel')}
                  </span>
                  <span className="text-[11px] text-slate-500">
                    {t('adminSettings.maintenanceToggleSub')}
                  </span>
                </div>
                <input
                  type="checkbox"
                  checked={maintenanceMode}
                  onChange={(e) => setMaintenanceMode(e.target.checked)}
                  className="w-4 h-4 accent-rose-600 cursor-pointer shrink-0 ml-3"
                />
              </label>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[10.5px] font-bold text-slate-600 mb-1">
                    {t('adminSettings.maintenanceMsgViLabel')}
                  </label>
                  <textarea
                    rows={2}
                    value={maintenanceMessageVi}
                    onChange={(e) => setMaintenanceMessageVi(e.target.value)}
                    className="w-full p-2.5 rounded-xl bg-[#F7F7F5] border border-slate-200 text-xs text-slate-900 focus:bg-white focus:border-blue-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[10.5px] font-bold text-slate-600 mb-1">
                    {t('adminSettings.maintenanceMsgEnLabel')}
                  </label>
                  <textarea
                    rows={2}
                    value={maintenanceMessageEn}
                    onChange={(e) => setMaintenanceMessageEn(e.target.value)}
                    className="w-full p-2.5 rounded-xl bg-[#F7F7F5] border border-slate-200 text-xs text-slate-900 focus:bg-white focus:border-blue-500 focus:outline-none"
                  />
                </div>
              </div>

              {maintenanceMode && (
                <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-[11px] text-amber-900 flex items-start gap-2">
                  <AlertTriangle size={14} className="text-amber-600 shrink-0 mt-0.5" />
                  <span>
                    {locale === 'en' ? maintenanceMessageEn : maintenanceMessageVi}
                  </span>
                </div>
              )}
            </div>
          </section>
        </div>

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={savingSystem}
            className="px-5 h-10 rounded-xl bg-[#14171C] hover:bg-blue-600 disabled:opacity-60 text-white font-bold text-xs flex items-center gap-2 cursor-pointer border-0 transition shadow-xs"
          >
            {savingSystem ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}
            <span>{t('adminSettings.saveSystemBtn')}</span>
          </button>
        </div>
      </form>

      {/* Section 3: Admin Security & Access Control (auth-service) */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
        <form
          onSubmit={handleSaveSecuritySettings}
          className="rounded-2xl bg-white border border-slate-200/90 p-5 shadow-xs space-y-4"
        >
          <div className="flex items-center justify-between border-b border-slate-100 pb-3">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-xl bg-indigo-50 border border-indigo-200 flex items-center justify-center text-indigo-600">
                <ShieldCheck size={16} />
              </div>
              <div>
                <h3 className="text-sm font-extrabold text-[#14161A]">
                  {t('adminSettings.securityPolicyTitle')}
                </h3>
                <p className="text-[11px] text-slate-500">{t('adminSettings.securityPolicySub')}</p>
              </div>
            </div>
            <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200">
              P0
            </span>
          </div>

          {loadingSecurity ? (
            <div className="py-6 flex items-center justify-center gap-2 text-xs text-slate-500">
              <Loader2 size={14} className="animate-spin" />
              <span>{t('adminSettings.loadingSecurity')}</span>
            </div>
          ) : (
            <>
              <label className="flex items-center justify-between p-3.5 rounded-xl bg-[#F7F7F5] border border-slate-200 cursor-pointer">
                <div>
                  <span className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                    {admin2faEnabled && <CheckCircle2 size={13} className="text-emerald-600" />}
                    <span>{t('adminSettings.admin2faToggleLabel')}</span>
                  </span>
                  <span className="text-[11px] text-slate-500 block mt-0.5">
                    {t('adminSettings.admin2faToggleSub')}
                  </span>
                </div>
                <input
                  type="checkbox"
                  checked={admin2faEnabled}
                  onChange={(e) => setAdmin2faEnabled(e.target.checked)}
                  className="w-4 h-4 accent-indigo-600 cursor-pointer shrink-0 ml-3"
                />
              </label>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">
                    {t('adminSettings.maxFailedAttemptsLabel')}
                  </label>
                  <input
                    type="number"
                    min={3}
                    max={20}
                    value={maxFailedLoginAttempts}
                    onChange={(e) => setMaxFailedLoginAttempts(e.target.value)}
                    className="w-full h-9 px-3 rounded-xl bg-[#F7F7F5] border border-slate-200 text-xs font-mono text-slate-900 focus:bg-white focus:border-indigo-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">
                    {t('adminSettings.lockoutMinutesLabel')}
                  </label>
                  <input
                    type="number"
                    min={5}
                    max={120}
                    value={lockoutDurationMinutes}
                    onChange={(e) => setLockoutDurationMinutes(e.target.value)}
                    className="w-full h-9 px-3 rounded-xl bg-[#F7F7F5] border border-slate-200 text-xs font-mono text-slate-900 focus:bg-white focus:border-indigo-500 focus:outline-none"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={savingSecurity}
                className="w-full h-10 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 text-white font-bold text-xs flex items-center justify-center gap-2 cursor-pointer border-0 transition"
              >
                {savingSecurity ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}
                <span>{t('adminSettings.saveSecurityBtn')}</span>
              </button>
            </>
          )}
        </form>

        {/* Admin Password & Session Management */}
        <div className="rounded-2xl bg-white border border-slate-200/90 p-5 shadow-xs space-y-4">
          <div className="flex items-center justify-between border-b border-slate-100 pb-3">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-xl bg-rose-50 border border-rose-200 flex items-center justify-center text-rose-600">
                <KeyRound size={16} />
              </div>
              <div>
                <h3 className="text-sm font-extrabold text-[#14161A]">
                  {t('adminSettings.adminAccountSecurityTitle')}
                </h3>
                <p className="text-[11px] text-slate-500">{t('adminSettings.adminAccountSecuritySub')}</p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setShowPasswords((v) => !v)}
              className="p-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-600 border-0 cursor-pointer"
              title={t('adminSettings.togglePasswordVisibility')}
            >
              {showPasswords ? <EyeOff size={14} /> : <Eye size={14} />}
            </button>
          </div>

          <form onSubmit={handleChangeAdminPassword} className="space-y-2.5">
            <input
              type={showPasswords ? 'text' : 'password'}
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              placeholder={t('adminSettings.currentPasswordPlaceholder')}
              className="w-full h-9 px-3 rounded-xl bg-[#F7F7F5] border border-slate-200 text-xs text-slate-900 focus:bg-white focus:border-blue-500 focus:outline-none"
            />
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <input
                type={showPasswords ? 'text' : 'password'}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder={t('adminSettings.newPasswordPlaceholder')}
                className="w-full h-9 px-3 rounded-xl bg-[#F7F7F5] border border-slate-200 text-xs text-slate-900 focus:bg-white focus:border-blue-500 focus:outline-none"
              />
              <input
                type={showPasswords ? 'text' : 'password'}
                value={confirmNewPassword}
                onChange={(e) => setConfirmNewPassword(e.target.value)}
                placeholder={t('adminSettings.confirmPasswordPlaceholder')}
                className="w-full h-9 px-3 rounded-xl bg-[#F7F7F5] border border-slate-200 text-xs text-slate-900 focus:bg-white focus:border-blue-500 focus:outline-none"
              />
            </div>
            <div className="flex flex-wrap gap-2 pt-1">
              <button
                type="submit"
                disabled={changingPassword}
                className="flex-1 h-9 rounded-xl bg-[#14171C] hover:bg-blue-600 disabled:opacity-60 text-white font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer border-0 transition"
              >
                {changingPassword ? <Loader2 size={13} className="animate-spin" /> : <KeyRound size={13} />}
                <span>{t('adminSettings.changePasswordBtn')}</span>
              </button>
              <button
                type="button"
                disabled={loggingOutAll}
                onClick={handleLogoutAllAdminSessions}
                className="px-4 h-9 rounded-xl bg-rose-50 hover:bg-rose-100 disabled:opacity-60 text-rose-700 border border-rose-200 font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer transition"
              >
                {loggingOutAll ? <Loader2 size={13} className="animate-spin" /> : <LogOut size={13} />}
                <span>{t('adminSettings.logoutAllBtn')}</span>
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
};
