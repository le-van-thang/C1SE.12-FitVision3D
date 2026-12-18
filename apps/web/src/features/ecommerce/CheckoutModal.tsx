import React, { useState, useEffect } from 'react';
import {
  X,
  ShoppingBag,
  MapPin,
  CreditCard,
  ShieldCheck,
  CheckCircle2,
  Copy,
  Check,
  Sparkles,
  Truck,
  Tag,
  BookOpen,
  Globe,
  AlertTriangle,
} from 'lucide-react';
import type { CartItem, UserBodyProfile, Order, OrderMeasurementSnapshot } from './types';
import { useAuth } from '@/context/AuthContext';
import { useOrders } from '@/context/OrderContext';
import { useI18n } from '@/i18n';
import { getLocalizedProductName } from '@/utils/productLocalization';
import { loadPlatformConfig, type PlatformVoucher } from '@/services/platformConfig';
import { commerceApi, type CheckoutPreviewPricing, type PayPalPublicConfig } from '@/services/commerceApi';
import { showGlobalToast } from '@/components/common/GlobalToastHost';
import { loadFullScanSnapshot } from '@/utils/bodyProfileStorage';
import { PayPalSmartButton } from './PayPalSmartButton';

type PaymentPhase = 'idle' | 'creating_order' | 'awaiting_payment' | 'capturing';

interface CheckoutModalProps {
  isOpen: boolean;
  onClose: () => void;
  items: CartItem[];
  onClearCart: () => void;
  userBody?: UserBodyProfile;
  hasBodyProfile?: boolean;
  onOpenMyOrders?: () => void;
  onBackToCart?: () => void;
}

export const CheckoutModal: React.FC<CheckoutModalProps> = ({
  isOpen,
  onClose,
  items,
  onClearCart,
  userBody,
  hasBodyProfile = false,
  onOpenMyOrders,
  onBackToCart,
}) => {
  const {
    currentUser,
    isAuthenticated,
    getUserProfileDetails,
    openSignIn,
    userAddresses,
    defaultAddress,
    saveAddress,
    setDefaultAddress,
    updateUserProfile,
    paypalAccount,
    savePayPalAccount,
  } = useAuth();
  const { recordCapturedOrders } = useOrders();
  const { t, locale } = useI18n();

  const [step, setStep] = useState<'checkout' | 'success'>('checkout');
  const [createdOrder, setCreatedOrder] = useState<Order | null>(null);
  const [createdOrders, setCreatedOrders] = useState<Order[]>([]);
  const [paypalConfig, setPaypalConfig] = useState<PayPalPublicConfig | null>(null);
  const [captureMeta, setCaptureMeta] = useState<{
    paypalOrderId?: string;
    captureId?: string;
    totalUsd?: number;
    exchangeRateVnd?: number;
    payerEmail?: string | null;
  } | null>(null);

  const savedDetails = getUserProfileDetails(currentUser?.id);

  // Form Fields (zero hardcoded PII — populated from defaultAddress or authenticated user profile)
  const [fullName, setFullName] = useState(defaultAddress?.recipientName || currentUser?.full_name || '');
  const [phone, setPhone] = useState(defaultAddress?.phone || savedDetails?.phone || '');
  const [city, setCity] = useState(defaultAddress?.city || savedDetails?.city || '');
  const [address, setAddress] = useState(defaultAddress?.detailedAddress || savedDetails?.address || '');
  const [note, setNote] = useState('');
  const [paymentPhase, setPaymentPhase] = useState<PaymentPhase>('idle');
  const [formError, setFormError] = useState<string | null>(null);
  const [unpaidBanner, setUnpaidBanner] = useState<string | null>(null);
  const [showExitConfirm, setShowExitConfirm] = useState(false);
  const [pendingGoBackToCart, setPendingGoBackToCart] = useState(false);
  const [paypalResetSeq, setPaypalResetSeq] = useState(0);
  const [showAddressPicker, setShowAddressPicker] = useState(false);
  const [selectedAddressId, setSelectedAddressId] = useState<string | null>(defaultAddress?.id || null);
  const [isCustomAddressMode, setIsCustomAddressMode] = useState(userAddresses.length === 0);
  const [saveToAddressBook, setSaveToAddressBook] = useState(userAddresses.length === 0);
  const [makeNewAddressDefault, setMakeNewAddressDefault] = useState(userAddresses.length === 0);
  const [savingAddressNow, setSavingAddressNow] = useState(false);
  const [savePayPalAfterCheckout, setSavePayPalAfterCheckout] = useState(!paypalAccount);

  const isBusy = paymentPhase === 'creating_order' || paymentPhase === 'capturing';
  const isFormLocked = paymentPhase !== 'idle';

  // Coupon code & authoritative backend checkout preview pricing
  const [couponCode, setCouponCode] = useState('');
  const [appliedCouponCode, setAppliedCouponCode] = useState('');
  const [couponError, setCouponError] = useState<string | null>(null);
  const [couponSuccess, setCouponSuccess] = useState<string | null>(null);
  const [previewPricing, setPreviewPricing] = useState<CheckoutPreviewPricing | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [previewReloadTick, setPreviewReloadTick] = useState(0);
  const [pendingPriceConfirm, setPendingPriceConfirm] = useState<CheckoutPreviewPricing | null>(null);
  const previewSeqRef = React.useRef(0);

  // Copy states
  const [copiedField, setCopiedField] = useState<string | null>(null);

  // Sync recipient PII strictly per signed-in user & load PayPal gateway config
  useEffect(() => {
    if (isOpen) {
      const details = getUserProfileDetails(currentUser?.id);
      if (defaultAddress) {
        setFullName(defaultAddress.recipientName || currentUser?.full_name || '');
        setPhone(defaultAddress.phone || details?.phone || '');
        setCity(defaultAddress.city || details?.city || '');
        setAddress(defaultAddress.detailedAddress || details?.address || '');
      } else {
        setFullName(currentUser?.full_name || '');
        setPhone(details?.phone || '');
        setCity(details?.city || '');
        setAddress(details?.address || '');
      }
      setNote('');
      setFormError(null);
      setUnpaidBanner(null);
      setShowExitConfirm(false);
      setPendingGoBackToCart(false);
      setPaypalResetSeq(0);
      setCouponCode('');
      setAppliedCouponCode('');
      setCouponError(null);
      setCouponSuccess(null);
      setPreviewPricing(null);
      setPreviewError(null);
      setPendingPriceConfirm(null);
      setStep('checkout');
      setCreatedOrder(null);
      setCreatedOrders([]);
      setCaptureMeta(null);
      setPaymentPhase('idle');
      setShowAddressPicker(false);
      setSelectedAddressId(defaultAddress?.id || null);
      setIsCustomAddressMode(userAddresses.length === 0);
      setSaveToAddressBook(userAddresses.length === 0);
      setMakeNewAddressDefault(userAddresses.length === 0);

      let active = true;
      void commerceApi.getPayPalConfig().then((res) => {
        if (!active) return;
        const envClientId = (import.meta.env.VITE_PAYPAL_CLIENT_ID as string | undefined) || '';
        if (res.success && res.data) {
          setPaypalConfig({
            ...res.data,
            clientId: res.data.clientId || envClientId,
          });
        } else {
          setPaypalConfig({
            configured: Boolean(envClientId),
            mode: 'sandbox',
            clientId: envClientId,
            vndRate: 25400,
            platformFeeRate: 0.05,
            holdDays: 0,
          });
        }
      });
      return () => {
        active = false;
      };
    } else {
      setCouponCode('');
      setAppliedCouponCode('');
      setCouponError(null);
      setCouponSuccess(null);
      setPreviewPricing(null);
      setPreviewError(null);
      setPendingPriceConfirm(null);
      setFormError(null);
      setUnpaidBanner(null);
      setShowExitConfirm(false);
      setPendingGoBackToCart(false);
      setStep('checkout');
      setCreatedOrder(null);
      setCreatedOrders([]);
      setCaptureMeta(null);
      setPaymentPhase('idle');
      setShowAddressPicker(false);
      setSelectedAddressId(defaultAddress?.id || null);
      setIsCustomAddressMode(userAddresses.length === 0);
      setSaveToAddressBook(userAddresses.length === 0);
      setMakeNewAddressDefault(userAddresses.length === 0);
      setSavePayPalAfterCheckout(!paypalAccount);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, currentUser?.id]);

  // Hydrate defaultAddress if settingsApi.getAll() finishes loading AFTER modal opens
  useEffect(() => {
    if (!isOpen || !defaultAddress) return;
    if (!address.trim() && !city.trim()) {
      setFullName(defaultAddress.recipientName || currentUser?.full_name || '');
      setPhone(defaultAddress.phone || '');
      setCity(defaultAddress.city || '');
      setAddress(defaultAddress.detailedAddress || '');
      setSelectedAddressId(defaultAddress.id);
      setIsCustomAddressMode(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, defaultAddress?.id, userAddresses.length]);

  const escapeCloseRef = React.useRef<() => void>(() => undefined);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isBusy) {
        escapeCloseRef.current();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, isBusy]);

  const [liveVouchers, setLiveVouchers] = useState<PlatformVoucher[]>(() =>
    loadPlatformConfig().vouchers
  );

  // Sync live vouchers from PostgreSQL whenever Checkout opens so newly added / paused / expired codes reflect immediately
  useEffect(() => {
    if (!isOpen) return;
    let active = true;
    commerceApi.listVouchers().then((res) => {
      if (!active || !res.success || !Array.isArray(res.data)) return;
      const mapped: PlatformVoucher[] = res.data.map((v) => ({
        code: v.code,
        discountType: v.discount_type,
        discountValue: v.discount_value,
        titleVi: v.title_vi,
        titleEn: v.title_en,
        subVi: v.sub_vi || '',
        subEn: v.sub_en || '',
        active: Boolean(v.is_active),
        showOnStorefront: Boolean(v.show_on_storefront),
        startsAt: v.starts_at ?? null,
        expiresAt: v.expires_at ?? null,
        minOrderAmount: Number(v.min_order_amount || 0),
        maxDiscountAmount: v.max_discount_amount ?? null,
        usageLimit: v.usage_limit ?? null,
        usedCount: Number(v.used_count || 0),
      }));
      setLiveVouchers(mapped);
    });
    return () => {
      active = false;
    };
  }, [isOpen]);

  const itemsSignature = items
    .map((ci) => `${ci.id}:${ci.product.id}:${ci.variant?.id || ''}:${ci.variant?.size_label || ''}:${ci.quantity}`)
    .join('|');

  // Authoritative backend preview pricing — re-fetched on items, variant/size, quantity, or voucher change; stale responses discarded
  useEffect(() => {
    if (!isOpen || !isAuthenticated || items.length === 0) {
      previewSeqRef.current += 1;
      setPreviewPricing(null);
      setPreviewLoading(false);
      setPreviewError(null);
      return;
    }

    const seq = ++previewSeqRef.current;
    setPreviewLoading(true);
    setPreviewError(null);

    void commerceApi
      .previewCheckout({
        items: items.map((item) => ({
          id: item.id,
          product_id: item.product.id,
          variant_id: item.variant.id,
          sku: item.variant.sku,
          color_name: item.variant.color_name,
          size_label: item.variant.size_label,
          quantity: item.quantity,
        })),
        coupon_code: appliedCouponCode || undefined,
      })
      .then((res) => {
        if (seq !== previewSeqRef.current) return; // Discard late stale response
        if (res.success && res.data) {
          setPreviewPricing(res.data);
          setPreviewError(null);
          if (appliedCouponCode) {
            if (res.data.voucherUsed && res.data.voucherDiscountVnd > 0) {
              setCouponError(null);
              setCouponSuccess(
                t('checkoutW1.couponApplied', {
                  code: appliedCouponCode,
                  label: `-${res.data.voucherDiscountVnd.toLocaleString('vi-VN')} ₫`,
                  amount: res.data.voucherDiscountVnd.toLocaleString('vi-VN'),
                })
              );
            } else if (res.data.voucherWarning) {
              setCouponSuccess(null);
              setCouponError(res.data.voucherWarning);
            } else {
              setCouponSuccess(null);
              setCouponError(t('checkoutW1.voucherReplacedByCombo'));
            }
          }
        } else {
          setPreviewPricing(null);
          setPreviewError(res.error?.message || t('checkoutW1.pricingError'));
        }
      })
      .catch(() => {
        if (seq !== previewSeqRef.current) return;
        setPreviewPricing(null);
        setPreviewError(t('checkoutW1.pricingError'));
      })
      .finally(() => {
        if (seq === previewSeqRef.current) {
          setPreviewLoading(false);
        }
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, isAuthenticated, itemsSignature, appliedCouponCode, previewReloadTick]);

  if (!isOpen) return null;

  const shopGroups = items.reduce<Record<string, { storeName: string; items: CartItem[] }>>((acc, item) => {
    const key = item.product.shop_id
      ? `id:${item.product.shop_id}`
      : `brand:${(item.product.brand_name || 'FitVision Atelier').trim().toLowerCase()}`;
    if (!acc[key]) {
      acc[key] = { storeName: item.product.brand_name || 'FitVision Atelier', items: [] };
    }
    acc[key].items.push(item);
    return acc;
  }, {});
  const shopGroupList = Object.values(shopGroups);

  const nowMs = Date.now();
  const availableVouchers = liveVouchers.filter((v) => {
    if (!v.active) return false;
    if (v.startsAt && new Date(v.startsAt).getTime() > nowMs) return false;
    if (v.expiresAt && new Date(v.expiresAt).getTime() < nowMs) return false;
    if (v.usageLimit && Number(v.usedCount || 0) >= v.usageLimit) return false;
    return true;
  });

  const applyVoucherByCode = async (rawCode: string) => {
    setCouponError(null);
    setCouponSuccess(null);

    const code = rawCode.trim().toUpperCase();
    setCouponCode(code);
    if (!code) {
      setAppliedCouponCode('');
      setCouponError(t('checkoutW1.couponRequired'));
      return;
    }

    const fallbackItemsSubtotal = items.reduce((sum, ci) => {
      const unitPrice =
        ci.product.sale_price && ci.product.sale_price > 0 ? ci.product.sale_price : ci.product.price;
      return sum + unitPrice * ci.quantity;
    }, 0);
    const baseSub = previewPricing?.subtotalVnd ?? fallbackItemsSubtotal;
    const serverRes = await commerceApi.validateVoucher({
      code,
      subtotalVnd: baseSub,
      discountBaseSubtotalVnd: previewPricing?.subOrders?.[0]?.subtotalVnd ?? baseSub,
      items: items.map((ci) => {
        const unitPrice = ci.product.sale_price && ci.product.sale_price > 0 ? ci.product.sale_price : ci.product.price;
        return {
          shop_id: (ci.product as any).shop_id || null,
          brand_name: ci.product.brand_name || null,
          quantity: ci.quantity,
          unit_price: unitPrice,
          line_total: unitPrice * ci.quantity,
        };
      }),
    });

    if (serverRes.success && serverRes.data?.valid) {
      setAppliedCouponCode(code);
      return;
    }

    setAppliedCouponCode('');
    setCouponError(serverRes.error?.message || t('checkoutW1.couponInvalid'));
  };

  const handleApplyCoupon = (e: React.FormEvent) => {
    e.preventDefault();
    void applyVoucherByCode(couponCode);
  };

  const handleClearCoupon = () => {
    setCouponCode('');
    setAppliedCouponCode('');
    setCouponError(null);
    setCouponSuccess(null);
  };

  const handleConfirmUpdatedPricing = () => {
    if (!pendingPriceConfirm) return;
    setPreviewPricing(pendingPriceConfirm);
    setPendingPriceConfirm(null);
    setFormError(null);
    setPaypalResetSeq((n) => n + 1);
  };

  const handleCopy = (text: string, field: string) => {
    navigator.clipboard.writeText(text);
    setCopiedField(field);
    setTimeout(() => setCopiedField(null), 2000);
  };

  const isPricingReady =
    Boolean(previewPricing) && !previewLoading && !previewError && !pendingPriceConfirm;
  const resolvedPayPalClientId =
    paypalConfig?.clientId || (import.meta.env.VITE_PAYPAL_CLIENT_ID as string | undefined) || '';

  const buildMeasurementSnapshot = (): OrderMeasurementSnapshot | null => {
    if (!currentUser?.id) return null;
    const fullScan = loadFullScanSnapshot(currentUser.id);
    if (fullScan) {
      return {
        stature_cm: fullScan.biometric.stature_cm,
        weight_kg: fullScan.biometric.weight_kg,
        gender: fullScan.biometric.gender,
        calculated_bmi: fullScan.biometric.calculated_bmi ?? undefined,
        chest_circ_cm: fullScan.measurement.chest_circ_cm,
        waist_circ_cm: fullScan.measurement.waist_circ_cm,
        hip_circ_cm: fullScan.measurement.hip_circ_cm,
        shoulder_breadth_cm: fullScan.measurement.shoulder_breadth_cm ?? null,
        arm_length_cm: fullScan.measurement.arm_length_cm ?? null,
        inseam_cm: fullScan.measurement.inseam_cm ?? null,
        bicep_circ_cm: fullScan.measurement.bicep_circ_cm ?? null,
        wrist_circ_cm: fullScan.measurement.wrist_circ_cm ?? null,
        thigh_circ_cm: fullScan.measurement.thigh_circ_cm ?? null,
        calf_circ_cm: fullScan.measurement.calf_circ_cm ?? null,
        ankle_circ_cm: fullScan.measurement.ankle_circ_cm ?? null,
        source: 'scan',
        captured_at: fullScan.updatedAt,
      };
    }
    if (hasBodyProfile && userBody && userBody.height_cm > 0 && userBody.chest_cm > 0) {
      const hM = userBody.height_cm / 100;
      return {
        stature_cm: userBody.height_cm,
        weight_kg: userBody.weight_kg,
        gender: userBody.gender,
        calculated_bmi: hM > 0 ? Math.round((userBody.weight_kg / (hM * hM)) * 100) / 100 : undefined,
        chest_circ_cm: userBody.chest_cm,
        waist_circ_cm: userBody.waist_cm,
        hip_circ_cm: userBody.hip_cm,
        shoulder_breadth_cm: userBody.shoulder_cm ?? null,
        arm_length_cm: userBody.arm_length_cm ?? null,
        inseam_cm: userBody.inseam_cm ?? null,
        source: userBody.source || 'manual',
        captured_at: userBody.updated_at || new Date().toISOString(),
      };
    }
    return null;
  };

  const validateCheckoutBeforePayPal = (): string | null => {
    setFormError(null);
    if (!isAuthenticated || !currentUser?.id) {
      openSignIn();
      return t('checkoutW1.signInRequiredPayPal');
    }
    if (items.length === 0) {
      const msg = t('checkoutW1.noItemsSelected');
      setFormError(msg);
      return msg;
    }
    if (!fullName.trim() || !phone.trim() || !address.trim() || !city.trim()) {
      const msg = t('checkoutW1.incompleteAddress');
      setFormError(msg);
      return msg;
    }
    if (!isPricingReady || !previewPricing) {
      const msg = previewError || t('checkoutW1.pricingLoading');
      setFormError(msg);
      return msg;
    }
    return null;
  };

  const persistCheckoutAddressIfRequested = async (options?: { warnOnFailure?: boolean }): Promise<boolean> => {
    if (!saveToAddressBook || !address.trim() || !city.trim() || !fullName.trim() || !phone.trim()) {
      return false;
    }
    const cleanNorm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ');
    const matchedExisting = userAddresses.find(
      (a) =>
        cleanNorm(a.phone) === cleanNorm(phone) &&
        cleanNorm(a.detailedAddress) === cleanNorm(address) &&
        cleanNorm(a.city) === cleanNorm(city)
    );
    const wantsDefault = userAddresses.length === 0 || makeNewAddressDefault;
    let savedOk = false;
    if (matchedExisting) {
      savedOk = true;
      if (wantsDefault && !matchedExisting.isDefault) {
        const defRes = await setDefaultAddress(matchedExisting.id);
        savedOk = defRes.success;
      }
    } else {
      const addrRes = await saveAddress({
        recipientName: fullName.trim(),
        phone: phone.trim(),
        city: city.trim(),
        detailedAddress: address.trim(),
        label: userAddresses.length === 0 ? 'home' : 'other',
        isDefault: wantsDefault,
      });
      savedOk = addrRes.success;
      if (!addrRes.success && options?.warnOnFailure) {
        showGlobalToast({
          type: 'warning',
          title: locale === 'en' ? 'Address not saved to Address Book' : 'Chưa lưu được vào Sổ Địa Chỉ',
          message:
            addrRes.error ||
            (locale === 'en'
              ? 'Could not save this address to your Address Book. Please check your phone number & address.'
              : 'Chưa lưu được địa chỉ này vào Sổ Địa Chỉ. Vui lòng kiểm tra lại SĐT & địa chỉ chi tiết.'),
        });
      }
    }
    if (savedOk && wantsDefault) {
      void updateUserProfile({
        phone: phone.trim(),
        city: city.trim(),
        address: address.trim(),
      });
    }
    return savedOk;
  };

  const handleSaveAddressNow = async () => {
    if (!fullName.trim() || !phone.trim() || !city.trim() || !address.trim()) {
      setFormError(t('checkoutW1.incompleteAddress'));
      return;
    }
    setSavingAddressNow(true);
    setFormError(null);
    try {
      const ok = await persistCheckoutAddressIfRequested({ warnOnFailure: true });
      if (ok) {
        setIsCustomAddressMode(false);
      }
    } finally {
      setSavingAddressNow(false);
    }
  };

  const handleCreatePayPalServerOrder = async (): Promise<string | null> => {
    if (!previewPricing || !isPricingReady) {
      const msg = previewError || t('checkoutW1.pricingError');
      setFormError(msg);
      throw new Error(msg);
    }
    setPaymentPhase('creating_order');
    setFormError(null);
    setUnpaidBanner(null);
    setShowExitConfirm(false);
    let createdPaypalOrderId: string | null = null;
    let isPriceChanged409 = false;
    try {
      // Lưu ngay vào Sổ Địa Chỉ khi khách bắt đầu thanh toán (tránh mất địa chỉ mặc định nếu hủy/thử lại PayPal)
      if (saveToAddressBook) {
        await persistCheckoutAddressIfRequested({ warnOnFailure: true });
      }
      const estimatedDelivery = t('checkoutW1.estimatedDeliveryRange');

      const res = await commerceApi.createPayPalOrder({
        customer_name: fullName.trim(),
        recipient: {
          full_name: fullName.trim(),
          phone: phone.trim(),
          address: address.trim(),
          city: city.trim(),
          note: note.trim(),
        },
        items: items.map((item) => ({
          product_id: item.product.id,
          variant_id: item.variant.id,
          sku: item.variant.sku,
          color_name: item.variant.color_name,
          size_label: item.variant.size_label,
          quantity: item.quantity,
        })),
        coupon_code: previewPricing.voucherUsed ? appliedCouponCode || undefined : undefined,
        estimated_delivery: estimatedDelivery,
        measurement_snapshot: buildMeasurementSnapshot(),
        expected_pricing: previewPricing.expectedPricing,
      });

      if (!res.success && res.data?.reason === 'COMBO_OR_PRICE_CHANGED' && res.data?.pricing) {
        isPriceChanged409 = true;
        setPendingPriceConfirm(res.data.pricing);
        setFormError(null);
        throw new Error(res.error?.message || t('checkoutW1.priceChangedTitle'));
      }

      if (!res.success || !res.data?.paypalOrderId) {
        const msg = res.error?.message || t('checkoutW1.paypalInitError');
        setFormError(msg);
        throw new Error(msg);
      }

      createdPaypalOrderId = res.data.paypalOrderId;
      setCaptureMeta({
        paypalOrderId: res.data.paypalOrderId,
        totalUsd: res.data.totalUsd,
        exchangeRateVnd: res.data.exchangeRateVnd,
      });
      return res.data.paypalOrderId;
    } catch (err) {
      const msg = err instanceof Error ? err.message : t('checkoutW1.paypalCreateOrderError');
      if (!isPriceChanged409) {
        setFormError(msg);
      }
      throw err instanceof Error ? err : new Error(msg);
    } finally {
      // Transition to awaiting_payment on success so PayPal inline Debit/Credit Card fields remain unlocked and focusable.
      setPaymentPhase(createdPaypalOrderId ? 'awaiting_payment' : 'idle');
    }
  };

  const handleApprovePayPalCapture = async (paypalOrderId: string) => {
    setPaymentPhase('capturing');
    setFormError(null);
    setUnpaidBanner(null);
    setShowExitConfirm(false);
    try {
      const res = await commerceApi.capturePayPalOrder(paypalOrderId);
      if (!res.success || !res.data?.orders?.length) {
        setFormError(res.error?.message || t('checkoutW1.paypalCaptureError'));
        return;
      }
      await persistCheckoutAddressIfRequested({ warnOnFailure: true });
      if (!savedDetails?.phone && phone.trim()) {
        void updateUserProfile({
          phone: phone.trim(),
          city: city.trim() || undefined,
          address: address.trim() || undefined,
        });
      }
      const capturedPayerEmail = res.data.payerEmail?.trim().toLowerCase();
      if (
        savePayPalAfterCheckout &&
        capturedPayerEmail &&
        capturedPayerEmail !== paypalAccount?.paypalEmail?.toLowerCase()
      ) {
        void savePayPalAccount({ paypalEmail: capturedPayerEmail, verifiedViaCheckout: true });
      }
      setCaptureMeta((prev) => ({
        ...prev,
        paypalOrderId: res.data!.paypalOrderId,
        captureId: res.data!.captureId,
        totalUsd: res.data!.grossUsd || prev?.totalUsd,
        payerEmail: res.data!.payerEmail,
      }));
      recordCapturedOrders(res.data.orders);
      setCreatedOrders(res.data.orders);
      setCreatedOrder(res.data.orders[0]);
      onClearCart();
      setStep('success');
    } finally {
      setPaymentPhase('idle');
    }
  };

  const notifyUnpaidExitToast = () => {
    if (items.length === 0) return;
    showGlobalToast({
      type: 'warning',
      title: locale === 'en' ? 'Payment Not Completed' : 'Chưa hoàn tất thanh toán',
      message:
        locale === 'en'
          ? 'Your order has not been paid yet. Your items remain in the cart.'
          : 'Đơn hàng chưa được thanh toán; sản phẩm vẫn được giữ trong giỏ hàng.',
      durationMs: 5000,
    });
  };

  const handlePayPalCancelOrError = (paypalOrderId: string | null, reason?: string) => {
    const activeId = paypalOrderId || captureMeta?.paypalOrderId || null;
    setPaymentPhase('idle');
    setShowExitConfirm(false);
    setCaptureMeta((prev) => (prev ? { ...prev, paypalOrderId: undefined } : null));
    if (activeId) {
      void commerceApi.cancelPendingPayPalOrder(activeId);
    }
    const defaultMsg =
      locale === 'en'
        ? 'Payment not completed — PayPal checkout was closed. No charge was made and your items remain in the cart.'
        : 'Bạn chưa hoàn tất thanh toán — Giao dịch PayPal đã được hủy, chưa trừ tiền và sản phẩm vẫn giữ trong giỏ hàng.';
    setUnpaidBanner(reason || defaultMsg);
    showGlobalToast({
      type: 'warning',
      title: locale === 'en' ? 'Payment Not Completed' : 'Chưa hoàn tất thanh toán',
      message:
        locale === 'en'
          ? 'No charge was made; your items remain in the cart.'
          : 'Giao dịch chưa được thanh toán và chưa trừ tiền.',
      durationMs: 4500,
    });
  };

  const handleResetPendingPayPalSession = () => {
    const activeId = captureMeta?.paypalOrderId;
    if (activeId) {
      void commerceApi.cancelPendingPayPalOrder(activeId);
    }
    setCaptureMeta((prev) => (prev ? { ...prev, paypalOrderId: undefined } : null));
    setPaymentPhase('idle');
    setShowExitConfirm(false);
    setPaypalResetSeq((s) => s + 1);
  };

  const handleCloseAll = () => {
    setStep('checkout');
    setCreatedOrder(null);
    setCreatedOrders([]);
    setCaptureMeta(null);
    setCouponCode('');
    setAppliedCouponCode('');
    setPreviewPricing(null);
    setPendingPriceConfirm(null);
    setCouponError(null);
    setCouponSuccess(null);
    setFormError(null);
    setUnpaidBanner(null);
    setShowExitConfirm(false);
    setPendingGoBackToCart(false);
    setPaymentPhase('idle');
    onClose();
  };

  const performUnpaidClose = (goBackToCart = false) => {
    const activeId = captureMeta?.paypalOrderId;
    if (activeId) {
      void commerceApi.cancelPendingPayPalOrder(activeId);
    }
    notifyUnpaidExitToast();
    handleCloseAll();
    if (goBackToCart && onBackToCart) onBackToCart();
  };

  const requestCloseCheckout = (goBackToCart = false) => {
    if (isBusy) return;
    if (step === 'success') {
      handleCloseAll();
      return;
    }
    if (paymentPhase === 'awaiting_payment' || captureMeta?.paypalOrderId) {
      setPendingGoBackToCart(goBackToCart);
      setShowExitConfirm(true);
      return;
    }
    performUnpaidClose(goBackToCart);
  };

  escapeCloseRef.current = () => {
    if (showExitConfirm) {
      setShowExitConfirm(false);
      return;
    }
    requestCloseCheckout(false);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
      {/* Backdrop */}
      <div
        className="fixed inset-0 bg-stone-950/75 backdrop-blur-xs transition-opacity animate-in fade-in"
        onClick={() => requestCloseCheckout(false)}
      />

      {/* Modal Card */}
      <div className="relative w-full max-w-2xl bg-white rounded-3xl shadow-2xl border-2 border-slate-300 overflow-hidden z-10 animate-in zoom-in-95 duration-200 flex flex-col max-h-[92vh] my-auto">
        
        {/* Top Header */}
        <div className="px-6 py-4 bg-gradient-to-r from-blue-700 via-indigo-700 to-slate-900 text-white flex items-center justify-between flex-shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-white/15 border border-white/20 flex items-center justify-center shadow-xs">
              <ShoppingBag size={20} className="text-white" />
            </div>
            <div>
              <h2 className="text-base font-black tracking-tight">
                {step === 'checkout' ? t('checkoutW1.modalTitleCheckout') : t('checkoutW1.modalTitleSuccess')}
              </h2>
              <p className="text-[11px] text-blue-100 font-medium">
                {step === 'checkout'
                  ? t('checkoutW1.modalSubCheckout')
                  : t('checkoutW1.orderCodeHeader', { id: createdOrder?.id || '' })}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => requestCloseCheckout(false)}
            disabled={isBusy}
            className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 disabled:opacity-40 text-white flex items-center justify-center transition-colors cursor-pointer"
          >
            <X size={18} />
          </button>
        </div>

        {/* Content Body */}
        <div className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-6">
          
          {/* STEP 1: CHECKOUT FORM */}
          {step === 'checkout' && (
            <div className="space-y-6">
              {shopGroupList.length > 1 && (
                <div className="p-3 rounded-xl bg-blue-50 border border-blue-200 text-blue-900 text-xs font-semibold">
                  {t('checkoutW1.multiShopSplitNotice', { count: shopGroupList.length })}
                </div>
              )}
              
              {/* 1. Tóm tắt sản phẩm trong đơn */}
              <div className="bg-slate-50 border-2 border-slate-200 rounded-2xl p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-black uppercase text-slate-800 tracking-wider">
                    {t('checkoutW1.orderSummary')} ({items.length})
                  </span>
                  <span className="text-[11px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-300 px-2.5 py-0.5 rounded-full flex items-center gap-1">
                    <Sparkles size={11} /> {t('checkoutW1.fitMatched')}
                  </span>
                </div>

                <div className="space-y-2.5 max-h-48 overflow-y-auto pr-1">
                  {items.map((item) => (
                    <div
                      key={item.id}
                      className="flex items-center justify-between gap-3 bg-white border border-slate-200 rounded-xl p-2.5"
                    >
                      <img
                        src={item.product.image_url}
                        alt={item.product.name}
                        className="w-12 h-14 object-cover rounded-lg border border-slate-100 flex-shrink-0"
                      />
                      <div className="flex-1 min-w-0">
                        <h4 className="text-xs font-bold text-slate-900 truncate">
                          {getLocalizedProductName(item.product, locale)}
                        </h4>
                        <div className="flex items-center gap-2 mt-0.5 text-[11px] text-slate-500">
                          <span className="font-semibold text-blue-700">{t('checkoutW1.sizePrefix')} {item.variant.size_label}</span>
                          <span>·</span>
                          <span>{t('checkoutW1.qtyPrefix')} {item.quantity}</span>
                          <span>·</span>
                          <span className="text-amber-800 font-medium">{item.product.brand_name}</span>
                        </div>
                      </div>
                      <span className="text-xs font-black text-slate-900 font-mono flex-shrink-0">
                        {((item.product.sale_price || item.product.price) * item.quantity).toLocaleString('vi-VN')} ₫
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              {/* 2. Thông tin người nhận hàng & Sổ địa chỉ (chuẩn TMĐT: Mặc định + Thay đổi / Giao nơi khác) */}
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div className="flex items-center gap-2 text-xs font-black uppercase text-slate-900 tracking-wider">
                    <MapPin size={15} className="text-blue-600" />
                    <span>{t('checkoutW1.deliveryInfo')}</span>
                  </div>

                  {userAddresses && userAddresses.length > 0 && (
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={isFormLocked}
                        onClick={() => {
                          setShowAddressPicker((v) => !v);
                          setIsCustomAddressMode(false);
                        }}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-bold text-blue-700 bg-blue-50 hover:bg-blue-100 border border-blue-200 transition-colors cursor-pointer disabled:opacity-50"
                      >
                        <BookOpen size={12} />
                        <span>{locale === 'en' ? 'Change' : 'Thay đổi'} ({userAddresses.length})</span>
                      </button>
                      <button
                        type="button"
                        disabled={isFormLocked}
                        onClick={() => {
                          setShowAddressPicker(false);
                          setIsCustomAddressMode((v) => {
                            const next = !v;
                            if (!next && defaultAddress) {
                              setFullName(defaultAddress.recipientName);
                              setPhone(defaultAddress.phone);
                              setCity(defaultAddress.city);
                              setAddress(defaultAddress.detailedAddress);
                              setSelectedAddressId(defaultAddress.id);
                              setSaveToAddressBook(false);
                            }
                            return next;
                          });
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-bold text-slate-700 bg-slate-100 hover:bg-slate-200 border border-slate-300 transition-colors cursor-pointer disabled:opacity-50"
                      >
                        <span>
                          {isCustomAddressMode
                            ? locale === 'en'
                              ? 'Use Saved Address'
                              : 'Dùng địa chỉ đã lưu'
                            : locale === 'en'
                            ? '+ New / Other Address'
                            : '+ Giao địa chỉ khác'}
                        </span>
                      </button>
                    </div>
                  )}
                </div>

                {/* Selected Saved Address Summary Card (when not in custom address mode) */}
                {userAddresses && userAddresses.length > 0 && !isCustomAddressMode && (
                  <div className="p-3.5 rounded-2xl bg-slate-50 border-2 border-blue-200/80 flex items-start justify-between gap-3">
                    <div className="space-y-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-xs font-black text-slate-900">{fullName}</span>
                        <span className="text-slate-300">|</span>
                        <span className="text-xs font-mono font-bold text-slate-700">{phone}</span>
                        {(selectedAddressId
                          ? userAddresses.find((a) => a.id === selectedAddressId)?.isDefault
                          : defaultAddress?.detailedAddress === address) && (
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-rose-100 text-rose-700 border border-rose-200">
                            {locale === 'en' ? 'Default' : 'Mặc định'}
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-slate-700 font-medium leading-snug">
                        {address}, {city}
                      </p>
                    </div>
                  </div>
                )}

                {/* Sổ địa chỉ Quick Selector Popup */}
                {showAddressPicker && userAddresses && userAddresses.length > 0 && (
                  <div className="p-3 bg-blue-50/60 rounded-xl border border-blue-200 space-y-2 animate-in fade-in duration-150">
                    <div className="flex items-center justify-between text-xs font-bold text-slate-800">
                      <span>{locale === 'en' ? 'Select from your saved addresses:' : 'Chọn nhanh địa chỉ nhận hàng từ Sổ địa chỉ:'}</span>
                      <button
                        type="button"
                        onClick={() => setShowAddressPicker(false)}
                        className="text-slate-400 hover:text-slate-600 cursor-pointer"
                      >
                        <X size={14} />
                      </button>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-52 overflow-y-auto">
                      {userAddresses.map((addr) => {
                        const isSelected =
                          selectedAddressId === addr.id ||
                          (address === addr.detailedAddress && phone === addr.phone);
                        return (
                          <div
                            key={addr.id}
                            onClick={() => {
                              setFullName(addr.recipientName);
                              setPhone(addr.phone);
                              setCity(addr.city);
                              setAddress(addr.detailedAddress);
                              setSelectedAddressId(addr.id);
                              setIsCustomAddressMode(false);
                              setSaveToAddressBook(false);
                              setShowAddressPicker(false);
                            }}
                            className={`p-2.5 rounded-lg border text-left cursor-pointer transition-all flex flex-col justify-between gap-1.5 ${
                              isSelected
                                ? 'bg-blue-100/80 border-blue-500 shadow-2xs ring-1 ring-blue-400'
                                : 'bg-white hover:bg-slate-50 border-slate-200'
                            }`}
                          >
                            <div>
                              <div className="flex items-center justify-between gap-1">
                                <span className="text-xs font-bold text-slate-900 truncate">{addr.recipientName}</span>
                                <div className="flex items-center gap-1 shrink-0">
                                  {addr.isDefault && (
                                    <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-rose-100 text-rose-700">
                                      {locale === 'en' ? 'Default' : 'Mặc định'}
                                    </span>
                                  )}
                                  <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 uppercase">
                                    {addr.label === 'home'
                                      ? (locale === 'en' ? 'Home' : 'Nhà riêng')
                                      : addr.label === 'office'
                                      ? (locale === 'en' ? 'Office' : 'Văn phòng')
                                      : (locale === 'en' ? 'Other' : 'Khác')}
                                  </span>
                                </div>
                              </div>
                              <div className="text-[11px] font-mono text-slate-600 mt-0.5">{addr.phone}</div>
                              <div className="text-[11px] text-slate-700 mt-0.5 line-clamp-1">{addr.detailedAddress}, {addr.city}</div>
                            </div>
                            {!addr.isDefault && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  void setDefaultAddress(addr.id);
                                }}
                                className="self-start text-[10px] font-bold text-blue-700 hover:underline cursor-pointer"
                              >
                                {locale === 'en' ? 'Set as default' : 'Đặt làm mặc định'}
                              </button>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {(isCustomAddressMode || !userAddresses || userAddresses.length === 0) && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1">
                      {t('checkoutW1.recipientName')} <span className="text-rose-500">*</span>
                    </label>
                    <input
                      type="text"
                      required
                      disabled={isFormLocked}
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      placeholder={t('checkoutW1.namePlaceholder')}
                      className="w-full text-xs px-3.5 py-2.5 rounded-xl border-2 border-slate-300 focus:border-blue-600 focus:ring-1 focus:ring-blue-600 outline-none font-medium bg-white disabled:bg-slate-100 disabled:text-slate-500"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1">
                      {t('checkoutW1.recipientPhone')} <span className="text-rose-500">*</span>
                    </label>
                    <input
                      type="tel"
                      required
                      disabled={isFormLocked}
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder={t('checkoutW1.phonePlaceholder')}
                      className="w-full text-xs px-3.5 py-2.5 rounded-xl border-2 border-slate-300 focus:border-blue-600 focus:ring-1 focus:ring-blue-600 outline-none font-medium bg-white font-mono disabled:bg-slate-100 disabled:text-slate-500"
                    />
                  </div>

                  <div className="sm:col-span-2">
                    <label className="block text-[11px] font-bold text-slate-700 mb-1">
                      {t('checkoutW1.city')} <span className="text-rose-500">*</span>
                    </label>
                    <input
                      type="text"
                      required
                      disabled={isFormLocked}
                      value={city}
                      onChange={(e) => setCity(e.target.value)}
                      placeholder={t('checkoutW1.cityPlaceholder')}
                      className="w-full text-xs px-3.5 py-2.5 rounded-xl border-2 border-slate-300 focus:border-blue-600 focus:ring-1 focus:ring-blue-600 outline-none font-medium bg-white disabled:bg-slate-100 disabled:text-slate-500"
                    />
                  </div>

                  <div className="sm:col-span-2">
                    <label className="block text-[11px] font-bold text-slate-700 mb-1">
                      {t('checkoutW1.detailedAddress')} <span className="text-rose-500">*</span>
                    </label>
                    <input
                      type="text"
                      required
                      disabled={isFormLocked}
                      value={address}
                      onChange={(e) => setAddress(e.target.value)}
                      placeholder={t('checkoutW1.addressPlaceholder')}
                      className="w-full text-xs px-3.5 py-2.5 rounded-xl border-2 border-slate-300 focus:border-blue-600 focus:ring-1 focus:ring-blue-600 outline-none font-medium bg-white disabled:bg-slate-100 disabled:text-slate-500"
                    />
                  </div>

                  {/* Lưu vào sổ địa chỉ + chọn mặc định */}
                  <div className="sm:col-span-2 space-y-1.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <label className="flex items-center gap-2 text-xs text-slate-700 font-medium cursor-pointer select-none">
                        <input
                          type="checkbox"
                          disabled={isFormLocked}
                          checked={saveToAddressBook}
                          onChange={(e) => setSaveToAddressBook(e.target.checked)}
                          className="w-4 h-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500 cursor-pointer"
                        />
                        <span>
                          {userAddresses.length === 0
                            ? locale === 'en'
                              ? 'Save as my default delivery address for future orders'
                              : 'Lưu làm địa chỉ nhận hàng mặc định cho các đơn sau'
                            : locale === 'en'
                            ? 'Save this new address to my Address Book (uncheck if sending once / gift)'
                            : 'Lưu địa chỉ mới này vào Sổ Địa Chỉ (bỏ tick nếu chỉ giao hộ / tặng 1 lần)'}
                        </span>
                      </label>
                      {saveToAddressBook && fullName.trim() && phone.trim() && city.trim() && address.trim() && (
                        <button
                          type="button"
                          disabled={isFormLocked || savingAddressNow}
                          onClick={() => void handleSaveAddressNow()}
                          className="px-2.5 py-1 rounded-lg bg-blue-50 hover:bg-blue-100 border border-blue-200 text-blue-700 text-[11px] font-bold cursor-pointer disabled:opacity-50 transition"
                        >
                          {savingAddressNow
                            ? locale === 'en'
                              ? 'Saving...'
                              : 'Đang lưu...'
                            : locale === 'en'
                            ? 'Save address now'
                            : 'Lưu địa chỉ ngay'}
                        </button>
                      )}
                    </div>
                    {saveToAddressBook && userAddresses.length > 0 && (
                      <label className="flex items-center gap-2 text-xs text-blue-800 font-semibold pl-6 cursor-pointer select-none">
                        <input
                          type="checkbox"
                          disabled={isFormLocked}
                          checked={makeNewAddressDefault}
                          onChange={(e) => setMakeNewAddressDefault(e.target.checked)}
                          className="w-3.5 h-3.5 rounded border-blue-300 text-blue-600 focus:ring-blue-500 cursor-pointer"
                        />
                        <span>{locale === 'en' ? 'Set as new default address' : 'Đặt địa chỉ này làm mặc định mới'}</span>
                      </label>
                    )}
                  </div>
                </div>
                )}

                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1">
                      {t('checkoutW1.note')}
                    </label>
                    <input
                      type="text"
                      disabled={isFormLocked}
                      value={note}
                      onChange={(e) => setNote(e.target.value)}
                      placeholder={t('checkoutW1.notePlaceholder')}
                      className="w-full text-xs px-3.5 py-2.5 rounded-xl border-2 border-slate-300 focus:border-blue-600 focus:ring-1 focus:ring-blue-600 outline-none font-medium bg-white disabled:bg-slate-100 disabled:text-slate-500"
                    />
                  </div>
              </div>

              {/* 3. Phương thức thanh toán (PayPal-Only Marketplace Escrow) */}
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs font-black uppercase text-slate-900 tracking-wider">
                    <CreditCard size={15} className="text-blue-600" />
                    <span>{t('checkoutW1.paymentMethod')}</span>
                  </div>
                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-blue-50 border border-blue-200 text-[10px] font-bold text-blue-800">
                    <Globe size={11} /> {paypalConfig?.mode === 'live' ? 'PayPal Live' : 'PayPal Sandbox'}
                  </span>
                </div>

                <div className="p-4 rounded-2xl border-2 border-blue-600 bg-gradient-to-br from-blue-50/80 via-white to-indigo-50/70 space-y-2.5 shadow-2xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="px-2.5 py-1 rounded-lg bg-[#003087] text-white font-black text-xs tracking-wide">
                        PayPal
                      </span>
                      <strong className="text-xs font-black text-slate-900">
                        {t('checkoutW1.paypalTitle')}
                      </strong>
                    </div>
                    {isPricingReady && previewPricing && (
                      <span className="font-mono text-xs font-black text-blue-800 bg-blue-100/80 px-2.5 py-1 rounded-lg whitespace-nowrap">
                        ≈ ${previewPricing.totalAmountUsd.toFixed(2)}&nbsp;USD
                      </span>
                    )}
                  </div>

                  <p className="text-[11px] text-slate-600 leading-relaxed">
                    {t('checkoutW1.paypalDescPrefix')}{' '}
                    <b className="font-mono text-slate-800 whitespace-nowrap">
                      1 USD = {(previewPricing?.exchangeRateVnd || paypalConfig?.vndRate || 25400).toLocaleString('vi-VN')}&nbsp;₫
                    </b>
                    {t('checkoutW1.paypalDescMid')}{' '}
                    <b>{t('checkoutW1.paypalEscrowHighlight', 'PayPal Escrow')}</b>{' '}
                    {t('checkoutW1.paypalDescSuffix')}
                  </p>

                  {paypalAccount && (
                    <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl bg-white border border-blue-200 text-[11px]">
                      <span className="font-bold text-slate-700">
                        {locale === 'en' ? 'Linked PayPal Wallet:' : 'Ví PayPal đã lưu:'}{' '}
                        <span className="font-mono text-[#003087]">{paypalAccount.paypalEmail}</span>
                      </span>
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200">
                        {locale === 'en' ? 'Saved' : 'Đã lưu'}
                      </span>
                    </div>
                  )}

                  <label className="flex items-center gap-2 text-[11px] text-slate-700 font-medium cursor-pointer select-none pt-0.5">
                    <input
                      type="checkbox"
                      disabled={isFormLocked}
                      checked={savePayPalAfterCheckout}
                      onChange={(e) => setSavePayPalAfterCheckout(e.target.checked)}
                      className="w-3.5 h-3.5 rounded border-slate-300 text-[#003087] focus:ring-blue-500 cursor-pointer"
                    />
                    <span>
                      {paypalAccount
                        ? locale === 'en'
                          ? 'Update my saved PayPal email if I pay with a different PayPal account'
                          : 'Cập nhật email PayPal đã lưu nếu đơn này thanh toán bằng tài khoản PayPal khác'
                        : locale === 'en'
                        ? 'Save my PayPal account email after payment for future orders & refunds'
                        : 'Lưu email ví PayPal sau khi thanh toán để dùng cho lần sau & nhận hoàn tiền'}
                    </span>
                  </label>
                </div>
              </div>

              {/* 4. Mã giảm giá */}
              <div className="p-4 rounded-2xl bg-slate-50 border-2 border-slate-200 space-y-2">
                <div className="flex items-center gap-1.5 text-xs font-bold text-slate-800">
                  <Tag size={14} className="text-indigo-600" />
                  <span>{t('checkoutW1.couponTitle')}</span>
                </div>

                <div className="flex gap-2">
                  <input
                    type="text"
                    disabled={isFormLocked}
                    value={couponCode}
                    onChange={(e) => setCouponCode(e.target.value)}
                    placeholder={t('checkoutW1.couponPlaceholder')}
                    className="flex-1 text-xs px-3.5 py-2 rounded-xl border-2 border-slate-300 outline-none uppercase font-mono font-bold bg-white disabled:bg-slate-100 disabled:text-slate-500"
                  />
                  <button
                    type="button"
                    disabled={isFormLocked}
                    onClick={handleApplyCoupon}
                    className="px-4 py-2 bg-slate-800 hover:bg-slate-900 disabled:opacity-50 text-white rounded-xl text-xs font-black transition-colors cursor-pointer"
                  >
                    {t('checkoutW1.couponApply')}
                  </button>
                  {Boolean(appliedCouponCode) && (
                    <button
                      type="button"
                      disabled={isFormLocked}
                      onClick={handleClearCoupon}
                      className="px-3 py-2 bg-white hover:bg-rose-50 disabled:opacity-50 text-rose-600 border-2 border-rose-200 rounded-xl text-xs font-bold transition-colors cursor-pointer"
                    >
                      {t('checkoutW1.couponRemove')}
                    </button>
                  )}
                </div>

                {availableVouchers.length > 0 && (
                  <div className="pt-1 flex flex-wrap gap-1.5">
                    {availableVouchers.map((v) => {
                      const isSelected = Boolean(appliedCouponCode) && appliedCouponCode.toUpperCase() === v.code.toUpperCase();
                      const discountTag =
                        v.discountType === 'percent'
                          ? `-${v.discountValue}%`
                          : `-${v.discountValue.toLocaleString('vi-VN')}₫`;
                      return (
                        <button
                          key={v.code}
                          type="button"
                          disabled={isFormLocked}
                          onClick={() => applyVoucherByCode(v.code)}
                          className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-bold border transition-colors cursor-pointer disabled:opacity-50 ${
                            isSelected
                              ? 'bg-emerald-50 text-emerald-700 border-emerald-400'
                              : 'bg-white hover:bg-indigo-50 text-slate-700 hover:text-indigo-700 border-slate-300 hover:border-indigo-300'
                          }`}
                        >
                          <span className="font-mono">{v.code}</span>
                          <span className="text-[10px] px-1.5 py-0.2 rounded bg-indigo-100 text-indigo-800 font-black">
                            {discountTag}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}

                {couponSuccess && (
                  <p className="text-[11px] font-bold text-emerald-700 mt-1">{couponSuccess}</p>
                )}
                {couponError && (
                  <p className="text-[11px] font-bold text-rose-600 mt-1">{couponError}</p>
                )}
              </div>

              {/* 5. Tổng kết chi phí & Nút Đặt hàng (100% từ API preview) */}
              {pendingPriceConfirm && (
                <div className="p-3.5 rounded-2xl bg-amber-50 border-2 border-amber-400 space-y-2 text-xs text-amber-950">
                  <div className="flex items-start gap-2 font-black">
                    <AlertTriangle size={16} className="text-amber-600 shrink-0 mt-0.5" />
                    <span>{t('checkoutW1.priceChangedTitle')}</span>
                  </div>
                  <p className="text-[11px] font-medium text-amber-900">
                    {t('checkoutW1.priceChangedDesc', {
                      total: pendingPriceConfirm.totalAmountVnd.toLocaleString('vi-VN'),
                      combo: pendingPriceConfirm.comboDiscountVnd.toLocaleString('vi-VN'),
                    })}
                  </p>
                  <button
                    type="button"
                    onClick={handleConfirmUpdatedPricing}
                    className="px-3.5 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-black text-xs cursor-pointer whitespace-nowrap"
                  >
                    {t('checkoutW1.confirmNewPriceBtn')}
                  </button>
                </div>
              )}

              <div className="p-4 rounded-2xl bg-slate-100 border-2 border-slate-300 space-y-2 text-xs">
                {previewLoading ? (
                  <p className="text-blue-700 font-semibold">{t('checkoutW1.pricingLoading')}</p>
                ) : previewError ? (
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-rose-700 font-semibold">{previewError}</span>
                    <button
                      type="button"
                      onClick={() => setPreviewReloadTick((n) => n + 1)}
                      className="px-2.5 py-1 rounded-lg bg-white border border-rose-300 text-rose-700 font-bold text-[11px] cursor-pointer whitespace-nowrap shrink-0"
                    >
                      {t('checkoutW1.pricingRetry')}
                    </button>
                  </div>
                ) : previewPricing ? (
                  <>
                    <div className="flex justify-between gap-2 text-slate-600 font-medium">
                      <span>{t('checkoutW1.subtotal')}</span>
                      <span className="font-mono whitespace-nowrap">
                        {previewPricing.subtotalVnd.toLocaleString('vi-VN')}&nbsp;₫
                      </span>
                    </div>
                    {previewPricing.comboDiscountVnd > 0 && (
                      <div className="flex justify-between gap-2 text-emerald-700 font-bold">
                        <span>{t('checkoutW1.comboDiscountLabel')}</span>
                        <span className="font-mono whitespace-nowrap">
                          -{previewPricing.comboDiscountVnd.toLocaleString('vi-VN')}&nbsp;₫
                        </span>
                      </div>
                    )}
                    {previewPricing.voucherDiscountVnd > 0 && (
                      <div className="flex justify-between gap-2 text-emerald-700 font-bold">
                        <span>{t('checkoutW1.discount')}</span>
                        <span className="font-mono whitespace-nowrap">
                          -{previewPricing.voucherDiscountVnd.toLocaleString('vi-VN')}&nbsp;₫
                        </span>
                      </div>
                    )}
                    <div className="flex justify-between gap-2 text-slate-600 font-medium">
                      <span>{t('checkoutW1.shipping')}</span>
                      <span className="font-bold text-emerald-700 whitespace-nowrap">
                        {previewPricing.shippingFeeVnd === 0
                          ? t('checkoutW1.freeShipping')
                          : `${previewPricing.shippingFeeVnd.toLocaleString('vi-VN')}\u00A0₫`}
                      </span>
                    </div>
                    <div className="pt-2 border-t-2 border-slate-300 flex justify-between items-center gap-2 text-sm font-black text-slate-900">
                      <span>{t('checkoutW1.total')}</span>
                      <span className="text-xl text-blue-700 font-mono font-black whitespace-nowrap">
                        {previewPricing.totalAmountVnd.toLocaleString('vi-VN')}&nbsp;₫
                      </span>
                    </div>
                  </>
                ) : null}
              </div>

              {unpaidBanner && (
                <div className="p-3.5 rounded-xl bg-amber-50 border-2 border-amber-300 text-xs font-bold text-amber-900 flex items-start gap-2.5 text-left">
                  <AlertTriangle size={16} className="text-amber-600 shrink-0 mt-0.5" />
                  <span>{unpaidBanner}</span>
                </div>
              )}

              {formError && (
                <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs font-bold text-rose-700 text-left">
                  {formError}
                </div>
              )}

              {/* Action Buttons & PayPal Smart Checkout */}
              <div className="space-y-3 pt-2">
                {!isAuthenticated ? (
                  <button
                    type="button"
                    onClick={openSignIn}
                    className="w-full py-3 px-5 rounded-xl bg-[#003087] hover:bg-[#002366] text-white font-black text-xs cursor-pointer"
                  >
                    {t('checkoutW1.signInToPayPayPal')}
                  </button>
                ) : !resolvedPayPalClientId ? (
                  <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 font-semibold">
                    {t('checkoutW1.missingPayPalClientId')}
                  </div>
                ) : (
                  <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200 space-y-2.5">
                    {isPricingReady && previewPricing && (
                      <div className="flex items-center justify-between gap-2 text-[11px] text-slate-600 font-semibold">
                        <span>{t('checkoutW1.convertedPayPalTotal')}</span>
                        <span className="font-mono font-black text-slate-900 whitespace-nowrap">
                          {previewPricing.totalAmountVnd.toLocaleString('vi-VN')}&nbsp;₫ ≈ ${previewPricing.totalAmountUsd.toFixed(2)}&nbsp;USD
                        </span>
                      </div>
                    )}

                    {paymentPhase === 'creating_order' && (
                      <div className="px-3 py-2 rounded-xl bg-blue-50 border border-blue-200 text-[11px] font-bold text-blue-800">
                        {locale === 'en' ? 'Creating PayPal payment session...' : 'Đang khởi tạo phiên thanh toán PayPal...'}
                      </div>
                    )}

                    {paymentPhase === 'awaiting_payment' && (
                      <div className="px-3 py-2 rounded-xl bg-indigo-50 border border-indigo-200 flex items-center justify-between gap-2 text-[11px] text-indigo-900">
                        <span className="font-semibold">
                          {locale === 'en'
                            ? 'PayPal session active — complete payment via PayPal or card below.'
                            : 'Phiên PayPal đang mở — vui lòng nhập thẻ hoặc xác nhận trên PayPal bên dưới.'}
                        </span>
                        <button
                          type="button"
                          onClick={handleResetPendingPayPalSession}
                          className="shrink-0 px-2.5 py-1 rounded-lg bg-white hover:bg-indigo-100 border border-indigo-300 text-indigo-800 font-bold cursor-pointer"
                        >
                          {locale === 'en' ? 'Edit Order' : 'Sửa đơn'}
                        </button>
                      </div>
                    )}

                    {paymentPhase === 'capturing' && (
                      <div className="px-3 py-2 rounded-xl bg-emerald-50 border border-emerald-200 text-[11px] font-bold text-emerald-800">
                        {locale === 'en' ? 'Confirming PayPal payment capture...' : 'Đang xác nhận thanh toán với PayPal...'}
                      </div>
                    )}

                    <PayPalSmartButton
                      clientId={resolvedPayPalClientId}
                      disabled={isBusy || items.length === 0 || !isPricingReady}
                      resetKey={paypalResetSeq}
                      onValidateBeforeCreate={validateCheckoutBeforePayPal}
                      onCreateServerOrder={handleCreatePayPalServerOrder}
                      onApproveServerCapture={handleApprovePayPalCapture}
                      onCancelOrError={handlePayPalCancelOrError}
                    />
                  </div>
                )}

                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => requestCloseCheckout(true)}
                  className="w-full py-2.5 px-4 rounded-xl border-2 border-slate-300 hover:bg-slate-100 disabled:opacity-50 text-slate-700 font-black text-xs transition-colors cursor-pointer"
                >
                  {t('checkoutW1.backToCart')}
                </button>
              </div>

              <div className="flex items-center justify-center gap-1.5 text-[11px] text-slate-500 font-medium">
                <ShieldCheck size={13} className="text-emerald-600" />
                <span>{t('checkoutW1.guarantee')}</span>
              </div>
            </div>
          )}

          {/* STEP 2: PAYPAL CAPTURED SUCCESSFULLY */}
          {step === 'success' && createdOrder && (
            <div className="space-y-6 text-center animate-in fade-in">
              <div className="w-16 h-16 rounded-3xl bg-emerald-100 text-emerald-600 flex items-center justify-center mx-auto shadow-sm border-2 border-emerald-300">
                <CheckCircle2 size={36} />
              </div>

              <div>
                <h3 className="text-xl font-black text-slate-900 tracking-tight">
                  {t('checkoutW1.paypalSuccessTitle')}
                </h3>
                <p className="text-xs text-slate-600 mt-1 max-w-md mx-auto">
                  {t('checkoutW1.paypalSuccessDesc')}
                </p>
              </div>

              {/* PayPal Receipt Details */}
              <div className="bg-gradient-to-br from-emerald-50/80 to-blue-50/80 border-2 border-emerald-200 rounded-2xl p-4 text-left space-y-2 text-xs">
                <div className="flex justify-between items-center pb-2 border-b border-emerald-200/70">
                  <span className="font-bold text-slate-700">PayPal Capture ID:</span>
                  <div className="flex items-center gap-1.5 font-mono font-black text-emerald-800">
                    <span>{captureMeta?.captureId || createdOrder.paypal_capture_id || 'CAPTURED'}</span>
                    {(captureMeta?.captureId || createdOrder.paypal_capture_id) && (
                      <button
                        type="button"
                        onClick={() =>
                          handleCopy(captureMeta?.captureId || createdOrder.paypal_capture_id || '', 'captureId')
                        }
                        className="p-1 rounded bg-white border border-emerald-200 text-slate-700 cursor-pointer"
                      >
                        {copiedField === 'captureId' ? <Check size={12} className="text-emerald-600" /> : <Copy size={12} />}
                      </button>
                    )}
                  </div>
                </div>
                <div className="flex justify-between text-slate-700">
                  <span>{t('checkoutW1.paidUsdLabel')}</span>
                  <span className="font-mono font-black text-blue-800">
                    ${(captureMeta?.totalUsd ?? createdOrders.reduce((s, o) => s + Number(o.paid_amount_usd || 0), 0)).toFixed(2)} USD
                  </span>
                </div>
                <div className="flex justify-between text-slate-700">
                  <span>{t('checkoutW1.convertedVndLabel')}</span>
                  <span className="font-mono font-black text-slate-900">
                    {createdOrders.reduce((s, o) => s + o.total_amount, 0).toLocaleString('vi-VN')} ₫
                  </span>
                </div>
                {captureMeta?.payerEmail && (
                  <div className="flex justify-between text-slate-600">
                    <span>{t('checkoutW1.payerEmailLabel')}</span>
                    <span className="font-mono font-semibold text-slate-900">{captureMeta.payerEmail}</span>
                  </div>
                )}
              </div>

              {/* Sub-orders breakdown (multi-shop support) */}
              <div className="bg-slate-50 border-2 border-slate-200 rounded-2xl p-4 text-left space-y-2.5 text-xs">
                <div className="font-black text-slate-800 uppercase text-[11px] tracking-wider">
                  {createdOrders.length > 1
                    ? t('checkoutW1.splitOrdersHeading', { count: createdOrders.length })
                    : t('checkoutW1.orderInfoHeading')}
                </div>
                {createdOrders.map((sub) => (
                  <div key={sub.id} className="p-2.5 rounded-xl bg-white border border-slate-200 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="font-mono font-black text-blue-700">{sub.id}</span>
                        <button
                          type="button"
                          onClick={() => handleCopy(sub.id, `order-${sub.id}`)}
                          className="p-0.5 rounded bg-slate-100 hover:bg-slate-200 text-slate-700 cursor-pointer"
                        >
                          {copiedField === `order-${sub.id}` ? <Check size={11} className="text-emerald-600" /> : <Copy size={11} />}
                        </button>
                      </div>
                      <p className="text-[11px] text-slate-600 truncate">
                        {t('checkoutW1.shopPrefix')} <b>{sub.store_name}</b> · {t('checkoutW1.estDeliveryPrefix')} {sub.estimated_delivery}
                      </p>
                    </div>
                    <div className="text-right shrink-0">
                      <div className="font-mono font-black text-slate-900">{sub.total_amount.toLocaleString('vi-VN')} ₫</div>
                      <span className="text-[10px] font-bold text-emerald-700 bg-emerald-50 px-1.5 py-0.5 rounded">
                        ✓ {t('checkoutW1.paidBadge')}
                      </span>
                    </div>
                  </div>
                ))}

                <div className="flex justify-between text-slate-600 pt-1 border-t border-slate-200">
                  <span>{t('checkoutW1.recipientLabel')}</span>
                  <span className="font-bold text-slate-900">{createdOrder.recipient.full_name} ({createdOrder.recipient.phone})</span>
                </div>
                <div className="flex justify-between text-slate-600">
                  <span>{t('checkoutW1.deliveryToLabel')}</span>
                  <span className="font-bold text-slate-900 text-right max-w-xs">{createdOrder.recipient.address}, {createdOrder.recipient.city}</span>
                </div>
              </div>

              {/* Action Buttons */}
              <div className="flex flex-col sm:flex-row gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    handleCloseAll();
                    if (onOpenMyOrders) onOpenMyOrders();
                  }}
                  className="flex-1 py-3 px-4 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-black text-xs shadow-sm flex items-center justify-center gap-1.5 transition-all cursor-pointer"
                >
                  <ShoppingBag size={15} />
                  <span>{t('checkoutW1.viewOrderHistory')}</span>
                </button>

                <button
                  type="button"
                  onClick={handleCloseAll}
                  className="flex-1 py-3 px-4 rounded-xl border-2 border-slate-300 hover:bg-slate-100 text-slate-800 font-black text-xs transition-colors cursor-pointer"
                >
                  <span>{t('checkoutW1.continueShopping')}</span>
                </button>
              </div>
            </div>
          )}

        </div>

        {/* Exit Confirmation Overlay when an unpaid PayPal session is active */}
        {showExitConfirm && (
          <div className="absolute inset-0 z-20 bg-slate-950/60 backdrop-blur-[2px] flex items-center justify-center p-4 animate-in fade-in">
            <div className="w-full max-w-md bg-white rounded-2xl border-2 border-amber-300 shadow-2xl p-5 space-y-4 text-left">
              <div className="flex items-start gap-3">
                <div className="w-10 h-10 rounded-xl bg-amber-100 text-amber-700 flex items-center justify-center shrink-0 border border-amber-200">
                  <AlertTriangle size={20} />
                </div>
                <div className="space-y-1">
                  <h3 className="text-sm font-black text-slate-900">
                    {locale === 'en' ? 'Payment Not Completed' : 'Bạn chưa hoàn tất thanh toán'}
                  </h3>
                  <p className="text-xs text-slate-600 leading-relaxed">
                    {locale === 'en'
                      ? 'You have an open PayPal / card payment session. If you exit now, the pending transaction will be cancelled (no money charged) and your items stay in the cart.'
                      : 'Bạn đang mở phiên thanh toán PayPal / Thẻ tín dụng. Nếu thoát ngay lúc này, phiên giao dịch hiện tại sẽ bị hủy (chưa trừ tiền), đơn hàng chưa được thanh toán và sản phẩm vẫn giữ trong giỏ hàng.'}
                  </p>
                </div>
              </div>

              <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={() => setShowExitConfirm(false)}
                  className="flex-1 py-2.5 px-4 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-black text-xs transition-colors cursor-pointer"
                >
                  {locale === 'en' ? 'Continue Payment' : 'Tiếp tục thanh toán'}
                </button>
                <button
                  type="button"
                  onClick={() => performUnpaidClose(pendingGoBackToCart)}
                  className="flex-1 py-2.5 px-4 rounded-xl bg-amber-50 hover:bg-amber-100 text-amber-900 border-2 border-amber-300 font-black text-xs transition-colors cursor-pointer"
                >
                  {locale === 'en' ? 'Exit & Cancel Session' : 'Thoát & Hủy phiên'}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
export default CheckoutModal;

