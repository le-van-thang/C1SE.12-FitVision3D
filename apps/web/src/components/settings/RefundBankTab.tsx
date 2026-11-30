import React, { useState } from 'react';
import { CreditCard, Building2, AlertCircle, X, Edit2, Trash2, Wallet, CheckCircle2 } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { useI18n } from '@/i18n';
import { VIETNAM_BANKS } from '@/types/settings.types';
import { normalizeBankHolderName } from './userSettingsHelpers';

export const RefundBankTab: React.FC = () => {
  const { t, locale } = useI18n();
  const {
    refundBank,
    saveRefundBank,
    deleteRefundBank,
    paypalAccount,
    savePayPalAccount,
    deletePayPalAccount,
  } = useAuth();

  const [isPayPalModalOpen, setIsPayPalModalOpen] = useState(false);
  const [paypalEmailInput, setPaypalEmailInput] = useState('');
  const [paypalError, setPaypalError] = useState<string | null>(null);
  const [savingPayPal, setSavingPayPal] = useState(false);

  const openPayPalModal = () => {
    setPaypalError(null);
    setPaypalEmailInput(paypalAccount?.paypalEmail || '');
    setIsPayPalModalOpen(true);
  };

  const handleSavePayPal = async (e: React.FormEvent) => {
    e.preventDefault();
    setPaypalError(null);
    const cleanEmail = paypalEmailInput.trim().toLowerCase();
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setPaypalError(
        locale === 'en'
          ? 'Please enter a valid PayPal email address.'
          : 'Vui lòng nhập địa chỉ Email ví PayPal hợp lệ (ví dụ: ten@gmail.com).'
      );
      return;
    }
    setSavingPayPal(true);
    try {
      const res = await savePayPalAccount({ paypalEmail: cleanEmail });
      if (res.success) {
        setIsPayPalModalOpen(false);
      } else {
        setPaypalError(res.error || 'Error');
      }
    } finally {
      setSavingPayPal(false);
    }
  };

  const handleDeletePayPal = async () => {
    setActionError(null);
    const res = await deletePayPalAccount();
    if (!res.success) setActionError(res.error || 'Error');
  };

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [bankCode, setBankCode] = useState('VCB');
  const [accountNumber, setAccountNumber] = useState('');
  const [holderName, setHolderName] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const openModal = () => {
    setError(null);
    if (refundBank) {
      setBankCode(refundBank.bankCode);
      setAccountNumber(refundBank.accountNumber);
      setHolderName(refundBank.accountHolderName);
    } else {
      setBankCode('VCB');
      setAccountNumber('');
      setHolderName('');
    }
    setIsModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const cleanAcc = accountNumber.replace(/\s+/g, '');
    if (!/^\d{6,20}$/.test(cleanAcc)) {
      setError(t('userSettings.bank.errAccountNumber'));
      return;
    }

    const cleanHolder = normalizeBankHolderName(holderName).replace(/\s+/g, ' ').trim();
    if (cleanHolder.length < 2) {
      setError(t('userSettings.bank.errHolder'));
      return;
    }

    const bankObj = VIETNAM_BANKS.find((b) => b.code === bankCode);
    setIsSaving(true);
    try {
      const res = await saveRefundBank({
        bankCode,
        bankName: bankObj ? bankObj.name : bankCode,
        accountNumber: cleanAcc,
        accountHolderName: cleanHolder,
      });
      if (res.success) {
        setIsModalOpen(false);
      } else {
        setError(res.error || 'Error');
      }
    } finally {
      setIsSaving(false);
    }
  };

  const handleDelete = async () => {
    setActionError(null);
    const res = await deleteRefundBank();
    if (!res.success) setActionError(res.error || 'Error');
  };

  return (
    <div className="space-y-6">
      <div className="border-b border-[#D8CBB1]/50 pb-4">
        <h2 className="text-xl font-bold text-[#17150F] tracking-tight">
          {t('userSettings.bank.title')}
        </h2>
        <p className="text-xs text-[#4A463C] mt-0.5">{t('userSettings.bank.subtitle')}</p>
      </div>

      {/* Policy Notice */}
      <div className="p-4 rounded-card bg-[#C98A1B]/10 border border-[#C98A1B]/30 text-[#17150F] text-xs flex items-start gap-2.5">
        <AlertCircle size={16} className="text-[#C98A1B] shrink-0 mt-0.5" />
        <div>
          <div className="font-bold">{t('userSettings.bank.policyTitle')}</div>
          <p className="mt-0.5 text-[#4A463C] leading-relaxed">{t('userSettings.bank.policyDesc')}</p>
        </div>
      </div>

      {actionError && (
        <div className="p-3 rounded-control bg-[#D8452A]/10 border border-[#D8452A]/30 text-[#D8452A] text-xs font-medium flex items-center gap-2">
          <AlertCircle size={15} className="shrink-0" />
          <span>{actionError}</span>
        </div>
      )}

      {refundBank ? (
        <div className="max-w-md space-y-4">
          <div className="p-5 rounded-card bg-[#26356B] text-white shadow-card space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Building2 size={18} className="text-[#C9D2F5]" />
                <span className="font-bold text-sm">{refundBank.bankCode}</span>
              </div>
              <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-white/15 text-white">
                {t('userSettings.bank.linkedBadge')}
              </span>
            </div>

            <div className="space-y-1">
              <div className="text-[11px] text-white/70">{t('userSettings.bank.accountNumberLabel')}</div>
              <div className="font-mono text-lg font-bold tracking-wider">
                {refundBank.accountNumber}
              </div>
            </div>

            <div className="flex items-end justify-between pt-2 border-t border-white/15">
              <div>
                <div className="text-[10px] text-white/70">{t('userSettings.bank.holderNameLabel')}</div>
                <div className="font-mono text-xs font-bold">{refundBank.accountHolderName}</div>
              </div>
              <div className="text-[10px] text-white/70 text-right max-w-[160px] truncate">
                {refundBank.bankName}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={openModal}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-control border border-[#D8CBB1] hover:bg-[#F1ECE2] text-xs font-bold text-[#17150F]"
            >
              <Edit2 size={13} />
              <span>{t('userSettings.bank.editBtn')}</span>
            </button>
            <button
              type="button"
              onClick={handleDelete}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-control border border-[#D8452A]/40 text-[#D8452A] hover:bg-[#D8452A]/10 text-xs font-bold"
            >
              <Trash2 size={13} />
              <span>{t('userSettings.bank.removeBtn')}</span>
            </button>
          </div>
        </div>
      ) : (
        <div className="max-w-md text-center py-10 px-4 rounded-card border border-dashed border-[#D8CBB1] bg-[#F1ECE2]/40">
          <CreditCard size={32} className="mx-auto text-[#4A463C]/50 mb-2" />
          <p className="text-sm font-bold text-[#17150F]">{t('userSettings.bank.emptyTitle')}</p>
          <p className="text-xs text-[#4A463C] mt-1 mb-4">{t('userSettings.bank.emptySubtitle')}</p>
          <button
            type="button"
            onClick={openModal}
            className="px-4 py-2 rounded-control bg-[#26356B] hover:bg-[#1B274F] text-white font-bold text-xs"
          >
            {t('userSettings.bank.linkBtn')}
          </button>
        </div>
      )}

      {/* Linked PayPal Account Section (Customer Checkout & Refund Wallet) */}
      <div className="space-y-3 pt-4 border-t border-[#D8CBB1]/50">
        <div>
          <h3 className="text-base font-bold text-[#17150F]">
            {locale === 'en' ? 'Linked PayPal Account' : 'Tài Khoản Ví PayPal Đã Liên Kết'}
          </h3>
          <p className="text-xs text-[#4A463C] mt-0.5">
            {locale === 'en'
              ? 'Used to pre-display your PayPal wallet at Checkout and receive PayPal refunds.'
              : 'Dùng để nhận diện ví PayPal khi thanh toán tại Checkout và đối soát hoàn tiền PayPal.'}
          </p>
        </div>

        {paypalAccount ? (
          <div className="max-w-md space-y-4">
            <div className="p-5 rounded-card bg-[#003087] text-white shadow-card space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Wallet size={18} className="text-[#9FD0FF]" />
                  <span className="font-black text-sm tracking-wide">PayPal</span>
                </div>
                <span className="inline-flex items-center gap-1 text-[10px] font-mono px-2 py-0.5 rounded bg-white/15 text-white">
                  {paypalAccount.verifiedViaCheckout && <CheckCircle2 size={11} className="text-emerald-300" />}
                  {paypalAccount.verifiedViaCheckout
                    ? locale === 'en'
                      ? 'Verified via Checkout'
                      : 'Đã xác nhận qua thanh toán'
                    : locale === 'en'
                    ? 'Linked'
                    : 'Đã liên kết'}
                </span>
              </div>

              <div className="space-y-1">
                <div className="text-[11px] text-white/75">
                  {locale === 'en' ? 'PayPal Account Email' : 'Email Tài Khoản PayPal'}
                </div>
                <div className="font-mono text-sm font-bold break-all">
                  {paypalAccount.paypalEmail}
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={openPayPalModal}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-control border border-[#D8CBB1] hover:bg-[#F1ECE2] text-xs font-bold text-[#17150F]"
              >
                <Edit2 size={13} />
                <span>{locale === 'en' ? 'Change Email' : 'Đổi Email PayPal'}</span>
              </button>
              <button
                type="button"
                onClick={handleDeletePayPal}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-control border border-[#D8452A]/40 text-[#D8452A] hover:bg-[#D8452A]/10 text-xs font-bold"
              >
                <Trash2 size={13} />
                <span>{locale === 'en' ? 'Unlink PayPal' : 'Gỡ liên kết'}</span>
              </button>
            </div>
          </div>
        ) : (
          <div className="max-w-md text-center py-8 px-4 rounded-card border border-dashed border-[#D8CBB1] bg-[#F1ECE2]/40">
            <Wallet size={30} className="mx-auto text-[#003087]/70 mb-2" />
            <p className="text-sm font-bold text-[#17150F]">
              {locale === 'en' ? 'No PayPal account linked yet' : 'Chưa liên kết tài khoản PayPal'}
            </p>
            <p className="text-xs text-[#4A463C] mt-1 mb-4">
              {locale === 'en'
                ? 'Save your PayPal email here or automatically when you complete an order via PayPal.'
                : 'Lưu email PayPal tại đây hoặc tự động lưu sau khi hoàn tất đơn thanh toán PayPal.'}
            </p>
            <button
              type="button"
              onClick={openPayPalModal}
              className="px-4 py-2 rounded-control bg-[#003087] hover:bg-[#002263] text-white font-bold text-xs"
            >
              {locale === 'en' ? '+ Link PayPal Email' : '+ Liên kết Email PayPal'}
            </button>
          </div>
        )}
      </div>

      {/* PayPal Email Modal */}
      {isPayPalModalOpen && (
        <div className="fixed inset-0 z-50 bg-[#17150F]/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-modal max-w-md w-full p-6 border border-[#D8CBB1] shadow-modal space-y-4">
            <div className="flex items-center justify-between border-b border-[#D8CBB1]/50 pb-3">
              <h3 className="text-base font-bold text-[#17150F]">
                {locale === 'en' ? 'Link PayPal Wallet Email' : 'Liên Kết Tài Khoản PayPal'}
              </h3>
              <button
                type="button"
                onClick={() => setIsPayPalModalOpen(false)}
                className="text-[#4A463C] hover:text-[#17150F]"
              >
                <X size={18} />
              </button>
            </div>

            {paypalError && (
              <div className="p-2.5 rounded-control bg-[#D8452A]/10 text-[#D8452A] text-xs font-medium">
                {paypalError}
              </div>
            )}

            <form onSubmit={handleSavePayPal} className="space-y-3 text-xs">
              <div>
                <label className="block font-bold text-[#17150F] mb-1">
                  {locale === 'en' ? 'PayPal Account Email *' : 'Email tài khoản PayPal *'}
                </label>
                <input
                  type="email"
                  value={paypalEmailInput}
                  onChange={(e) => setPaypalEmailInput(e.target.value)}
                  placeholder="vd: buyer.sandbox@personal.example.com"
                  className="w-full px-3 py-2.5 rounded-control border border-[#D8CBB1] focus:border-[#003087] outline-none font-mono"
                  required
                />
                <p className="mt-1 text-[11px] text-[#4A463C]">
                  {locale === 'en'
                    ? 'For security (PCI-DSS), we only store your PayPal email — never your password or card number.'
                    : 'Vì bảo mật chuẩn PCI-DSS, hệ thống chỉ lưu email nhận diện ví PayPal, không lưu mật khẩu hay số thẻ.'}
                </p>
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-[#D8CBB1]/50">
                <button
                  type="button"
                  onClick={() => setIsPayPalModalOpen(false)}
                  className="px-4 py-2 rounded-control border border-[#D8CBB1] text-[#17150F] font-bold hover:bg-[#F1ECE2]"
                >
                  {t('userSettings.bank.cancelBtn')}
                </button>
                <button
                  type="submit"
                  disabled={savingPayPal}
                  className="px-5 py-2 rounded-control bg-[#003087] hover:bg-[#002263] text-white font-bold disabled:opacity-50"
                >
                  {t('userSettings.bank.saveBtn')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Bank Modal */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 bg-[#17150F]/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-modal max-w-md w-full p-6 border border-[#D8CBB1] shadow-modal space-y-4">
            <div className="flex items-center justify-between border-b border-[#D8CBB1]/50 pb-3">
              <h3 className="text-base font-bold text-[#17150F]">{t('userSettings.bank.modalTitle')}</h3>
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                className="text-[#4A463C] hover:text-[#17150F]"
              >
                <X size={18} />
              </button>
            </div>

            {error && (
              <div className="p-2.5 rounded-control bg-[#D8452A]/10 text-[#D8452A] text-xs font-medium">
                {error}
              </div>
            )}

            <form onSubmit={handleSave} className="space-y-3 text-xs">
              <div>
                <label className="block font-bold text-[#17150F] mb-1">
                  {t('userSettings.bank.selectBankLabel')} *
                </label>
                <select
                  value={bankCode}
                  onChange={(e) => setBankCode(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-control border border-[#D8CBB1] focus:border-[#26356B] outline-none bg-white font-medium"
                >
                  {VIETNAM_BANKS.map((b) => (
                    <option key={b.code} value={b.code}>
                      {b.code} — {b.shortName} ({b.name})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block font-bold text-[#17150F] mb-1">
                  {t('userSettings.bank.accountNumberInput')} *
                </label>
                <input
                  type="text"
                  value={accountNumber}
                  onChange={(e) => setAccountNumber(e.target.value.replace(/[^\d\s]/g, ''))}
                  placeholder={t('userSettings.bank.accountNumberPlaceholder')}
                  className="w-full px-3 py-2.5 rounded-control border border-[#D8CBB1] focus:border-[#26356B] outline-none font-mono"
                  required
                />
              </div>

              <div>
                <label className="block font-bold text-[#17150F] mb-1">
                  {t('userSettings.bank.holderInput')} *
                </label>
                <input
                  type="text"
                  value={holderName}
                  onChange={(e) => setHolderName(normalizeBankHolderName(e.target.value))}
                  placeholder={t('userSettings.bank.holderPlaceholder')}
                  className="w-full px-3 py-2.5 rounded-control border border-[#D8CBB1] focus:border-[#26356B] outline-none font-mono font-bold uppercase"
                  required
                />
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-[#D8CBB1]/50">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="px-4 py-2 rounded-control border border-[#D8CBB1] text-[#17150F] font-bold hover:bg-[#F1ECE2]"
                >
                  {t('userSettings.bank.cancelBtn')}
                </button>
                <button
                  type="submit"
                  disabled={isSaving}
                  className="px-5 py-2 rounded-control bg-[#26356B] hover:bg-[#1B274F] text-white font-bold disabled:opacity-50"
                >
                  {t('userSettings.bank.saveBtn')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

