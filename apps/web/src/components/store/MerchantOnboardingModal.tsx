import React, { useState, useRef, useEffect } from 'react';
import {
  X,
  Store as StoreIcon,
  Phone,
  MapPin,
  AlertCircle,
  ShieldCheck,
  CheckCircle2,
  Mail,
  Lock,
  UserCheck,
  Wallet,
} from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { useI18n } from '@/i18n';
import { authApi } from '@/services/authApi';
import { showGlobalToast } from '@/components/common/GlobalToastHost';

export const MerchantOnboardingModal: React.FC = () => {
  const { isOnboardingModalOpen, closeOnboarding, openSignIn } = useAuth();
  const { t } = useI18n();

  const [businessEmail, setBusinessEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [brandName, setBrandName] = useState('');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [tagline, setTagline] = useState('');
  const [paypalPayoutEmail, setPaypalPayoutEmail] = useState('');

  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [submittedResult, setSubmittedResult] = useState<{
    email: string;
    shopName: string;
    paypalEmail?: string;
  } | null>(null);

  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (isOnboardingModalOpen) {
      setErrorMessage(null);
      setSubmittedResult(null);
      return;
    }
    setBusinessEmail('');
    setPassword('');
    setConfirmPassword('');
    setFullName('');
    setBrandName('');
    setPhone('');
    setAddress('');
    setTagline('');
    setPaypalPayoutEmail('');
    setErrorMessage(null);
    setLoading(false);
    setSubmittedResult(null);
  }, [isOnboardingModalOpen]);

  if (!isOnboardingModalOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(businessEmail.trim())) {
      setErrorMessage(t('merchantOnboardW2.errInvalidEmail'));
      return;
    }
    if (!/^(?=.*[!@#$%^&*()_+\-=[\]{}|;:,.<>?]).{6,32}$/.test(password)) {
      setErrorMessage(t('merchantOnboardW2.errPasswordRule'));
      return;
    }
    if (password !== confirmPassword) {
      setErrorMessage(t('merchantOnboardW2.errPasswordMismatch'));
      return;
    }
    if (fullName.trim().length < 2) {
      setErrorMessage(t('merchantOnboardW2.errFullName'));
      return;
    }
    if (brandName.trim().length < 3) {
      setErrorMessage(t('merchantOnboardW2.errBrandName'));
      return;
    }
    if (!/^(84|0)[35789][0-9]{8}$/.test(phone.trim())) {
      setErrorMessage(t('merchantOnboardW2.errPhone'));
      return;
    }
    if (address.trim().length < 10) {
      setErrorMessage(t('merchantOnboardW2.errAddress'));
      return;
    }
    if (paypalPayoutEmail.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(paypalPayoutEmail.trim())) {
      setErrorMessage(t('merchantOnboardW2.errPaypalEmail'));
      return;
    }

    setLoading(true);
    const res = await authApi.registerShop({
      email: businessEmail.trim().toLowerCase(),
      password,
      confirmPassword,
      fullName: fullName.trim(),
      shopName: brandName.trim(),
      phoneNumber: phone.trim(),
      shopAddress: address.trim(),
      paypalPayoutEmail: paypalPayoutEmail.trim().toLowerCase() || undefined,
      tagline: tagline.trim() || undefined,
    });
    setLoading(false);

    if (!res.success || !res.data) {
      setErrorMessage(res.error?.message || t('merchantOnboardW2.errSubmitFailed'));
      scrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }

    setSubmittedResult({
      email: res.data.email,
      shopName: brandName.trim(),
      paypalEmail: paypalPayoutEmail.trim() || undefined,
    });
    showGlobalToast({
      type: 'success',
      title: t('merchantOnboardW2.toastSuccessTitle'),
      message: t('merchantOnboardW2.toastSuccessMsg'),
    });
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/65 backdrop-blur-xs">
      <div className="relative w-full max-w-xl bg-white rounded-3xl shadow-2xl border border-slate-200 overflow-hidden flex flex-col max-h-[92vh]">
        <div className="px-6 py-5 bg-gradient-to-r from-[#14171C] via-slate-900 to-blue-950 text-white flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-blue-500/20 border border-blue-400/30 flex items-center justify-center">
              <StoreIcon size={20} className="text-blue-300" />
            </div>
            <div>
              <h2 className="text-base font-black tracking-tight">{t('merchantOnboardW2.modalTitle')}</h2>
              <p className="text-[11px] text-slate-300">
                {t('merchantOnboardW2.modalSubtitle')}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={closeOnboarding}
            className="p-2 rounded-xl bg-white/10 hover:bg-white/20 text-white cursor-pointer"
            aria-label={t('merchantOnboardW2.closeAria')}
          >
            <X size={18} />
          </button>
        </div>

        <div ref={scrollRef} className="flex-1 overflow-y-auto p-6 space-y-4">
          {submittedResult ? (
            <div className="text-center space-y-4 py-4">
              <div className="w-14 h-14 rounded-2xl bg-emerald-100 text-emerald-700 flex items-center justify-center mx-auto">
                <CheckCircle2 size={30} />
              </div>
              <div>
                <h3 className="text-lg font-black text-slate-900">{t('merchantOnboardW2.submittedTitle')}</h3>
                <p className="text-xs text-slate-600 mt-1">
                  {t('merchantOnboardW2.submittedDesc', {
                    shopName: submittedResult.shopName,
                    email: submittedResult.email,
                  })}
                </p>
              </div>
              {submittedResult.paypalEmail && (
                <div className="p-3 rounded-xl bg-blue-50 border border-blue-200 text-xs text-blue-900">
                  {t('merchantOnboardW2.paypalBoundLabel')} <b className="font-mono">{submittedResult.paypalEmail}</b>
                </div>
              )}
              <div className="flex gap-2 justify-center pt-2">
                <button
                  type="button"
                  onClick={() => {
                    closeOnboarding();
                    openSignIn();
                  }}
                  className="px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-black cursor-pointer"
                >
                  {t('merchantOnboardW2.signInSellerBtn')}
                </button>
                <button
                  type="button"
                  onClick={closeOnboarding}
                  className="px-5 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-bold cursor-pointer"
                >
                  {t('merchantOnboardW2.closeBtn')}
                </button>
              </div>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4">
              {errorMessage && (
                <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-bold flex items-center gap-2">
                  <AlertCircle size={15} className="shrink-0" />
                  <span>{errorMessage}</span>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    {t('merchantOnboardW2.emailLabel')} <span className="text-rose-500">*</span>
                  </label>
                  <div className="relative">
                    <Mail size={14} className="absolute left-3 top-3 text-slate-400" />
                    <input
                      type="email"
                      required
                      value={businessEmail}
                      onChange={(e) => setBusinessEmail(e.target.value)}
                      placeholder={t('merchantOnboardW2.emailPlaceholder')}
                      className="w-full pl-9 pr-3 py-2 text-xs rounded-xl border border-slate-300 focus:border-blue-600 outline-none"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    {t('merchantOnboardW2.passwordLabel')} <span className="text-rose-500">*</span>
                  </label>
                  <div className="relative">
                    <Lock size={14} className="absolute left-3 top-3 text-slate-400" />
                    <input
                      type="password"
                      required
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder={t('merchantOnboardW2.passwordPlaceholder')}
                      className="w-full pl-9 pr-3 py-2 text-xs rounded-xl border border-slate-300 focus:border-blue-600 outline-none"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    {t('merchantOnboardW2.confirmPasswordLabel')} <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="password"
                    required
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder={t('merchantOnboardW2.confirmPasswordPlaceholder')}
                    className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300 focus:border-blue-600 outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    {t('merchantOnboardW2.ownerNameLabel')} <span className="text-rose-500">*</span>
                  </label>
                  <div className="relative">
                    <UserCheck size={14} className="absolute left-3 top-3 text-slate-400" />
                    <input
                      type="text"
                      required
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      placeholder={t('merchantOnboardW2.ownerNamePlaceholder')}
                      className="w-full pl-9 pr-3 py-2 text-xs rounded-xl border border-slate-300 focus:border-blue-600 outline-none"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    {t('merchantOnboardW2.phoneLabel')} <span className="text-rose-500">*</span>
                  </label>
                  <div className="relative">
                    <Phone size={14} className="absolute left-3 top-3 text-slate-400" />
                    <input
                      type="tel"
                      required
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder="0901234567"
                      className="w-full pl-9 pr-3 py-2 text-xs rounded-xl border border-slate-300 focus:border-blue-600 outline-none font-mono"
                    />
                  </div>
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    {t('merchantOnboardW2.brandNameLabel')} <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={brandName}
                    onChange={(e) => setBrandName(e.target.value)}
                    placeholder={t('merchantOnboardW2.brandNamePlaceholder')}
                    className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300 focus:border-blue-600 outline-none"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    {t('merchantOnboardW2.addressLabel')} <span className="text-rose-500">*</span>
                  </label>
                  <div className="relative">
                    <MapPin size={14} className="absolute left-3 top-3 text-slate-400" />
                    <input
                      type="text"
                      required
                      value={address}
                      onChange={(e) => setAddress(e.target.value)}
                      placeholder={t('merchantOnboardW2.addressPlaceholder')}
                      className="w-full pl-9 pr-3 py-2 text-xs rounded-xl border border-slate-300 focus:border-blue-600 outline-none"
                    />
                  </div>
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    {t('merchantOnboardW2.paypalLabel')}
                  </label>
                  <div className="relative">
                    <Wallet size={14} className="absolute left-3 top-3 text-blue-500" />
                    <input
                      type="email"
                      value={paypalPayoutEmail}
                      onChange={(e) => setPaypalPayoutEmail(e.target.value)}
                      placeholder="sb-shop@personal.example.com"
                      className="w-full pl-9 pr-3 py-2 text-xs rounded-xl border border-blue-200 bg-blue-50/40 focus:border-blue-600 outline-none font-mono"
                    />
                  </div>
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    {t('merchantOnboardW2.taglineLabel')}
                  </label>
                  <input
                    type="text"
                    value={tagline}
                    onChange={(e) => setTagline(e.target.value)}
                    placeholder={t('merchantOnboardW2.taglinePlaceholder')}
                    className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300 focus:border-blue-600 outline-none"
                  />
                </div>
              </div>

              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-[11px] text-slate-600 flex items-start gap-2">
                <ShieldCheck size={15} className="text-emerald-600 shrink-0 mt-0.5" />
                <span>{t('merchantOnboardW2.policyNotice')}</span>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full py-3 rounded-xl bg-[#14171C] hover:bg-blue-700 disabled:opacity-60 text-white text-xs font-black cursor-pointer transition-colors"
              >
                {loading ? t('merchantOnboardW2.submittingBtn') : t('merchantOnboardW2.submitBtn')}
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};

export default MerchantOnboardingModal;
