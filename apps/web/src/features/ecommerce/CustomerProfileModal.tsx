import React, { useState, useEffect, useRef } from 'react';
import {
  X,
  User,
  Ruler,
  Store,
  Clock,
  CheckCircle2,
  LogOut,
  Mail,
  Phone,
  MapPin,
  Sparkles,
  ChevronRight,
  ShieldCheck,
  Camera,
  ShoppingBag,
  Package,
  Truck,
  RotateCcw,
  Edit3,
  Check,
  Upload,
  Crown,
  Lock,
  CreditCard,
  Bell,
} from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { useOrders } from '@/context/OrderContext';
import { useI18n } from '@/i18n';
import { getLocalizedProductName } from '@/utils/productLocalization';
import { useNavigate } from 'react-router-dom';
import { UserBodyProfile } from './types';
import { MembershipTab, computeMembershipSummary } from './MembershipTab';

interface CustomerProfileModalProps {
  isOpen: boolean;
  onClose: () => void;
  userBody: UserBodyProfile;
  hasBodyProfile?: boolean;
  onOpenBiometrics: () => void;
  initialTab?: 'profile' | 'membership' | 'measurements' | 'orders' | 'merchant';
}

export const CustomerProfileModal: React.FC<CustomerProfileModalProps> = ({
  isOpen,
  onClose,
  userBody,
  hasBodyProfile = true,
  onOpenBiometrics,
  initialTab = 'profile',
}) => {
  const navigate = useNavigate();
  const { t, locale } = useI18n();
  const {
    currentUser,
    currentStore,
    userRole,
    signOut,
    openOnboarding,
    openStatusModal,
    updateUserProfile,
    getUserProfileDetails,
    defaultAddress,
  } = useAuth();
  const { getUserOrders, cancelOrder, confirmDelivery, requestReturn } = useOrders();

  const [activeTab, setActiveTab] = useState<'profile' | 'membership' | 'measurements' | 'orders' | 'merchant'>(initialTab);
  const [easePref, setEasePref] = useState<'slim' | 'standard' | 'loose'>('standard');
  const [orderFilter, setOrderFilter] = useState<string>('all');
  const [selectedOrderDetails, setSelectedOrderDetails] = useState<string | null>(null);
  const [confirmCancelId, setConfirmCancelId] = useState<string | null>(null);
  const [confirmDeliveryId, setConfirmDeliveryId] = useState<string | null>(null);
  const [returnOrderId, setReturnOrderId] = useState<string | null>(null);
  const [returnReasonInput, setReturnReasonInput] = useState<string>('');

  useEffect(() => {
    if (!isOpen) return;
    setConfirmCancelId(null);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  // Profile summary & avatar picker state
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [showAvatarPicker, setShowAvatarPicker] = useState<boolean>(false);
  const [formData, setFormData] = useState({
    fullName: '',
    phone: '',
    city: '',
    address: '',
    gender: 'male' as 'male' | 'female' | 'other',
    notes: '',
  });
  const [saveSuccessMsg, setSaveSuccessMsg] = useState<string | null>(null);

  // Bộ sưu tập avatar mẫu thời trang chuẩn 3D sắc nét
  const PRESET_AVATARS = [
    { id: 'suit-male', label: t('profileW1.preset1'), url: 'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?auto=format&fit=crop&w=200&q=80' },
    { id: 'chic-female', label: t('profileW1.preset2'), url: 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?auto=format&fit=crop&w=200&q=80' },
    { id: 'atelier-master', label: t('profileW1.preset3'), url: 'https://images.unsplash.com/photo-1500648767791-00dcc994a43e?auto=format&fit=crop&w=200&q=80' },
    { id: 'blazer-female', label: t('profileW1.preset4'), url: 'https://images.unsplash.com/photo-1573496359142-b8d87734a5a2?auto=format&fit=crop&w=200&q=80' },
    { id: 'minimal-man', label: t('profileW1.preset5'), url: 'https://images.unsplash.com/photo-1519085360753-af0119f7cbe7?auto=format&fit=crop&w=200&q=80' },
  ];

  const handleAvatarUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 3 * 1024 * 1024) {
      alert(t('profileW1.avatarSizeLimit'));
      return;
    }
    const reader = new FileReader();
    reader.onload = async () => {
      const base64 = reader.result as string;
      await updateUserProfile({ avatar_url: base64 });
      setSaveSuccessMsg(t('profileW1.avatarSuccess'));
      setShowAvatarPicker(false);
      setTimeout(() => setSaveSuccessMsg(null), 3000);
    };
    reader.readAsDataURL(file);
  };

  const handleSelectPresetAvatar = async (url: string) => {
    await updateUserProfile({ avatar_url: url });
    setSaveSuccessMsg(t('profileW1.avatarSuccess'));
    setShowAvatarPicker(false);
    setTimeout(() => setSaveSuccessMsg(null), 3000);
  };

  const userOrders = getUserOrders(currentUser?.id);

  // Load details whenever modal opens or currentUser changes
  useEffect(() => {
    if (isOpen && currentUser) {
      setActiveTab(initialTab);
      setSaveSuccessMsg(null);
      const details = getUserProfileDetails(currentUser.id);
      setFormData({
        fullName: currentUser.full_name || '',
        phone: defaultAddress?.phone || details.phone || '',
        city: defaultAddress?.city || details.city || '',
        address: defaultAddress?.detailedAddress || details.address || '',
        gender: details.gender || 'male',
        notes: details.notes || '',
      });
    }
  }, [isOpen, currentUser, initialTab, getUserProfileDetails, defaultAddress]);

  if (!isOpen || !currentUser) return null;

  const isPendingStore = currentStore?.status === 'PENDING';
  const isApprovedStore = userRole === 'store' || currentStore?.status === 'APPROVED';
  const membership = computeMembershipSummary(userOrders, userBody);

  const openSettingsTab = (tabKey: 'profile' | 'security' | 'addresses' | 'bank' | 'privacy') => {
    onClose();
    navigate(`/settings?tab=${tabKey}`);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      {/* Backdrop */}
      <div
        className="fixed inset-0 bg-stone-950/60 backdrop-blur-xs transition-opacity animate-in fade-in"
        onClick={onClose}
      />

      {/* Dialog Box - Crisp Light Layered Atelier Styling */}
      <div className="relative w-full max-w-xl bg-slate-50 rounded-3xl shadow-2xl border-[1.5px] border-slate-300 overflow-hidden z-10 animate-in zoom-in-95 duration-200 flex flex-col max-h-[92vh]">
        
        {/* Medium-Deep Atelier Navy-Cobalt Profile Hero (Sharp contrast vs white body & silver card) */}
        <div className="p-5 sm:p-6 bg-gradient-to-br from-[#1F314F] via-[#284066] to-[#1D2D48] border-b-[1.5px] border-slate-300 text-white flex-shrink-0">
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={handleAvatarUpload}
          />

          <div className="flex items-start justify-between gap-3.5">
            <div className="flex items-center gap-4 min-w-0">
              {/* Interactive Avatar (Fixed valid Tailwind w-16 h-16 size!) */}
              <div className="relative group shrink-0">
                <button
                  type="button"
                  onClick={() => setShowAvatarPicker(!showAvatarPicker)}
                  className="w-16 h-16 rounded-2xl bg-gradient-to-br from-sky-500 to-blue-600 text-white flex items-center justify-center font-black text-2xl shadow-lg border-2 border-white/90 overflow-hidden cursor-pointer relative transition-transform group-hover:scale-105 active:scale-95"
                  title={t('profileW1.updatePhotoTitle')}
                >
                  {currentUser.avatar_url ? (
                    <img
                      src={currentUser.avatar_url}
                      alt={currentUser.full_name}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <span>{(currentUser.full_name || 'U').charAt(0).toUpperCase()}</span>
                  )}
                  <div className="absolute inset-0 bg-black/50 opacity-0 group-hover:opacity-100 flex flex-col items-center justify-center text-white transition-opacity">
                    <Camera size={16} />
                    <span className="text-[8.5px] font-bold mt-0.5">{t('profileW1.photoShort')}</span>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => setShowAvatarPicker(!showAvatarPicker)}
                  className="absolute -bottom-1.5 -right-1.5 w-6 h-6 rounded-full bg-white border-[1.5px] border-slate-300 flex items-center justify-center text-slate-900 shadow-md cursor-pointer hover:bg-sky-50 transition-colors"
                  title={t('profileW1.updatePhotoTitle')}
                >
                  <Camera size={11} />
                </button>
              </div>

              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-lg sm:text-xl font-extrabold tracking-tight text-white leading-tight truncate">
                    {currentUser.full_name || t('profileW1.customerDefault')}
                  </h3>
                  <button
                    type="button"
                    onClick={() => setShowAvatarPicker(!showAvatarPicker)}
                    className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-white/15 hover:bg-white/25 border border-white/30 text-[10.5px] font-bold text-white shadow-2xs cursor-pointer transition-all"
                  >
                    <Camera size={10} />
                    <span>{t('profileW1.updatePhotoBtn')}</span>
                  </button>
                </div>

                <p className="text-xs text-sky-200 font-mono font-semibold mt-0.5 truncate">
                  {currentUser.email}
                </p>

                <div className="mt-2 flex flex-wrap items-center gap-1.5">
                  <span className={`text-[10px] font-extrabold px-2.5 py-0.5 rounded-full border ${
                    userRole === 'admin'
                      ? 'bg-indigo-500/25 text-indigo-100 border-indigo-300/60'
                      : isApprovedStore
                      ? 'bg-amber-400 text-amber-950 border-amber-300'
                      : isPendingStore
                      ? 'bg-amber-400/20 text-amber-200 border-amber-300/50'
                      : 'bg-white/15 text-white border-white/25'
                  }`}>
                    {userRole === 'admin'
                      ? t('profileW1.roleAdmin')
                      : isApprovedStore
                      ? t('profileW1.roleStore')
                      : isPendingStore
                      ? t('profileW1.rolePending')
                      : t('profileW1.roleCustomer')}
                  </span>

                  <button
                    type="button"
                    onClick={() => setActiveTab('membership')}
                    className="inline-flex items-center gap-1 text-[10px] font-extrabold px-2.5 py-0.5 rounded-full border border-amber-300/60 bg-amber-300/20 hover:bg-amber-300/30 text-amber-200 cursor-pointer transition-all"
                  >
                    <Crown size={10} className="text-amber-300" />
                    <span>{t(membership.currentTier.nameKey)}</span>
                  </button>
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={onClose}
              className="w-8 h-8 rounded-full bg-white/15 hover:bg-white/25 text-white flex items-center justify-center cursor-pointer transition-colors border border-white/25 shadow-2xs shrink-0"
              title={t('profileW1.close')}
            >
              <X size={17} />
            </button>
          </div>

          {/* Clean Light Portrait Picker Panel */}
          {showAvatarPicker && (
            <div className="mt-4 p-3.5 bg-white/95 rounded-2xl border border-stone-200 shadow-sm space-y-2.5 animate-in slide-in-from-top-2 duration-150">
              <div className="flex items-center justify-between text-xs">
                <span className="font-bold text-stone-800 uppercase tracking-wider text-[11px]">
                  {t('profileW1.choosePortraitTitle')}
                </span>
                <button
                  type="button"
                  onClick={() => setShowAvatarPicker(false)}
                  className="text-stone-500 hover:text-stone-900 text-xs font-semibold cursor-pointer bg-transparent border-0"
                >
                  {t('profileW1.close')}
                </button>
              </div>

              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="w-full py-2 px-3 rounded-xl bg-[#14171C] hover:bg-stone-800 text-white font-bold text-xs flex items-center justify-center gap-2 shadow-xs border-0 cursor-pointer transition-colors"
              >
                <Upload size={14} />
                <span>{t('profileW1.uploadFromDevice')}</span>
              </button>

              <div>
                <span className="text-[10px] text-stone-500 block mb-1.5 font-bold uppercase tracking-wider">
                  {t('profileW1.orChoosePreset')}
                </span>
                <div className="flex items-center gap-2.5 overflow-x-auto pb-1">
                  {PRESET_AVATARS.map((av) => (
                    <button
                      key={av.id}
                      type="button"
                      onClick={() => handleSelectPresetAvatar(av.url)}
                      className="group/av flex flex-col items-center gap-1 shrink-0 cursor-pointer bg-transparent border-0 p-0"
                      title={av.label}
                    >
                      <img
                        src={av.url}
                        alt={av.label}
                        className="w-10 h-10 rounded-xl object-cover border border-stone-300 hover:border-amber-500 group-hover/av:scale-105 transition-all shadow-2xs"
                      />
                      <span className="text-[9px] text-stone-600 group-hover/av:text-[#14171C] font-semibold truncate max-w-[54px]">
                        {av.label}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Crisp Tab Selector */}
        <div className="flex border-b-[1.5px] border-slate-200 bg-white p-2 gap-1.5 flex-shrink-0 overflow-x-auto scrollbar-none">
          <button
            type="button"
            onClick={() => setActiveTab('profile')}
            className={`flex-1 py-2 px-2.5 text-xs font-bold rounded-xl border-[1.5px] flex items-center justify-center gap-1.5 transition-all cursor-pointer whitespace-nowrap ${
              activeTab === 'profile'
                ? 'border-[#14171C] bg-[#14171C] text-white shadow-xs'
                : 'border-slate-300 bg-slate-50 text-slate-800 hover:bg-slate-100 hover:border-slate-400'
            }`}
          >
            <User size={13} />
            <span>{t('profileW1.tabPersonal')}</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('membership')}
            className={`flex-1 py-2 px-2.5 text-xs font-bold rounded-xl border-[1.5px] flex items-center justify-center gap-1.5 transition-all cursor-pointer whitespace-nowrap ${
              activeTab === 'membership'
                ? 'border-amber-700 bg-amber-600 text-white shadow-xs'
                : 'border-amber-300 bg-amber-50 text-amber-950 hover:bg-amber-100/80'
            }`}
          >
            <Crown size={13} />
            <span>{t('profileW1.tabMembership')}</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('measurements')}
            className={`flex-1 py-2 px-2.5 text-xs font-bold rounded-xl border-[1.5px] flex items-center justify-center gap-1.5 transition-all cursor-pointer whitespace-nowrap ${
              activeTab === 'measurements'
                ? 'border-[#14171C] bg-[#14171C] text-white shadow-xs'
                : 'border-slate-300 bg-slate-50 text-slate-800 hover:bg-slate-100 hover:border-slate-400'
            }`}
          >
            <Ruler size={13} />
            <span>{t('profileW1.tabMeasurements')}</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('orders')}
            className={`flex-1 py-2 px-2.5 text-xs font-bold rounded-xl border-[1.5px] flex items-center justify-center gap-1.5 transition-all cursor-pointer whitespace-nowrap ${
              activeTab === 'orders'
                ? 'border-[#14171C] bg-[#14171C] text-white shadow-xs'
                : 'border-slate-300 bg-slate-50 text-slate-800 hover:bg-slate-100 hover:border-slate-400'
            }`}
          >
            <ShoppingBag size={13} />
            <span>{t('profileW1.tabOrders')} ({userOrders.length})</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('merchant')}
            className={`flex-1 py-2 px-2.5 text-xs font-bold rounded-xl border-[1.5px] flex items-center justify-center gap-1.5 transition-all cursor-pointer whitespace-nowrap ${
              activeTab === 'merchant'
                ? 'border-emerald-700 bg-emerald-700 text-white shadow-xs'
                : 'border-slate-300 bg-slate-50 text-slate-800 hover:bg-slate-100 hover:border-slate-400'
            }`}
          >
            <Store size={13} />
            <span>{t('profileW1.tabRegisterShop')}</span>
          </button>
        </div>

        {/* Tab Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4 bg-slate-50/70">
          
          {/* TAB 1: THÔNG TIN CÁ NHÂN (Đọc tóm tắt đồng bộ 1 nguồn từ /settings) */}
          {activeTab === 'profile' && (
            <div className="space-y-4">
              {/* Mini Atelier Membership Shortcut Card */}
              <button
                type="button"
                onClick={() => setActiveTab('membership')}
                className={`w-full text-left p-3.5 rounded-2xl bg-gradient-to-r ${membership.currentTier.cardGradient} border ${membership.currentTier.cardBorder} ${membership.currentTier.cardText} flex items-center justify-between gap-3 cursor-pointer hover:brightness-[0.99] transition-all shadow-2xs`}
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 text-[10px] font-black uppercase tracking-wider opacity-80">
                    <Crown size={12} className="text-amber-600" />
                    <span>FitVision Atelier Club</span>
                  </div>
                  <div className="text-sm font-black mt-0.5 truncate">
                    {t(membership.currentTier.nameKey)} ·{' '}
                    <span className="font-mono">{membership.earnedPoints.toLocaleString('vi-VN')} pts</span>
                  </div>
                  <div className="text-[11px] opacity-80 mt-0.5 truncate">
                    {membership.nextTier
                      ? t('profileW1.membershipRemaining', {
                          amount: membership.remainingToNext.toLocaleString('vi-VN'),
                          tierName: t(membership.nextTier.nameKey),
                        })
                      : t('profileW1.membershipMaxTier')}
                  </div>
                </div>
                <span className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-white/85 text-[#14171C] text-[11px] font-extrabold shrink-0 border border-black/10">
                  <span>{t('profileW1.membershipPerksBtn')}</span>
                  <ChevronRight size={13} />
                </span>
              </button>
              
              {/* Alert thông báo lưu thành công */}
              {saveSuccessMsg && (
                <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-300 text-emerald-900 text-xs font-bold flex items-center gap-2 animate-in fade-in slide-in-from-top-1">
                  <CheckCircle2 size={16} className="text-emerald-600 shrink-0" />
                  <span>{saveSuccessMsg}</span>
                </div>
              )}

              {/* Header Box thông tin (gộp chỉnh sửa về 1 nơi duy nhất tại /settings) */}
              <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-200">
                <div>
                  <h4 className="font-extrabold text-sm text-slate-900 uppercase tracking-wide">
                    {t('profileW1.customerProfileTitle')}
                  </h4>
                  <p className="text-[11px] text-slate-500 font-medium">
                    {locale === 'en'
                      ? 'Synced directly with Account Settings & Default Address Book'
                      : 'Đồng bộ trực tiếp với Cài Đặt Tài Khoản & Sổ Địa Chỉ mặc định'}
                  </p>
                </div>

                {userRole === 'user' && (
                  <button
                    type="button"
                    onClick={() => openSettingsTab('profile')}
                    className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#14171C] hover:bg-stone-800 text-white border border-[#14171C] text-xs font-bold transition-all cursor-pointer shadow-2xs shrink-0"
                  >
                    <Edit3 size={13} />
                    <span>{t('profileW1.editProfile')}</span>
                  </button>
                )}
              </div>

              {/* Read-Only Summary Card (Single Source of Truth) */}
              <div className="p-4 rounded-2xl bg-white border border-slate-200 space-y-3 shadow-2xs">
                <div className="flex items-center gap-3">
                  <div className="w-9 h-9 rounded-xl bg-blue-50 text-blue-700 flex items-center justify-center shrink-0 border border-blue-200">
                    <User size={18} />
                  </div>
                  <div className="min-w-0">
                    <span className="text-[10px] text-slate-500 font-bold uppercase tracking-wider block">
                      {t('profileW1.fullName')}
                    </span>
                    <span className="text-sm font-bold text-slate-900 block truncate">
                      {currentUser.full_name || formData.fullName || t('profileW1.customerDefault')}
                    </span>
                  </div>
                </div>

                <div className="flex items-center gap-3 border-t border-slate-100 pt-2.5">
                  <div className="w-9 h-9 rounded-xl bg-indigo-50 text-indigo-700 flex items-center justify-center shrink-0 border border-indigo-200">
                    <Mail size={18} />
                  </div>
                  <div className="min-w-0">
                    <span className="text-[10px] text-slate-500 font-bold uppercase tracking-wider block">
                      {t('profileW1.email')}
                    </span>
                    <span className="text-xs font-mono font-bold text-slate-900 block truncate">{currentUser.email}</span>
                  </div>
                </div>

                <div className="flex items-center gap-3 border-t border-slate-100 pt-2.5">
                  <div className="w-9 h-9 rounded-xl bg-emerald-50 text-emerald-700 flex items-center justify-center shrink-0 border border-emerald-200">
                    <Phone size={18} />
                  </div>
                  <div className="min-w-0">
                    <span className="text-[10px] text-slate-500 font-bold uppercase tracking-wider block">
                      {t('profileW1.phone')}
                    </span>
                    <span className="text-xs font-mono font-bold text-slate-900 block">
                      {defaultAddress?.phone || formData.phone || (locale === 'en' ? 'Not set' : 'Chưa cập nhật')}
                    </span>
                  </div>
                </div>

                <div className="flex items-center justify-between gap-3 border-t border-slate-100 pt-2.5">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-9 h-9 rounded-xl bg-amber-50 text-amber-700 flex items-center justify-center shrink-0 border border-amber-200">
                      <MapPin size={18} />
                    </div>
                    <div className="min-w-0">
                      <span className="text-[10px] text-slate-500 font-bold uppercase tracking-wider flex items-center gap-1.5">
                        <span>{t('profileW1.deliveryAddress')}</span>
                        {defaultAddress && (
                          <span className="px-1.5 py-0.2 rounded bg-rose-100 text-rose-700 text-[9px] font-bold">
                            {locale === 'en' ? 'Default' : 'Mặc định'}
                          </span>
                        )}
                      </span>
                      <span className="text-xs font-bold text-slate-900 block leading-tight truncate">
                        {defaultAddress
                          ? `${defaultAddress.detailedAddress}, ${defaultAddress.city}`
                          : formData.address
                          ? `${formData.address}, ${formData.city}`
                          : locale === 'en'
                          ? 'No default delivery address yet'
                          : 'Chưa thiết lập địa chỉ nhận hàng mặc định'}
                      </span>
                    </div>
                  </div>
                  {userRole === 'user' && (
                    <button
                      type="button"
                      onClick={() => openSettingsTab('addresses')}
                      className="px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 text-[11px] font-bold shrink-0 cursor-pointer transition-colors"
                    >
                      {locale === 'en' ? 'Address Book' : 'Sổ Địa Chỉ'}
                    </button>
                  )}
                </div>
              </div>

              {/* Cài Đặt Tài Khoản & Bảo Mật: 3 lối tắt rạch ròi tới /settings?tab=* */}
              {userRole === 'user' && (
                <div className="rounded-2xl bg-white border border-slate-200 overflow-hidden shadow-2xs">
                  <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
                    <span className="text-[11px] font-black uppercase text-slate-800 tracking-wider">
                      {locale === 'en' ? 'Account Settings & Security' : 'Cài Đặt Tài Khoản & Bảo Mật'}
                    </span>
                    <span className="text-[10px] font-semibold text-slate-500">
                      {locale === 'en' ? 'Quick shortcuts' : 'Truy cập nhanh'}
                    </span>
                  </div>

                  <div className="divide-y divide-slate-100">
                    <button
                      type="button"
                      onClick={() => openSettingsTab('security')}
                      className="w-full px-4 py-3 hover:bg-slate-50 flex items-center justify-between gap-3 text-left cursor-pointer transition-colors"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-8 h-8 rounded-xl bg-blue-50 text-blue-700 flex items-center justify-center shrink-0 border border-blue-200">
                          <Lock size={15} />
                        </div>
                        <div className="min-w-0">
                          <span className="text-xs font-bold text-slate-900 block">
                            {locale === 'en' ? 'Security, Password & Login Sessions' : 'Bảo mật, Mật khẩu & Phiên đăng nhập'}
                          </span>
                          <span className="text-[11px] text-slate-500 block truncate">
                            {locale === 'en' ? 'Update password, Google sign-in, device list' : 'Đổi mật khẩu, liên kết Google, quản lý thiết bị'}
                          </span>
                        </div>
                      </div>
                      <ChevronRight size={15} className="text-slate-400 shrink-0" />
                    </button>

                    <button
                      type="button"
                      onClick={() => openSettingsTab('bank')}
                      className="w-full px-4 py-3 hover:bg-slate-50 flex items-center justify-between gap-3 text-left cursor-pointer transition-colors"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-8 h-8 rounded-xl bg-emerald-50 text-emerald-700 flex items-center justify-center shrink-0 border border-emerald-200">
                          <CreditCard size={15} />
                        </div>
                        <div className="min-w-0">
                          <span className="text-xs font-bold text-slate-900 block">
                            {locale === 'en' ? 'PayPal Wallet & Refund Bank' : 'Ví PayPal & Ngân hàng nhận hoàn tiền'}
                          </span>
                          <span className="text-[11px] text-slate-500 block truncate">
                            {locale === 'en' ? 'Saved PayPal email & bank details for refunds' : 'Lưu email PayPal và tài khoản ngân hàng nhận hoàn tiền'}
                          </span>
                        </div>
                      </div>
                      <ChevronRight size={15} className="text-slate-400 shrink-0" />
                    </button>

                    <button
                      type="button"
                      onClick={() => openSettingsTab('privacy')}
                      className="w-full px-4 py-3 hover:bg-slate-50 flex items-center justify-between gap-3 text-left cursor-pointer transition-colors"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-8 h-8 rounded-xl bg-indigo-50 text-indigo-700 flex items-center justify-center shrink-0 border border-indigo-200">
                          <Bell size={15} />
                        </div>
                        <div className="min-w-0">
                          <span className="text-xs font-bold text-slate-900 block">
                            {t('profileW1.settingsTitle')}
                          </span>
                          <span className="text-[11px] text-slate-500 block truncate">
                            {locale === 'en'
                              ? 'Order notifications, fit ease preference & 3D Zero-Retention'
                              : 'Thông báo đơn hàng, độ ôm mặc định & quyền riêng tư 3D'}
                          </span>
                        </div>
                      </div>
                      <ChevronRight size={15} className="text-slate-400 shrink-0" />
                    </button>
                  </div>
                </div>
              )}

              <div className="p-3.5 rounded-2xl bg-white border-[1.5px] border-slate-300/85 flex items-center justify-between shadow-2xs">
                <div className="flex items-center gap-2">
                  <ShieldCheck size={18} className="text-emerald-700" />
                  <span className="text-xs text-slate-900 font-bold">
                    {t('profileW1.securityTitle')}
                  </span>
                </div>
                <span className="text-[10px] font-mono px-2.5 py-0.5 rounded-full bg-slate-100 border border-slate-300 text-slate-800 font-bold">
                  ISO 8559-1
                </span>
              </div>
            </div>
          )}

          {/* TAB HỘI VIÊN MUA SẮM: FITVISION ATELIER CLUB */}
          {activeTab === 'membership' && (
            <MembershipTab
              userId={currentUser.id}
              userName={currentUser.full_name || formData.fullName || t('profileW1.customerDefault')}
              orders={userOrders}
              userBody={userBody}
              locale={locale}
            />
          )}

          {/* TAB 2: HỒ SƠ SỐ ĐO 3D */}
          {activeTab === 'measurements' && (
            <div className="space-y-3.5">
              {!hasBodyProfile ? (
                <div className="p-6 rounded-2xl bg-amber-50 border border-amber-300 text-center space-y-2.5">
                  <Sparkles size={26} className="text-amber-600 mx-auto" />
                  <h4 className="text-sm font-black text-amber-950">
                    {t('profileW1.noMeasurementsTitle')}
                  </h4>
                  <p className="text-xs text-amber-900 leading-relaxed">
                    {t('profileW1.noMeasurementsDesc')}
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-2.5">
                  <div className="p-3.5 rounded-2xl bg-white border-[1.5px] border-slate-300/85 shadow-2xs">
                    <span className="text-[10px] font-bold text-slate-600 uppercase tracking-wider flex items-center gap-1.5">
                      <span className="w-2 h-2 rounded-full bg-sky-500" />
                      {t('profileW1.height')}
                    </span>
                    <span className="text-xl font-black font-mono text-slate-950 block mt-1">{userBody.height_cm} cm</span>
                  </div>
                  <div className="p-3.5 rounded-2xl bg-white border-[1.5px] border-slate-300/85 shadow-2xs">
                    <span className="text-[10px] font-bold text-slate-600 uppercase tracking-wider flex items-center gap-1.5">
                      <span className="w-2 h-2 rounded-full bg-violet-500" />
                      {t('profileW1.weight')}
                    </span>
                    <span className="text-xl font-black font-mono text-slate-950 block mt-1">{userBody.weight_kg} kg</span>
                  </div>
                  <div className="p-3.5 rounded-2xl bg-white border-[1.5px] border-slate-300/85 shadow-2xs">
                    <span className="text-[10px] font-bold text-slate-600 uppercase tracking-wider flex items-center gap-1.5">
                      <span className="w-2 h-2 rounded-full bg-emerald-500" />
                      {t('profileW1.chest')}
                    </span>
                    <span className="text-xl font-black font-mono text-slate-950 block mt-1">{userBody.chest_cm} cm</span>
                  </div>
                  <div className="p-3.5 rounded-2xl bg-white border-[1.5px] border-slate-300/85 shadow-2xs">
                    <span className="text-[10px] font-bold text-slate-600 uppercase tracking-wider flex items-center gap-1.5">
                      <span className="w-2 h-2 rounded-full bg-amber-500" />
                      {t('profileW1.waist')}
                    </span>
                    <span className="text-xl font-black font-mono text-slate-950 block mt-1">{userBody.waist_cm} cm</span>
                  </div>
                </div>
              )}

              <div className="p-3.5 rounded-2xl bg-white border-[1.5px] border-slate-300/85 space-y-2 shadow-2xs">
                <span className="text-[11px] font-extrabold text-slate-900 block">
                  {t('profileW1.easePref')}
                </span>
                <div className="flex gap-2">
                  {[
                    { id: 'standard' as const, label: t('profileW1.easeStandard') },
                    { id: 'slim' as const, label: t('profileW1.easeSlim') },
                    { id: 'loose' as const, label: t('profileW1.easeLoose') },
                  ].map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setEasePref(opt.id)}
                      className={`flex-1 py-1.5 px-2 rounded-lg text-[11px] font-bold text-center border-[1.5px] transition-all cursor-pointer ${
                        easePref === opt.id
                          ? 'bg-[#14171C] text-white border-[#14171C] shadow-2xs'
                          : 'bg-slate-50 border-slate-300 text-slate-800 hover:bg-slate-100'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenBiometrics();
                  }}
                  className="flex-1 py-2.5 px-3 rounded-xl bg-[#14171C] hover:bg-slate-800 text-white text-xs font-extrabold flex items-center justify-center gap-1.5 shadow-sm cursor-pointer border-0"
                >
                  <Ruler size={14} />
                  <span>{t('profileW1.updateMeasurements')}</span>
                </button>
                <a
                  href="/dashboard"
                  className="flex-1 py-2.5 px-3 rounded-xl bg-white hover:bg-slate-100 text-slate-900 border-[1.5px] border-slate-300 text-xs font-extrabold flex items-center justify-center gap-1.5 cursor-pointer text-center"
                >
                  <Camera size={14} />
                  <span>{t('profileW1.rescan3D')}</span>
                </a>
              </div>
            </div>
          )}

          {/* TAB 3: ĐƠN HÀNG CỦA TÔI (THEO LUỒNG ĐỒ ÁN TMĐT CHUẨN) */}
          {activeTab === 'orders' && (
            <div className="space-y-3.5">
              {/* Filter Pills */}
              <div className="flex gap-1.5 overflow-x-auto scrollbar-none pb-1">
                {[
                  { id: 'all', label: t('profileW1.orderFilterAll') },
                  { id: 'pending', label: t('profileW1.orderFilterPending') },
                  { id: 'confirmed', label: t('profileW1.orderFilterConfirmed') },
                  { id: 'shipping', label: t('profileW1.orderFilterShipping') },
                  { id: 'completed', label: t('profileW1.orderFilterCompleted') },
                  { id: 'cancelled', label: t('profileW1.orderFilterCancelled') },
                ].map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setOrderFilter(f.id)}
                    className={`px-3 py-1 rounded-full text-[11px] font-bold border transition-colors cursor-pointer whitespace-nowrap ${
                      orderFilter === f.id
                        ? 'bg-[#14171C] text-white border-[#14171C] shadow-2xs'
                        : 'bg-white text-stone-600 border-stone-200 hover:bg-stone-100'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>

              {/* Order List */}
              {userOrders.filter((o) => orderFilter === 'all' || o.status === orderFilter).length === 0 ? (
                <div className="p-8 text-center bg-stone-50 rounded-2xl border-2 border-dashed border-stone-200 space-y-2">
                  <Package size={28} className="text-stone-400 mx-auto" />
                  <p className="text-xs font-bold text-stone-700">{t('profileW1.ordersEmptyTitle')}</p>
                  <p className="text-[11px] text-stone-500">{t('profileW1.ordersEmptyDesc')}</p>
                </div>
              ) : (
                <div className="space-y-3">
                  {userOrders
                    .filter((o) => orderFilter === 'all' || o.status === orderFilter)
                    .map((order) => {
                      const isExpanded = selectedOrderDetails === order.id;

                      const getStatusBadge = () => {
                        switch (order.status) {
                          case 'pending':
                            return { label: t('profileW1.orderStatusPending'), cls: 'bg-amber-100 text-amber-900 border-amber-300' };
                          case 'confirmed':
                            return { label: t('profileW1.orderStatusConfirmed'), cls: 'bg-blue-100 text-blue-900 border-blue-300' };
                          case 'shipping':
                            return { label: t('profileW1.orderStatusShipping'), cls: 'bg-purple-100 text-purple-900 border-purple-300' };
                          case 'completed':
                            return { label: t('profileW1.orderStatusCompleted'), cls: 'bg-emerald-100 text-emerald-900 border-emerald-300' };
                          case 'cancelled':
                            return { label: t('profileW1.orderStatusCancelled'), cls: 'bg-rose-100 text-rose-900 border-rose-300' };
                          default:
                            return { label: order.status, cls: 'bg-stone-100 text-stone-800 border-stone-300' };
                        }
                      };

                      const badge = getStatusBadge();

                      return (
                        <div
                          key={order.id}
                          className="bg-white border-2 border-stone-200 rounded-2xl p-4 shadow-xs space-y-3 hover:border-slate-300 transition-all"
                        >
                          {/* Order Header */}
                          <div className="flex items-center justify-between pb-2 border-b border-stone-100">
                            <div>
                              <div className="flex items-center gap-2">
                                <span className="font-mono font-black text-xs text-blue-700">{order.id}</span>
                                <span className="text-[10px] text-stone-400">·</span>
                                <span className="text-[10px] font-bold text-amber-800">{order.store_name}</span>
                              </div>
                              <span className="text-[10px] text-stone-400 block mt-0.5">
                                {new Date(order.created_at).toLocaleDateString(t('profileW1.dateLocale'))} {new Date(order.created_at).toLocaleTimeString(t('profileW1.dateLocale'), { hour: '2-digit', minute: '2-digit' })}
                              </span>
                            </div>

                            <div className="flex items-center gap-1.5">
                              <span
                                className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${
                                  order.payment_status === 'refunded' || order.return_status === 'REFUNDED'
                                    ? 'bg-teal-50 text-teal-800 border-teal-200'
                                    : order.payment_status === 'paid'
                                      ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                      : 'bg-amber-50 text-amber-800 border-amber-200'
                                }`}
                              >
                                {order.payment_status === 'refunded' || order.return_status === 'REFUNDED'
                                  ? (locale === 'en' ? '✓ Refunded' : '✓ Đã hoàn tiền')
                                  : order.payment_status === 'paid'
                                    ? t('profileW1.paymentPaid')
                                    : t('profileW1.paymentUnpaid')}
                              </span>
                              <span className={`text-[10px] font-bold px-2.5 py-0.5 rounded-full border shadow-2xs ${badge.cls}`}>
                                {badge.label}
                              </span>
                            </div>
                          </div>

                          {/* Items Preview */}
                          <div className="space-y-2">
                            {order.items.map((it) => (
                              <div key={it.id} className="flex items-center justify-between gap-2.5 text-xs">
                                {it.product.image_url ? (
                                  <img
                                    src={it.product.image_url}
                                    alt={it.product.name}
                                    className="w-9 h-11 object-cover rounded-lg border border-stone-200 flex-shrink-0"
                                  />
                                ) : (
                                  <div className="w-9 h-11 rounded-lg border border-stone-200 bg-stone-100 flex items-center justify-center text-stone-400 flex-shrink-0">
                                    <Package size={15} />
                                  </div>
                                )}
                                <div className="flex-1 min-w-0">
                                  <h5 className="font-bold text-stone-900 truncate">
                                    {getLocalizedProductName(it.product, locale)}
                                  </h5>
                                  <div className="flex items-center gap-1.5 text-[10px] text-stone-500">
                                    <span className="font-semibold text-blue-700">{t('profileW1.orderSizePrefix')} {it.variant.size_label}</span>
                                    <span>·</span>
                                    <span>{t('profileW1.orderQtyPrefix')} {it.quantity}</span>
                                    {it.is_ai_recommended && (
                                      <span className="text-emerald-700 font-bold">{t('profileW1.orderAiFit')}</span>
                                    )}
                                  </div>
                                </div>
                                <span className="font-mono font-bold text-stone-800">
                                  {((it.product.sale_price || it.product.price) * it.quantity).toLocaleString('vi-VN')} ₫
                                </span>
                              </div>
                            ))}
                          </div>

                          {/* Expanded Details */}
                          {isExpanded && (
                            <div className="pt-2.5 border-t border-dashed border-stone-200 space-y-2 text-xs bg-stone-50/80 -mx-4 -mb-3 p-4 rounded-b-2xl">
                              <div className="grid grid-cols-2 gap-2 text-[11px]">
                                <div>
                                  <span className="text-stone-500 block">{t('profileW1.orderRecipient')}</span>
                                  <strong className="text-stone-900 font-bold">{order.recipient.full_name} ({order.recipient.phone})</strong>
                                </div>
                                <div>
                                  <span className="text-stone-500 block">{t('profileW1.orderPayment')}</span>
                                  <strong className="text-stone-900 font-bold">
                                    🌐 PayPal{order.paid_amount_usd ? ` ($${Number(order.paid_amount_usd).toFixed(2)})` : ''}
                                  </strong>
                                </div>
                                {order.paypal_capture_id && (
                                  <div className="col-span-2">
                                    <span className="text-stone-500 block">{t('profileW1.orderPaypalCaptureId')}</span>
                                    <strong className="font-mono text-blue-700">{order.paypal_capture_id}</strong>
                                  </div>
                                )}
                                <div className="col-span-2">
                                  <span className="text-stone-500 block">{t('profileW1.orderDeliveryAddress')}</span>
                                  <strong className="text-stone-900 font-bold">{order.recipient.address}, {order.recipient.city}</strong>
                                </div>
                                {order.recipient.note && (
                                  <div className="col-span-2">
                                    <span className="text-stone-500 block">{t('profileW1.orderNote')}</span>
                                    <span className="text-stone-700 italic">{order.recipient.note}</span>
                                  </div>
                                )}
                              </div>
                            </div>
                          )}

                          {/* Order Footer & Actions */}
                          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-stone-100">
                            <div>
                              <span className="text-[10px] text-stone-500 block">{t('profileW1.orderTotalAmount')}</span>
                              <strong className="text-sm font-mono font-black text-blue-700">
                                {order.total_amount.toLocaleString('vi-VN')} ₫
                              </strong>
                              {order.payment_status === 'unpaid' && order.status === 'pending' && (
                                <span className="block text-[10px] text-amber-700 font-medium mt-0.5">
                                  {t('profileW1.unpaidExpiryNotice')}
                                </span>
                              )}
                              {order.tracking_code && (
                                <span className="block text-[10.5px] font-mono text-indigo-700 font-semibold mt-0.5">
                                  {order.shipping_carrier ? `${order.shipping_carrier} · ` : ''}
                                  Mã vận đơn: {order.tracking_code}
                                </span>
                              )}
                              {order.buyer_confirmed_at && order.status === 'shipping' && (
                                <span className="block text-[10px] text-emerald-700 font-bold mt-0.5">
                                  ✓ Bạn đã xác nhận nhận hàng · Chờ Sàn duyệt hoàn tất
                                </span>
                              )}
                              {order.return_status === 'REQUESTED' && (
                                <span className="block text-[10px] text-amber-700 font-bold mt-0.5">
                                  ⏳ Đang chờ Shop duyệt yêu cầu hoàn hàng
                                </span>
                              )}
                              {order.return_status === 'SHOP_APPROVED' && (
                                <span className="block text-[10px] text-blue-700 font-bold mt-0.5">
                                  ✓ Shop đã đồng ý hoàn hàng · Chờ Sàn hoàn tiền về STK
                                </span>
                              )}
                              {order.return_status === 'SHOP_REJECTED' && (
                                <span className="block text-[10px] text-rose-700 font-bold mt-0.5">
                                  ✗ Shop đã từ chối yêu cầu hoàn hàng
                                </span>
                              )}
                            </div>

                            <div className="flex gap-2 flex-wrap">
                              {order.status === 'shipping' &&
                                !order.buyer_confirmed_at &&
                                order.return_status !== 'REQUESTED' &&
                                order.return_status !== 'SHOP_APPROVED' && (
                                  <>
                                    {confirmDeliveryId === order.id ? (
                                      <div className="flex items-center gap-1">
                                        <button
                                          type="button"
                                          onClick={() => {
                                            void confirmDelivery(order.id);
                                            setConfirmDeliveryId(null);
                                          }}
                                          className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold cursor-pointer"
                                        >
                                          Xác nhận đã nhận
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => setConfirmDeliveryId(null)}
                                          className="px-2 py-1 rounded-lg bg-stone-100 text-stone-700 text-[11px] font-bold cursor-pointer"
                                        >
                                          Chưa
                                        </button>
                                      </div>
                                    ) : (
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setReturnOrderId(null);
                                          setConfirmDeliveryId(order.id);
                                        }}
                                        className="px-3 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold cursor-pointer shadow-2xs transition"
                                      >
                                        ✓ Đã nhận được hàng
                                      </button>
                                    )}

                                    <button
                                      type="button"
                                      onClick={() => {
                                        setConfirmDeliveryId(null);
                                        setReturnOrderId(returnOrderId === order.id ? null : order.id);
                                        setReturnReasonInput('');
                                      }}
                                      className="px-2.5 py-1 rounded-lg border border-amber-300 text-amber-800 bg-amber-50 hover:bg-amber-100 text-[11px] font-bold cursor-pointer"
                                    >
                                      Yêu cầu hoàn hàng
                                    </button>
                                  </>
                                )}
                              {order.status === 'pending' && (
                                confirmCancelId === order.id ? (
                                  <div className="flex items-center gap-1">
                                    <button
                                      type="button"
                                      onClick={() => {
                                        cancelOrder(order.id);
                                        setConfirmCancelId(null);
                                      }}
                                      className="px-2.5 py-1 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-bold cursor-pointer"
                                    >
                                      {t('profileW1.confirmCancelOrder')}
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setConfirmCancelId(null)}
                                      className="px-2 py-1 rounded-lg bg-stone-100 text-stone-700 text-[11px] font-bold cursor-pointer"
                                    >
                                      {t('profileW1.keepOrder')}
                                    </button>
                                  </div>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => setConfirmCancelId(order.id)}
                                    className="px-2.5 py-1 rounded-lg border border-rose-300 text-rose-600 hover:bg-rose-50 text-[11px] font-bold cursor-pointer"
                                  >
                                    {t('profileW1.cancelOrder')}
                                  </button>
                                )
                              )}

                              <button
                                type="button"
                                onClick={() => setSelectedOrderDetails(isExpanded ? null : order.id)}
                                className="px-3 py-1 rounded-lg bg-stone-100 hover:bg-stone-200 text-stone-800 text-[11px] font-bold cursor-pointer transition-colors"
                              >
                                {isExpanded ? t('profileW1.collapseDetails') : t('profileW1.viewDetails')}
                              </button>
                            </div>
                          </div>

                          {returnOrderId === order.id && (
                            <div className="mt-2 p-3 rounded-xl bg-amber-50 border border-amber-200 space-y-2">
                              <p className="text-[11px] font-bold text-amber-900">
                                Nhập lý do hoàn hàng / sai sót sản phẩm (gửi Shop xác nhận):
                              </p>
                              <div className="flex gap-2">
                                <input
                                  type="text"
                                  value={returnReasonInput}
                                  onChange={(e) => setReturnReasonInput(e.target.value)}
                                  placeholder="VD: Sản phẩm bị rách / sai size so với bảng đo..."
                                  className="flex-1 h-8 px-2.5 rounded-lg bg-white border border-amber-300 text-xs text-slate-900 focus:outline-none focus:border-amber-500"
                                />
                                <button
                                  type="button"
                                  onClick={async () => {
                                    const res = await requestReturn(order.id, returnReasonInput);
                                    if (res.success) {
                                      setReturnOrderId(null);
                                      setReturnReasonInput('');
                                    }
                                  }}
                                  className="px-3 h-8 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-[11px] font-bold cursor-pointer shrink-0"
                                >
                                  Gửi Shop duyệt
                                </button>
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })}
                </div>
              )}
            </div>
          )}

          {/* TAB 3: ĐĂNG KÝ GIAN HÀNG SHOP (QUY TRÌNH DUYỆT QUA ADMIN) */}
          {activeTab === 'merchant' && (
            <div className="space-y-3.5">
              {isApprovedStore ? (
                <div className="p-4 rounded-2xl bg-emerald-50 border-2 border-emerald-300 space-y-3 text-center">
                  <div className="w-12 h-12 rounded-full bg-emerald-600 text-white flex items-center justify-center mx-auto shadow-sm">
                    <CheckCircle2 size={24} />
                  </div>
                  <div>
                    <h4 className="font-black text-sm text-emerald-950">
                      {t('profileW1.merchantApprovedTitle')}
                    </h4>
                    <p className="text-xs text-emerald-800 mt-1">
                      {t('profileW1.merchantBrandLabel')} <strong>{currentStore?.brand_name || 'FitVision Partner'}</strong>
                    </p>
                    <p className="text-[11px] text-emerald-700 mt-0.5">
                      {t('profileW1.merchantApprovedDesc')}
                    </p>
                  </div>
                  <a
                    href="/shop"
                    className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold text-xs shadow-md transition-all cursor-pointer"
                  >
                    <Store size={15} />
                    <span>{t('profileW1.merchantEnterStudio')}</span>
                    <ChevronRight size={14} />
                  </a>
                </div>
              ) : isPendingStore ? (
                <div className="p-4 rounded-2xl bg-amber-50 border-2 border-amber-300 space-y-3 text-center">
                  <div className="w-12 h-12 rounded-full bg-amber-500 text-white flex items-center justify-center mx-auto shadow-sm">
                    <Clock size={24} className="animate-spin" />
                  </div>
                  <div>
                    <h4 className="font-black text-sm text-amber-950">
                      {t('profileW1.merchantPendingTitle')}
                    </h4>
                    <p className="text-xs text-amber-800 mt-1">
                      {t('profileW1.merchantShopLabel')} <strong>{currentStore?.brand_name || t('profileW1.merchantPendingShopFallback')}</strong>
                    </p>
                    <p className="text-[11px] text-amber-700 mt-0.5 leading-relaxed">
                      {t('profileW1.merchantPendingDesc')}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      openStatusModal();
                    }}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-white border border-amber-300 text-amber-900 font-extrabold text-xs hover:bg-amber-100 cursor-pointer"
                  >
                    <span>{t('profileW1.merchantViewPending')}</span>
                  </button>
                </div>
              ) : (
                <div className="p-4 rounded-2xl bg-amber-50/70 border-2 border-amber-200 space-y-3 text-left">
                  <div className="flex items-center gap-2">
                    <Store size={20} className="text-amber-700" />
                    <h4 className="font-black text-sm text-amber-950">
                      {t('profileW1.merchantRegisterTitle')}
                    </h4>
                  </div>
                  <p className="text-xs text-amber-800 leading-relaxed">
                    {t('profileW1.merchantRegisterDesc')}
                  </p>
                  <div className="p-3 rounded-xl bg-white border border-amber-200 text-[11px] text-stone-700 space-y-1">
                    <div className="flex items-center gap-1.5 font-bold text-amber-900">
                      <Sparkles size={13} className="text-amber-600" />
                      <span>{t('profileW1.merchantProcessHeading')}</span>
                    </div>
                    <p className="text-stone-600 pl-4">
                      {t('profileW1.merchantStep1')}<br />
                      {t('profileW1.merchantStep2')}<br />
                      {t('profileW1.merchantStep3')}
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      openOnboarding();
                    }}
                    className="w-full py-2.5 px-4 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-extrabold text-xs shadow-md flex items-center justify-center gap-2 cursor-pointer transition-all"
                  >
                    <Store size={15} />
                    <span>{t('profileW1.merchantSubmitCta')}</span>
                  </button>
                </div>
              )}
            </div>
          )}

        </div>

        {/* Footer Logout Action */}
        <div className="p-4 bg-slate-50 border-t border-slate-200 flex items-center justify-between flex-shrink-0">
          <button
            type="button"
            onClick={() => {
              signOut();
              onClose();
            }}
            className="px-4 py-2 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-600 border border-rose-200 font-bold text-xs flex items-center gap-2 transition-all cursor-pointer"
          >
            <LogOut size={15} />
            <span>{t('profileW1.signOut')}</span>
          </button>

          <button
            type="button"
            onClick={onClose}
            className="px-5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-bold text-xs border border-slate-900 transition-all cursor-pointer shadow-2xs"
          >
            {t('profileW1.close')}
          </button>
        </div>

      </div>
    </div>
  );
};

