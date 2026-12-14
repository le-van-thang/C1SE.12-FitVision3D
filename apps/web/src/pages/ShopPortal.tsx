import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { Link } from 'react-router-dom';
import {
  Store,
  Package,
  ShoppingBag,
  Plus,
  RefreshCw,
  ArrowLeft,
  BadgeCheck,
  Eye,
  EyeOff,
  Trash2,
  Ruler,
  LogOut,
  TrendingUp,
  CheckCircle2,
  X,
  Video,
  MessageSquare,
  Send,
  Star,
  Upload,
  Save,
  Sparkles,
  Phone,
  MapPin,
  Palette,
  Wand2,
  KeyRound,
  Tag,
  Scissors,
  ShieldCheck,
  Clock,
  AlertTriangle,
  CreditCard,
  PauseCircle,
  ExternalLink,
  Wallet,
  Settings,
  Pencil,
  Link2,
  Check,
  Loader2,
} from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { useI18n } from '@/i18n';
import { AuthModal } from '@/components/auth/AuthModal';
import { GeminiAssistantWidget } from '@/components/ai/GeminiAssistantWidget';
import { OrderRefundBankModal } from '@/components/commerce/OrderRefundBankModal';
import { ShopVouchersTab } from '@/components/shop/ShopVouchersTab';
import { ShopSettingsTab } from '@/components/shop/ShopSettingsTab';
import { ShopProductEditModal } from '@/components/shop/ShopProductEditModal';
import { copyProductShareLink } from '@/utils/productShare';
import {
  addCustomColorWithoutToggle,
  compressImageToDataUrl,
  formatPrepTimeLabel,
  isValidProductVideoUrl,
  isValidShopImageUrl,
  parseStockDraft,
  sanitizeStockInput,
} from '@/components/shop/settings/shopSettingsHelpers';
import {
  commerceApi,
  type DbProduct,
  type DbShopProfile,
  type DbShopReview,
  type ShopReputationSummary,
  type ShopPayoutLedgerResponse,
} from '@/services/commerceApi';
import { adminApi } from '@/services/adminApi';
import type { Order } from '@/features/ecommerce/types';
import { showGlobalToast } from '@/components/common/GlobalToastHost';

const FASHION_COLOR_PALETTE: { name: string; hex: string }[] = [
  { name: 'Đen Tuyền', hex: '#14171C' },
  { name: 'Trắng Tinh', hex: '#FFFFFF' },
  { name: 'Trắng Kem', hex: '#F3F4F6' },
  { name: 'Be Sữa', hex: '#E6D5B8' },
  { name: 'Vàng Kem', hex: '#FDE68A' },
  { name: 'Vàng Mù Tạt', hex: '#D97706' },
  { name: 'Cam Đất', hex: '#EA580C' },
  { name: 'Đỏ Tươi', hex: '#DC2626' },
  { name: 'Đỏ Đô', hex: '#881337' },
  { name: 'Hồng Phấn', hex: '#F9A8D4' },
  { name: 'Hồng Sen', hex: '#DB2777' },
  { name: 'Tím Lavender', hex: '#A78BFA' },
  { name: 'Tím Than', hex: '#4C1D95' },
  { name: 'Xanh Navy', hex: '#1E3A8A' },
  { name: 'Xanh Dương', hex: '#2563EB' },
  { name: 'Xanh Da Trời', hex: '#60A5FA' },
  { name: 'Xanh Ngọc', hex: '#0D9488' },
  { name: 'Xanh Lá', hex: '#16A34A' },
  { name: 'Xanh Rêu', hex: '#3F6212' },
  { name: 'Xám Nhạt', hex: '#CBD5E1' },
  { name: 'Xám Khói', hex: '#64748B' },
  { name: 'Nâu Bò', hex: '#92400E' },
  { name: 'Nâu Cà Phê', hex: '#451A03' },
];

const ALL_GARMENT_SIZES: ('XS' | 'S' | 'M' | 'L' | 'XL' | 'XXL')[] = ['XS', 'S', 'M', 'L', 'XL', 'XXL'];

const DEFAULT_SAMPLE_IMG =
  'https://images.unsplash.com/photo-1602810318383-e386cc2a3ccf?auto=format&fit=crop&w=900&q=80';

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return [30, 41, 59];
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return [Number.isFinite(r) ? r : 30, Number.isFinite(g) ? g : 41, Number.isFinite(b) ? b : 59];
}

function detectNearestColorName(hex: string): string {
  const [r1, g1, b1] = hexToRgb(hex);
  let best = FASHION_COLOR_PALETTE[0].name;
  let bestDist = Infinity;
  for (const item of FASHION_COLOR_PALETTE) {
    const [r2, g2, b2] = hexToRgb(item.hex);
    const dist = (r1 - r2) ** 2 + (g1 - g2) ** 2 + (b1 - b2) ** 2;
    if (dist < bestDist) {
      bestDist = dist;
      best = item.name;
    }
  }
  return best;
}

async function analyzeImageVisualTone(src: string): Promise<{ dominantColor?: string; brightness: 'light' | 'medium' | 'dark' }> {
  if (!src) return { brightness: 'medium' };
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = 48;
        canvas.height = 48;
        const ctx = canvas.getContext('2d');
        if (!ctx) return resolve({ brightness: 'medium' });
        ctx.drawImage(img, 0, 0, 48, 48);
        const data = ctx.getImageData(12, 12, 24, 24).data;
        let rSum = 0;
        let gSum = 0;
        let bSum = 0;
        const pixels = data.length / 4;
        for (let i = 0; i < data.length; i += 4) {
          rSum += data[i];
          gSum += data[i + 1];
          bSum += data[i + 2];
        }
        const r = Math.round(rSum / pixels);
        const g = Math.round(gSum / pixels);
        const b = Math.round(bSum / pixels);
        const lum = 0.299 * r + 0.587 * g + 0.114 * b;
        const hex = `#${r.toString(16).padStart(2, '0')}${g.toString(16).padStart(2, '0')}${b.toString(16).padStart(2, '0')}`;
        resolve({
          dominantColor: detectNearestColorName(hex),
          brightness: lum > 175 ? 'light' : lum < 85 ? 'dark' : 'medium',
        });
      } catch {
        resolve({ brightness: 'medium' });
      }
    };
    img.onerror = () => resolve({ brightness: 'medium' });
    img.src = src;
  });
}

type ShopTab = 'OVERVIEW' | 'PRODUCTS' | 'ORDERS' | 'PAYOUTS' | 'VOUCHERS' | 'SIZE_CHART' | 'SETTINGS';

type GarmentCategoryKey = 'shirt' | 'polo' | 'pants' | 'dress';

type SizeCode = 'XS' | 'S' | 'M' | 'L' | 'XL' | 'XXL';

const CANONICAL_SIZE_ORDER: SizeCode[] = ['XS', 'S', 'M', 'L', 'XL', 'XXL'];

interface SizeSpecRow {
  size: SizeCode;
  chest_min: number;
  chest_max: number;
  shoulder: number;
  waist_min: number;
  waist_max: number;
  hip_max: number;
  length: number;
}

const DEFAULT_SIZE_SPECS: Record<GarmentCategoryKey, SizeSpecRow[]> = {
  shirt: [
    { size: 'XS', chest_min: 80, chest_max: 85, shoulder: 40, waist_min: 66, waist_max: 71, hip_max: 89, length: 68 },
    { size: 'S', chest_min: 86, chest_max: 91, shoulder: 42, waist_min: 72, waist_max: 77, hip_max: 94, length: 70 },
    { size: 'M', chest_min: 92, chest_max: 97, shoulder: 44, waist_min: 78, waist_max: 83, hip_max: 99, length: 72 },
    { size: 'L', chest_min: 98, chest_max: 103, shoulder: 46, waist_min: 84, waist_max: 89, hip_max: 104, length: 74 },
    { size: 'XL', chest_min: 104, chest_max: 110, shoulder: 48, waist_min: 90, waist_max: 96, hip_max: 110, length: 76 },
    { size: 'XXL', chest_min: 111, chest_max: 118, shoulder: 50, waist_min: 97, waist_max: 104, hip_max: 116, length: 78 },
  ],
  polo: [
    { size: 'XS', chest_min: 82, chest_max: 87, shoulder: 40, waist_min: 67, waist_max: 72, hip_max: 89, length: 66 },
    { size: 'S', chest_min: 88, chest_max: 93, shoulder: 42, waist_min: 73, waist_max: 78, hip_max: 94, length: 68 },
    { size: 'M', chest_min: 94, chest_max: 99, shoulder: 44, waist_min: 79, waist_max: 84, hip_max: 99, length: 70 },
    { size: 'L', chest_min: 100, chest_max: 105, shoulder: 46, waist_min: 85, waist_max: 90, hip_max: 104, length: 72 },
    { size: 'XL', chest_min: 106, chest_max: 112, shoulder: 48, waist_min: 91, waist_max: 97, hip_max: 110, length: 74 },
    { size: 'XXL', chest_min: 113, chest_max: 120, shoulder: 50, waist_min: 98, waist_max: 105, hip_max: 116, length: 76 },
  ],
  pants: [
    { size: 'XS', chest_min: 0, chest_max: 0, shoulder: 0, waist_min: 65, waist_max: 69, hip_max: 88, length: 95 },
    { size: 'S', chest_min: 0, chest_max: 0, shoulder: 0, waist_min: 70, waist_max: 74, hip_max: 92, length: 97 },
    { size: 'M', chest_min: 0, chest_max: 0, shoulder: 0, waist_min: 75, waist_max: 79, hip_max: 97, length: 99 },
    { size: 'L', chest_min: 0, chest_max: 0, shoulder: 0, waist_min: 80, waist_max: 85, hip_max: 102, length: 101 },
    { size: 'XL', chest_min: 0, chest_max: 0, shoulder: 0, waist_min: 86, waist_max: 92, hip_max: 108, length: 103 },
    { size: 'XXL', chest_min: 0, chest_max: 0, shoulder: 0, waist_min: 93, waist_max: 100, hip_max: 114, length: 105 },
  ],
  dress: [
    { size: 'XS', chest_min: 76, chest_max: 79, shoulder: 35, waist_min: 58, waist_max: 61, hip_max: 86, length: 92 },
    { size: 'S', chest_min: 80, chest_max: 84, shoulder: 36, waist_min: 62, waist_max: 66, hip_max: 90, length: 94 },
    { size: 'M', chest_min: 85, chest_max: 89, shoulder: 37, waist_min: 67, waist_max: 71, hip_max: 95, length: 96 },
    { size: 'L', chest_min: 90, chest_max: 95, shoulder: 38, waist_min: 72, waist_max: 77, hip_max: 100, length: 98 },
    { size: 'XL', chest_min: 96, chest_max: 102, shoulder: 40, waist_min: 78, waist_max: 84, hip_max: 106, length: 100 },
    { size: 'XXL', chest_min: 103, chest_max: 110, shoulder: 42, waist_min: 85, waist_max: 92, hip_max: 112, length: 102 },
  ],
};

function mergeWithDefaultSizeSpecs(
  raw: Partial<Record<GarmentCategoryKey, SizeSpecRow[]>> | null | undefined
): Record<GarmentCategoryKey, SizeSpecRow[]> {
  const result = {} as Record<GarmentCategoryKey, SizeSpecRow[]>;
  (['shirt', 'polo', 'pants', 'dress'] as GarmentCategoryKey[]).forEach((cat) => {
    const incoming = Array.isArray(raw?.[cat]) ? raw![cat]! : [];
    const bySize = new Map<string, SizeSpecRow>();
    for (const row of incoming) {
      if (row?.size) bySize.set(String(row.size).toUpperCase(), row);
    }
    result[cat] = CANONICAL_SIZE_ORDER.map((sz) => {
      const def = DEFAULT_SIZE_SPECS[cat].find((d) => d.size === sz)!;
      const existing = bySize.get(sz);
      return existing ? { ...def, ...existing, size: sz } : { ...def };
    });
  });
  return result;
}

const SIZE_SPECS_STORAGE_KEY = 'fitvision_shop_size_specs_v1';
const MAX_IMAGE_BYTES = 2 * 1024 * 1024; // 2MB
const MAX_VIDEO_BYTES = 12 * 1024 * 1024; // 12MB

const formatCurrency = (val: number) =>
  new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' }).format(val);

export const ShopPortal: React.FC = () => {
  const { currentUser, isAuthenticated, userRole, authProvider, isAuthModalOpen, openSignIn, openOnboarding, signOut } = useAuth();
  const { locale, setLocale, t } = useI18n();
  const [activeTab, setActiveTab] = useState<ShopTab>('OVERVIEW');
  const [shop, setShop] = useState<DbShopProfile | null>(null);
  const [reputation, setReputation] = useState<ShopReputationSummary | null>(null);
  const effectiveProductQuota = reputation?.productQuota ?? (shop?.is_mall ? 200 : 50);
  const [payoutData, setPayoutData] = useState<ShopPayoutLedgerResponse | null>(null);
  const [products, setProducts] = useState<DbProduct[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [refundBankOrderId, setRefundBankOrderId] = useState<string | null>(null);
  const [reviews, setReviews] = useState<DbShopReview[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [showAddForm, setShowAddForm] = useState(false);
  const [editingProduct, setEditingProduct] = useState<DbProduct | null>(null);
  const [copiedProductId, setCopiedProductId] = useState<string | null>(null);
  const [dashboardAuthProvider, setDashboardAuthProvider] = useState<'google' | 'password' | null>(null);

  // Bank account & PayPal payout email state
  const [bankAccount, setBankAccount] = useState<{
    id: string;
    bank_code: string;
    bank_name: string;
    account_number: string;
    account_holder_name: string;
    name_match_score: number;
    verification_status: string;
  } | null>(null);
  const [profileName, setProfileName] = useState('');
  const [profilePhone, setProfilePhone] = useState('');
  const [profileAddress, setProfileAddress] = useState('');
  const [profilePaypalEmail, setProfilePaypalEmail] = useState('');
  const [paypalCurrentPassword, setPaypalCurrentPassword] = useState('');
  const [paypalOtpCode, setPaypalOtpCode] = useState('');
  const [isSendingPaypalOtp, setIsSendingPaypalOtp] = useState(false);
  const [paypalOtpHint, setPaypalOtpHint] = useState<string | null>(null);
  const [isSavingPaypalEmail, setIsSavingPaypalEmail] = useState(false);
  const [isVerifyingPaypalWallet, setIsVerifyingPaypalWallet] = useState(false);
  const [paypalWalletCheck, setPaypalWalletCheck] = useState<{
    email: string;
    mode: 'sandbox' | 'live';
    severity: 'ok' | 'warning' | 'error';
    reasonVi: string;
    reasonEn: string;
  } | null>(null);
  const isGoogleShopOwner = (dashboardAuthProvider ?? authProvider) === 'google';

  // Resubmission state when shop status is PENDING or REJECTED
  const [isResubmittingProfile, setIsResubmittingProfile] = useState(false);

  // Product creation form + Multi-Color & Size Variants + Anti-Spam guard
  const [newName, setNewName] = useState('');
  const [newCategory, setNewCategory] = useState<'shirt' | 'polo' | 'pants' | 'chinos' | 'dress' | 'blazer'>('shirt');
  const [newGender, setNewGender] = useState<'male' | 'female' | 'unisex'>('male');
  const [newPrice, setNewPrice] = useState('');
  const [newSalePrice, setNewSalePrice] = useState('');
  const [discountMode, setDiscountMode] = useState<'discount_amount' | 'final_price'>('discount_amount');
  const [newFabric, setNewFabric] = useState('100% Cotton Cao Cấp');
  const [newStretch, setNewStretch] = useState('Co giãn nhẹ (2-3%)');
  const [primaryProductImage, setPrimaryProductImage] = useState(DEFAULT_SAMPLE_IMG);
  const [colorVariants, setColorVariants] = useState<{ colorName: string; colorHex: string; imageUrl: string }[]>([
    { colorName: 'Trắng Kem', colorHex: '#F3F4F6', imageUrl: '' },
  ]);
  const [showCustomColorForm, setShowCustomColorForm] = useState(false);
  const [customColorHex, setCustomColorHex] = useState('#1E3A8A');
  const [customColorName, setCustomColorName] = useState('Xanh Navy');
  const [selectedSizes, setSelectedSizes] = useState<('XS' | 'S' | 'M' | 'L' | 'XL' | 'XXL')[]>(['S', 'M', 'L', 'XL']);
  const [sizeStockMap, setSizeStockMap] = useState<Record<string, string>>({
    XS: '10',
    S: '20',
    M: '30',
    L: '30',
    XL: '20',
    XXL: '10',
  });
  const [newVideoUrl, setNewVideoUrl] = useState('');
  const [newVideoFileName, setNewVideoFileName] = useState('');
  const [newDescription, setNewDescription] = useState('');
  const [isCreating, setIsCreating] = useState(false);
  const [isGeneratingDesc, setIsGeneratingDesc] = useState(false);
  const [authNeedsRelogin, setAuthNeedsRelogin] = useState(false);
  const [recentSubmitTimestamps, setRecentSubmitTimestamps] = useState<number[]>([]);
  const [fieldErrors, setFieldErrors] = useState<{
    name?: string;
    price?: string;
    salePrice?: string;
  }>({});
  const nameInputRef = useRef<HTMLInputElement>(null);
  const priceInputRef = useRef<HTMLInputElement>(null);
  const salePriceInputRef = useRef<HTMLInputElement>(null);

  // Order & Review interactions
  const [replyingReviewId, setReplyingReviewId] = useState<number | null>(null);
  const [mallBusinessName, setMallBusinessName] = useState('');
  const [mallTaxCode, setMallTaxCode] = useState('');
  const [mallLicenseUrl, setMallLicenseUrl] = useState('');
  const [mallCommitmentAccepted, setMallCommitmentAccepted] = useState(false);
  const [isSubmittingMall, setIsSubmittingMall] = useState(false);
  const [showMallForm, setShowMallForm] = useState(false);
  const [replyDraft, setReplyDraft] = useState('');
  const [isSendingReply, setIsSendingReply] = useState(false);

  // Embedded 3D Size Spec Matrix state (Light Atelier Theme inside /shop)
  const [selectedSizeCategory, setSelectedSizeCategory] = useState<GarmentCategoryKey>('shirt');
  const [sizeSpecs, setSizeSpecs] = useState<Record<GarmentCategoryKey, SizeSpecRow[]>>(() => {
    try {
      const saved = localStorage.getItem(SIZE_SPECS_STORAGE_KEY);
      if (saved) return mergeWithDefaultSizeSpecs(JSON.parse(saved));
    } catch {
      // Fallback to defaults
    }
    return DEFAULT_SIZE_SPECS;
  });

  const loadShopData = useCallback(async () => {
    if (!isAuthenticated || (userRole !== 'store' && userRole !== 'admin')) {
      setIsLoading(false);
      return;
    }
    setIsLoading(true);
    const res = await commerceApi.getShopDashboard();
    const isApprovedShop = res.success && res.data?.shop?.status === 'APPROVED';
    const payoutRes = isApprovedShop ? await commerceApi.getShopPayouts() : null;
    if (res.success && res.data) {
      setAuthNeedsRelogin(false);
      setShop(res.data.shop);
      if (res.data.authProvider === 'google' || res.data.authProvider === 'password') {
        setDashboardAuthProvider(res.data.authProvider);
      }
      setBankAccount(res.data.bankAccount || null);
      setReputation(res.data.reputation || null);
      setProducts(res.data.products || []);
      setOrders(res.data.orders || []);
      setReviews(res.data.reviews || []);
      if (res.data.shop) {
        const s = res.data.shop;
        setProfileName(s.shop_name || '');
        setProfilePhone(s.phone_number || '');
        setProfileAddress(s.shop_address || '');
        setProfilePaypalEmail(s.paypal_payout_email || '');
        if (s.size_specs && typeof s.size_specs === 'object') {
          setSizeSpecs(mergeWithDefaultSizeSpecs(s.size_specs as Partial<Record<GarmentCategoryKey, SizeSpecRow[]>>));
        }
      }
    } else if (res.error?.code === 'AUTH_UNAUTHORIZED') {
      setAuthNeedsRelogin(true);
    }
    if (payoutRes?.success && payoutRes.data) {
      setPayoutData(payoutRes.data);
      if (payoutRes.data.shop?.paypalPayoutEmail) {
        setProfilePaypalEmail(payoutRes.data.shop.paypalPayoutEmail);
      }
    }
    setIsLoading(false);
  }, [isAuthenticated, userRole]);

  useEffect(() => {
    void loadShopData();
  }, [loadShopData]);

  useEffect(() => {
    if (!isAuthModalOpen && authNeedsRelogin) {
      void loadShopData();
    }
  }, [isAuthModalOpen, authNeedsRelogin, loadShopData]);

  useEffect(() => {
    if (activeTab === 'PAYOUTS' && isAuthenticated && (userRole === 'store' || userRole === 'admin') && shop?.status === 'APPROVED') {
      void commerceApi.getShopPayouts().then((r) => {
        if (r.success && r.data) setPayoutData(r.data);
      });
    }
  }, [activeTab, isAuthenticated, userRole, shop?.status]);

  const isCountableOrder = useCallback((o: Order) => {
    if (o.status === 'cancelled') return false;
    if (
      o.payment_status === 'refunded' ||
      o.payment_status === 'refund_pending' ||
      String(o.return_status || '').toUpperCase() === 'REFUNDED'
    ) {
      return false;
    }
    return o.payment_status === 'paid' || o.status === 'completed';
  }, []);

  const payoutNetByOrderId = useMemo(() => {
    const map = new Map<string, number>();
    const ledgerOrders = payoutData?.orderLedgers || [];
    for (const lo of ledgerOrders) {
      if (lo?.orderId && Number(lo.netPayoutVnd) > 0) {
        map.set(lo.orderId, Math.round(Number(lo.netPayoutVnd)));
      }
    }
    return map;
  }, [payoutData?.orderLedgers]);

  const resolveOrderNetVnd = useCallback(
    (o: Order) => {
      const fromLedger = payoutNetByOrderId.get(o.id);
      if (fromLedger !== undefined) return fromLedger;
      const gross = Math.max(0, Number(o.total_amount || 0));
      return Math.round(gross * 0.95);
    },
    [payoutNetByOrderId]
  );

  const isCompletedRevenueOrder = useCallback(
    (o: Order) => isCountableOrder(o) && o.status === 'completed',
    [isCountableOrder]
  );

  const recognizedNetRevenue = useMemo(
    () => orders.filter(isCompletedRevenueOrder).reduce((s, o) => s + resolveOrderNetVnd(o), 0),
    [orders, isCompletedRevenueOrder, resolveOrderNetVnd]
  );

  const escrowPendingStats = useMemo(() => {
    let ordersCount = 0;
    let grossVnd = 0;
    let estimatedNetVnd = 0;
    for (const o of orders) {
      if (!isCountableOrder(o) || o.status === 'completed') continue;
      ordersCount += 1;
      grossVnd += Math.max(0, Number(o.total_amount || 0));
      estimatedNetVnd += resolveOrderNetVnd(o);
    }
    return { ordersCount, grossVnd, estimatedNetVnd };
  }, [orders, isCountableOrder, resolveOrderNetVnd]);

  // MVP client-side 6-month rollup of RECOGNIZED NET REVENUE (completed non-refunded orders only);
  // Pending/shipping paid orders are tracked separately under escrowPendingStats.
  const monthlyRevenueStats = useMemo(() => {
    const toVn = (input: Date | string) => {
      const d = input instanceof Date ? input : new Date(input);
      if (Number.isNaN(d.getTime())) return null;
      const vn = new Date(d.getTime() + 7 * 3_600_000);
      const year = vn.getUTCFullYear();
      const month = vn.getUTCMonth() + 1;
      const day = vn.getUTCDate();
      return {
        year,
        month,
        dateKey: `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`,
        monthKey: `${year}-${String(month).padStart(2, '0')}`,
      };
    };

    const nowVn = toVn(new Date()) ?? { year: 2026, month: 12, dateKey: '2026-12-01', monthKey: '2026-12' };
    const buckets: Array<{
      monthKey: string;
      shortLabel: string;
      fullLabelVi: string;
      fullLabelEn: string;
      netVnd: number;
      grossVnd: number;
      ordersCount: number;
      isCurrent: boolean;
    }> = [];
    const bucketByKey = new Map<string, (typeof buckets)[number]>();

    for (let offset = 5; offset >= 0; offset -= 1) {
      const ref = new Date(Date.UTC(nowVn.year, nowVn.month - 1 - offset, 1));
      const y = ref.getUTCFullYear();
      const m = ref.getUTCMonth() + 1;
      const key = `${y}-${String(m).padStart(2, '0')}`;
      const item = {
        monthKey: key,
        shortLabel: `T${m}`,
        fullLabelVi: `Tháng ${m}/${y}`,
        fullLabelEn: `${String(m).padStart(2, '0')}/${y}`,
        netVnd: 0,
        grossVnd: 0,
        ordersCount: 0,
        isCurrent: offset === 0,
      };
      buckets.push(item);
      bucketByKey.set(key, item);
    }

    let todayNetVnd = 0;
    let todayOrders = 0;

    for (const o of orders) {
      if (!isCompletedRevenueOrder(o)) continue;
      const grossAmt = Math.max(0, Number(o.total_amount || 0));
      const netAmt = resolveOrderNetVnd(o);
      const parts = o.created_at ? toVn(o.created_at) : null;
      if (!parts) continue;

      if (parts.dateKey === nowVn.dateKey) {
        todayNetVnd += netAmt;
        todayOrders += 1;
      }
      const target = bucketByKey.get(parts.monthKey);
      if (target) {
        target.netVnd += netAmt;
        target.grossVnd += grossAmt;
        target.ordersCount += 1;
      }
    }

    const currentMonth = buckets[buckets.length - 1];
    const previousMonth = buckets[buckets.length - 2];
    const momChangePct =
      previousMonth && previousMonth.netVnd > 0
        ? Number((((currentMonth.netVnd - previousMonth.netVnd) / previousMonth.netVnd) * 100).toFixed(1))
        : null;
    const maxNetVnd = Math.max(...buckets.map((b) => b.netVnd), 1);

    return {
      buckets,
      currentMonth,
      previousMonth,
      momChangePct,
      todayNetVnd,
      todayOrders,
      maxNetVnd,
    };
  }, [orders, isCompletedRevenueOrder, resolveOrderNetVnd]);

  const inventoryHealth = useMemo(() => {
    let totalUnits = 0;
    let outOfStockCount = 0;
    let lowStockCount = 0;
    const alertItems: Array<{
      key: string;
      productName: string;
      size: string;
      color: string;
      stock: number;
    }> = [];

    for (const p of products) {
      const variants = Array.isArray(p.variants) ? p.variants : [];
      for (const v of variants) {
        const stock = Math.max(0, Number(v.stock ?? 0));
        totalUnits += stock;
        if (stock === 0) {
          outOfStockCount += 1;
          alertItems.push({
            key: `${p.id}-${v.id || v.sku || v.size_label}-${v.color_name || ''}`,
            productName: p.name,
            size: v.size_label || 'STD',
            color: v.color_name || '',
            stock: 0,
          });
        } else if (stock <= 3) {
          lowStockCount += 1;
          alertItems.push({
            key: `${p.id}-${v.id || v.sku || v.size_label}-${v.color_name || ''}`,
            productName: p.name,
            size: v.size_label || 'STD',
            color: v.color_name || '',
            stock,
          });
        }
      }
    }

    alertItems.sort((a, b) => a.stock - b.stock);
    return {
      totalUnits,
      outOfStockCount,
      lowStockCount,
      topAlerts: alertItems.slice(0, 5),
    };
  }, [products]);

  const pendingReviewsCount = useMemo(
    () => reviews.filter((r) => !r.shop_reply).length,
    [reviews]
  );

  const handleUpdateOrderStatus = async (orderId: string, nextStatus: Order['status']) => {
    let proof: { shippingCarrier?: string; trackingCode?: string } | undefined;
    if (nextStatus === 'shipping') {
      const carrierInput = window.prompt(
        locale === 'en'
          ? 'Enter shipping carrier (e.g., GHN, GHTK, Viettel Post):'
          : 'Nhập đơn vị vận chuyển (VD: GHN, GHTK, Viettel Post):',
        'GHN'
      );
      if (carrierInput === null) return;
      const trackingInput = window.prompt(
        locale === 'en'
          ? 'Enter tracking code (required proof of shipment, >= 3 chars):'
          : 'Nhập Mã vận đơn (bắt buộc làm minh chứng gửi hàng, >= 3 ký tự):'
      );
      if (!trackingInput || trackingInput.trim().length < 3) {
        showGlobalToast({
          type: 'error',
          title: locale === 'en' ? 'Tracking code required' : 'Thiếu mã vận đơn',
          message:
            locale === 'en'
              ? 'Please enter a valid tracking code (>= 3 chars) to mark the order as shipped.'
              : 'Vui lòng nhập mã vận đơn hợp lệ (>= 3 ký tự) làm minh chứng đã gửi hàng.',
        });
        return;
      }
      proof = {
        shippingCarrier: carrierInput.trim() || 'GHN',
        trackingCode: trackingInput.trim(),
      };
    }

    const res = await commerceApi.updateOrderStatus(orderId, nextStatus, proof);
    if (res.success && res.data) {
      setOrders((prev) => prev.map((o) => (o.id === orderId ? res.data! : o)));
      void commerceApi.getShopPayouts().then((r) => {
        if (r.success && r.data) setPayoutData(r.data);
      });
      showGlobalToast({
        type: 'success',
        title: t('shopPortalW2.orderUpdatedTitle', { id: orderId }),
        message: t('shopPortalW2.orderUpdatedMsg', { status: nextStatus.toUpperCase() }),
      });
    } else {
      showGlobalToast({
        type: 'error',
        title: t('shopPortalW2.orderUpdateFailedTitle'),
        message: res.error?.message || t('shopPortalW2.tryAgain'),
      });
    }
  };

  const handleReviewOrderReturn = async (orderId: string, decision: 'APPROVE' | 'REJECT') => {
    const res = await commerceApi.reviewOrderReturn(orderId, decision);
    if (res.success && res.data) {
      setOrders((prev) => prev.map((o) => (o.id === orderId ? res.data! : o)));
      showGlobalToast({
        type: 'success',
        title: decision === 'APPROVE' ? `Đã đồng ý hoàn hàng #${orderId}` : `Đã từ chối hoàn hàng #${orderId}`,
        message:
          decision === 'APPROVE'
            ? 'Sàn (Admin) sẽ dựa vào STK hoàn tiền của Khách để hoàn tiền ký quỹ.'
            : 'Đã gửi phản hồi từ chối yêu cầu hoàn hàng.',
      });
    } else {
      showGlobalToast({
        type: 'error',
        title: 'Không thể xử lý yêu cầu hoàn hàng',
        message: res.error?.message || t('shopPortalW2.tryAgain'),
      });
    }
  };

  const handleRequestPayPalOtp = async () => {
    setIsSendingPaypalOtp(true);
    const res = await commerceApi.requestShopBankOtp();
    setIsSendingPaypalOtp(false);
    if (res.success && res.data) {
      setPaypalOtpHint(
        res.data.devOtp
          ? t('shopPayPalW2.otpSentDev', { email: res.data.maskedEmail, otp: res.data.devOtp })
          : t('shopPayPalW2.otpSentProd', { email: res.data.maskedEmail })
      );
      showGlobalToast({
        type: 'success',
        title: t('shopPayPalW2.otpSentTitle'),
        message: t('shopPayPalW2.otpSentMsg', { email: res.data.maskedEmail }),
      });
    } else {
      showGlobalToast({
        type: 'error',
        title: t('shopPayPalW2.otpFailedTitle'),
        message: res.error?.message || t('shopPayPalW2.tryAgainLater'),
      });
    }
  };

  const handleVerifyShopPayPalWallet = async () => {
    setIsVerifyingPaypalWallet(true);
    try {
      const res = await commerceApi.verifyShopPayPalWallet(profilePaypalEmail.trim());
      if (!res.success || !res.data) {
        showGlobalToast({
          type: 'error',
          title: 'Kiểm tra ví PayPal',
          message: res.error?.message || 'Không thể kiểm tra tài khoản ví PayPal lúc này.',
        });
        return;
      }
      setPaypalWalletCheck({
        email: res.data.email,
        mode: res.data.mode,
        severity: res.data.check.severity,
        reasonVi: res.data.check.reasonVi,
        reasonEn: res.data.check.reasonEn,
      });
      showGlobalToast({
        type: res.data.check.severity === 'ok' ? 'success' : res.data.check.severity === 'warning' ? 'warning' : 'error',
        title: res.data.check.severity === 'ok' ? 'Ví PayPal hợp lệ' : 'Cảnh báo ví PayPal',
        message: locale === 'en' ? res.data.check.reasonEn : res.data.check.reasonVi,
      });
    } finally {
      setIsVerifyingPaypalWallet(false);
    }
  };

  const handleSavePayPalEmail = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const cleaned = profilePaypalEmail.trim().toLowerCase();
    if (!cleaned || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleaned)) {
      showGlobalToast({
        type: 'warning',
        title: t('shopPayPalW2.invalidEmailTitle'),
        message: t('shopPayPalW2.invalidEmailMsg'),
      });
      return;
    }
    if (isGoogleShopOwner) {
      if (!/^\d{6}$/.test(paypalOtpCode.trim())) {
        showGlobalToast({
          type: 'warning',
          title: t('shopPayPalW2.otpRequiredTitle'),
          message: t('shopPayPalW2.otpRequiredMsg'),
        });
        return;
      }
    } else if (!paypalCurrentPassword) {
      showGlobalToast({
        type: 'warning',
        title: t('shopPayPalW2.passwordRequiredTitle'),
        message: t('shopPayPalW2.passwordRequiredMsg'),
      });
      return;
    }
    setIsSavingPaypalEmail(true);
    const res = await commerceApi.updateShopPayPalAccount(
      cleaned,
      isGoogleShopOwner ? undefined : paypalCurrentPassword,
      isGoogleShopOwner ? paypalOtpCode.trim() : undefined
    );
    setIsSavingPaypalEmail(false);
    if (res.success && res.data) {
      setPaypalCurrentPassword('');
      setPaypalOtpCode('');
      setPaypalOtpHint(null);
      setProfilePaypalEmail(res.data.paypal_payout_email);
      setShop((prev) => (prev ? { ...prev, paypal_payout_email: res.data!.paypal_payout_email } : prev));
      showGlobalToast({
        type: 'success',
        title: t('shopPayPalW2.saveSuccessTitle'),
        message: t('shopPayPalW2.saveSuccessMsg', { email: res.data.paypal_payout_email }),
      });
      void loadShopData();
    } else {
      showGlobalToast({
        type: 'error',
        title: t('shopPayPalW2.saveFailedTitle'),
        message: res.error?.message || t('shopPayPalW2.tryAgain'),
      });
    }
  };

  const handleResubmitShopApplication = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanedEmail = profilePaypalEmail.trim().toLowerCase();
    if (cleanedEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanedEmail)) {
      showGlobalToast({
        type: 'error',
        title: t('shopPayPalW2.invalidEmailTitle'),
        message: t('shopPayPalW2.checkEmailMsg'),
      });
      return;
    }
    setIsResubmittingProfile(true);
    const res = await adminApi.applyStore({
      shopName: profileName.trim() || shop?.shop_name || 'Gian hàng FitVision',
      phoneNumber: profilePhone.trim() || shop?.phone_number || '0901234567',
      shopAddress: profileAddress.trim() || shop?.shop_address || 'Việt Nam',
      tagline: shop?.tagline?.trim() || undefined,
      paypalPayoutEmail: cleanedEmail || undefined,
    });
    setIsResubmittingProfile(false);
    if (res.success) {
      showGlobalToast({
        type: 'success',
        title: t('shopPortalW2.resubmitSuccessTitle'),
        message: t('shopPortalW2.resubmitSuccessMsg'),
      });
      void loadShopData();
    } else {
      showGlobalToast({
        type: 'error',
        title: t('shopPortalW2.resubmitFailedTitle'),
        message: res.error?.message || t('shopPortalW2.resubmitFailedMsg'),
      });
    }
  };

  const handleVariantImageUpload = (idx: number, e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      showGlobalToast({
        type: 'error',
        title: t('shopPortalW2.invalidImgFormatTitle'),
        message: t('shopPortalW2.invalidImgFormatMsg'),
      });
      return;
    }
    if (file.size > MAX_IMAGE_BYTES) {
      showGlobalToast({
        type: 'warning',
        title: t('shopPortalW2.imgTooLargeTitle'),
        message: t('shopPortalW2.imgTooLargeMsg'),
      });
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        const resultDataUrl = reader.result;
        setColorVariants((prev) =>
          prev.map((item, i) => (i === idx ? { ...item, imageUrl: resultDataUrl } : item))
        );
        showGlobalToast({
          type: 'success',
          title: t('shopPortalW2.variantImgUploadedTitle'),
          message: t('shopPortalW2.variantImgUploadedMsg', {
            name: file.name,
            kb: (file.size / 1024).toFixed(0),
          }),
        });
      }
    };
    reader.readAsDataURL(file);
  };

  const handleToggleSizeOption = (sz: 'XS' | 'S' | 'M' | 'L' | 'XL' | 'XXL') => {
    setSelectedSizes((prev) => {
      if (prev.includes(sz)) {
        if (prev.length === 1) {
          showGlobalToast({
            type: 'warning',
            title: t('shopPortalW2.minOneSizeTitle'),
            message: t('shopPortalW2.minOneSizeMsg'),
          });
          return prev;
        }
        return prev.filter((s) => s !== sz);
      }
      return [...prev, sz].sort((a, b) => ALL_GARMENT_SIZES.indexOf(a) - ALL_GARMENT_SIZES.indexOf(b));
    });
  };

  const handleToggleQuickColor = (preset: { name: string; hex: string }) => {
    setColorVariants((prev) => {
      const existsIdx = prev.findIndex(
        (c) => c.colorHex.toLowerCase() === preset.hex.toLowerCase() || c.colorName.toLowerCase() === preset.name.toLowerCase()
      );
      if (existsIdx >= 0) {
        if (prev.length === 1) return prev; // Keep at least 1 color
        return prev.filter((_, i) => i !== existsIdx);
      }
      if (prev.length >= 6) {
        showGlobalToast({
          type: 'warning',
          title: t('shopPortal.maxColorsToast'),
          message: '',
        });
        return prev;
      }
      return [...prev, { colorName: preset.name, colorHex: preset.hex, imageUrl: '' }];
    });
  };

  const handlePrimaryImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!/^image\/(jpeg|jpg|png|webp)$/i.test(file.type)) {
      showGlobalToast({ type: 'error', title: t('shopPortal.invalidImageTitle'), message: 'JPG / PNG / WebP' });
      e.target.value = '';
      return;
    }
    if (file.size > MAX_IMAGE_BYTES * 2.5) {
      showGlobalToast({ type: 'warning', title: t('shopPortal.invalidImageTitle'), message: t('shopPortal.invalidImageUrlMsg') });
      e.target.value = '';
      return;
    }
    try {
      const compressed = await compressImageToDataUrl(file, 960, 960, 0.8);
      if (!isValidShopImageUrl(compressed)) {
        showGlobalToast({ type: 'warning', title: t('shopPortal.invalidImageTitle'), message: t('shopPortal.invalidImageUrlMsg') });
      } else {
        setPrimaryProductImage(compressed);
      }
    } catch {
      showGlobalToast({ type: 'error', title: t('shopPortal.invalidImageTitle'), message: t('shopPortal.imageCompressError') });
    }
    e.target.value = '';
  };

  const handleSuggestDescription = async () => {
    setIsGeneratingDesc(true);
    const primaryImg = primaryProductImage || colorVariants[0]?.imageUrl || DEFAULT_SAMPLE_IMG;
    const tone = await analyzeImageVisualTone(primaryImg);

    const res = await commerceApi.suggestShopProductDescription({
      name: newName.trim() || 'Sản phẩm thời trang thiết kế',
      category: newCategory,
      genderTarget: newGender,
      fabricMaterial: newFabric,
      stretchType: newStretch,
      colors: colorVariants.map((c) => c.colorName.trim()).filter(Boolean),
      sizes: selectedSizes,
      hasVideo: Boolean(newVideoUrl.trim()),
      visualTone: tone,
    });
    setIsGeneratingDesc(false);

    if (res.success && res.data?.description) {
      setNewDescription(res.data.description);
      showGlobalToast({
        type: 'success',
        title: t('shopPortalW2.aiDescSuccessTitle'),
        message: tone.dominantColor
          ? t('shopPortalW2.aiDescSuccessToneMsg', {
              color: tone.dominantColor,
              count: colorVariants.length,
            })
          : t('shopPortalW2.aiDescSuccessDefaultMsg'),
      });
    } else {
      // Offline graceful fallback
      const colorsStr = colorVariants.map((c) => c.colorName).join(', ');
      setNewDescription(
        `${newName.trim() || 'Mẫu trang phục cao cấp'} — chất liệu ${newFabric}, ${newStretch.toLowerCase()}, đứng phom sang trọng.\n• Phiên bản màu sắc: ${colorsStr}.\n• Kích cỡ sẵn có: ${selectedSizes.join(' / ')} — Hỗ trợ Quét AI 3D FitVision chỉ với 1 bức ảnh để gợi ý size chuẩn vóc dáng.`
      );
      showGlobalToast({
        type: 'info',
        title: t('shopPortalW2.aiDescFallbackTitle'),
        message: t('shopPortalW2.aiDescFallbackMsg'),
      });
    }
  };

  const handleVideoFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('video/')) {
      showGlobalToast({
        type: 'error',
        title: t('shopPortalW2.invalidVideoFormatTitle'),
        message: t('shopPortalW2.invalidVideoFormatMsg'),
      });
      return;
    }
    if (file.size > MAX_VIDEO_BYTES) {
      showGlobalToast({
        type: 'warning',
        title: t('shopPortalW2.videoTooLargeTitle'),
        message: t('shopPortalW2.videoTooLargeMsg', { mb: (file.size / 1024 / 1024).toFixed(1) }),
      });
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setNewVideoUrl(reader.result);
        setNewVideoFileName(file.name);
        showGlobalToast({
          type: 'success',
          title: t('shopPortalW2.videoAttachedTitle'),
          message: `${file.name} (${(file.size / 1024 / 1024).toFixed(1)} MB)`,
        });
      }
    };
    reader.readAsDataURL(file);
  };

  const focusAndScrollField = (ref: React.RefObject<HTMLInputElement | null>) => {
    const el = ref.current;
    if (!el) return;
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    setTimeout(() => {
      el.focus();
    }, 220);
  };

  const handleCreateProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isCreating) return;

    const nextErrors: { name?: string; price?: string; salePrice?: string } = {};
    const trimmedName = newName.trim();
    const numericPrice = Number(newPrice);
    const rawPromo = newSalePrice.trim() ? Number(newSalePrice) : null;
    const resolvedSalePrice =
      rawPromo === null
        ? null
        : discountMode === 'discount_amount'
          ? numericPrice - rawPromo
          : rawPromo;

    if (trimmedName.length < 3) {
      nextErrors.name = t('shopPortalW2.errNameMin');
    }
    if (!newPrice.trim() || !Number.isFinite(numericPrice) || numericPrice < 1000) {
      nextErrors.price = t('shopPortalW2.errPriceMin');
    }
    if (rawPromo !== null) {
      if (!Number.isFinite(rawPromo) || rawPromo <= 0) {
        nextErrors.salePrice = t('shopPortalW2.errPromoPositive');
      } else if (
        resolvedSalePrice === null ||
        resolvedSalePrice < 1000 ||
        (Number.isFinite(numericPrice) && resolvedSalePrice >= numericPrice)
      ) {
        nextErrors.salePrice =
          discountMode === 'discount_amount'
            ? t('shopPortalW2.errDiscountRange')
            : t('shopPortalW2.errFinalPriceRange');
      }
    }

    if (Object.keys(nextErrors).length > 0) {
      setFieldErrors(nextErrors);
      if (nextErrors.name) {
        focusAndScrollField(nameInputRef);
        showGlobalToast({ type: 'warning', title: t('shopPortalW2.toastMissingInfo'), message: nextErrors.name });
      } else if (nextErrors.price) {
        focusAndScrollField(priceInputRef);
        showGlobalToast({ type: 'warning', title: t('shopPortalW2.toastInvalidBasePrice'), message: nextErrors.price });
      } else if (nextErrors.salePrice) {
        focusAndScrollField(salePriceInputRef);
        showGlobalToast({ type: 'warning', title: t('shopPortalW2.toastInvalidPromo'), message: nextErrors.salePrice });
      }
      return;
    }
    setFieldErrors({});

    // True Bot / Auto-Click Burst Protection only (ignores normal human speed)
    const now = Date.now();
    const recentMinute = recentSubmitTimestamps.filter((ts) => now - ts < 60_000);
    const recentBurst = recentMinute.filter((ts) => now - ts < 3_000);
    if (recentBurst.length >= 4 || recentMinute.length >= 30) {
      showGlobalToast({
        type: 'warning',
        title: t('shopPortalW2.rateLimitTitle'),
        message: t('shopPortalW2.rateLimitMsg'),
      });
      return;
    }

    if (products.length >= effectiveProductQuota) {
      showGlobalToast({
        type: 'warning',
        title: t('shopPortalW2.maxProductsTitle').replace('{quota}', String(effectiveProductQuota)),
        message: t('shopPortalW2.maxProductsMsg'),
      });
      return;
    }

    const resolvedPrimaryImg = primaryProductImage.trim() || DEFAULT_SAMPLE_IMG;
    if (!isValidShopImageUrl(resolvedPrimaryImg)) {
      showGlobalToast({ type: 'error', title: t('shopPortal.invalidImageTitle'), message: t('shopPortal.invalidImageUrlMsg') });
      return;
    }
    const cleanVideo = newVideoUrl.trim();
    if (cleanVideo && !isValidProductVideoUrl(cleanVideo)) {
      showGlobalToast({ type: 'error', title: t('shopPortal.invalidImageTitle'), message: t('shopPortal.invalidVideoUrlMsg') });
      return;
    }
    const cleanColors = colorVariants.map((c) => ({
      colorName: c.colorName.trim() || detectNearestColorName(c.colorHex),
      colorHex: c.colorHex,
      imageUrl: c.imageUrl.trim() || resolvedPrimaryImg,
    }));
    for (const c of cleanColors) {
      if (!isValidShopImageUrl(c.imageUrl)) {
        showGlobalToast({ type: 'error', title: t('shopPortal.invalidImageTitle'), message: t('shopPortal.invalidImageUrlMsg') });
        return;
      }
    }

    const numericStockMap: Record<string, number> = {};
    for (const sz of selectedSizes) {
      numericStockMap[sz] = parseStockDraft(sizeStockMap[sz], 0);
    }

    setIsCreating(true);
    const res = await commerceApi.createShopProduct({
      name: trimmedName,
      category: newCategory,
      genderTarget: newGender,
      price: numericPrice,
      salePrice: resolvedSalePrice,
      fabricMaterial: newFabric.trim() || 'Cotton Cao Cấp',
      stretchType: newStretch,
      imageUrl: resolvedPrimaryImg,
      videoUrl: cleanVideo || undefined,
      description:
        newDescription.trim() ||
        `Thiết kế độc quyền từ ${shop?.shop_name || 'Shop'} — Đủ màu (${cleanColors.map((c) => c.colorName).join(', ')}), hỗ trợ chọn size AI 3D FitVision.`,
      colorName: cleanColors[0].colorName,
      colorHex: cleanColors[0].colorHex,
      colorVariants: cleanColors,
      sizes: selectedSizes,
      stockMap: numericStockMap,
    });
    setIsCreating(false);

    if (res.success && res.data) {
      setRecentSubmitTimestamps([...recentMinute, Date.now()]);
      setShowAddForm(false);
      setNewName('');
      setNewPrice('');
      setNewSalePrice('');
      setNewDescription('');
      setNewVideoUrl('');
      setNewVideoFileName('');
      setPrimaryProductImage(DEFAULT_SAMPLE_IMG);
      setColorVariants([{ colorName: 'Trắng Kem', colorHex: '#F3F4F6', imageUrl: '' }]);
      setSelectedSizes(['S', 'M', 'L', 'XL']);
      showGlobalToast({
        type: 'success',
        title: t('shopPortalW2.productCreatedTitle'),
        message: t('shopPortalW2.productCreatedMsg', {
          name: res.data.name,
          colors: cleanColors.length,
          sizes: selectedSizes.length,
        }),
      });
      void loadShopData();
    } else {
      if (res.error?.code === 'AUTH_UNAUTHORIZED') {
        setAuthNeedsRelogin(true);
      }
      showGlobalToast({
        type: 'error',
        title: t('shopPortalW2.productCreateFailedTitle'),
        message: res.error?.message || t('shopPortalW2.productCreateFailedMsg'),
      });
    }
  };

  const handleToggleHide = async (p: DbProduct) => {
    const res = await commerceApi.updateShopProduct(p.id, { isHidden: !p.is_hidden });
    if (res.success) {
      showGlobalToast({
        type: 'info',
        title: p.is_hidden ? t('shopPortalW2.productShownTitle') : t('shopPortalW2.productHiddenTitle'),
        message: p.name,
      });
      void loadShopData();
    }
  };

  const handleDeleteProduct = async (p: DbProduct) => {
    const res = await commerceApi.deleteShopProduct(p.id);
    if (res.success) {
      showGlobalToast({ type: 'warning', title: t('shopPortalW2.productDeletedTitle'), message: p.name });
      void loadShopData();
    }
  };

  const handleSendReply = async (reviewId: number) => {
    if (!replyDraft.trim()) return;
    setIsSendingReply(true);
    const res = await commerceApi.replyProductReview(reviewId, replyDraft.trim());
    setIsSendingReply(false);
    if (res.success) {
      setReplyingReviewId(null);
      setReplyDraft('');
      showGlobalToast({
        type: 'success',
        title: t('shopPortalW2.replySuccessTitle'),
        message: t('shopPortalW2.replySuccessMsg'),
      });
      void loadShopData();
    } else {
      showGlobalToast({
        type: 'error',
        title: t('shopPortalW2.replyFailedTitle'),
        message: res.error?.message || t('shopPortalW2.tryAgain'),
      });
    }
  };

  const handleSizeCellChange = (
    size: SizeSpecRow['size'],
    field: keyof Omit<SizeSpecRow, 'size'>,
    val: number
  ) => {
    setSizeSpecs((prev) => ({
      ...prev,
      [selectedSizeCategory]: prev[selectedSizeCategory].map((row) =>
        row.size === size ? { ...row, [field]: Number.isFinite(val) ? val : 0 } : row
      ),
    }));
  };

  const handleSaveSizeSpecs = async () => {
    try {
      localStorage.setItem(SIZE_SPECS_STORAGE_KEY, JSON.stringify(sizeSpecs));
    } catch {
      // ignore localStorage quota error
    }
    const res = await commerceApi.updateShopProfile({ sizeSpecs });
    if (res.success && res.data) {
      setShop(res.data);
      showGlobalToast({
        type: 'success',
        title: t('shopPortalW2.sizeChartSavedTitle'),
        message: t('shopPortalW2.sizeChartSavedMsg'),
      });
      void loadShopData();
    } else {
      showGlobalToast({
        type: 'error',
        title: t('shopPortalW2.sizeChartSaveFailedTitle'),
        message: res.error?.message || t('shopPortalW2.tryAgain'),
      });
    }
  };

  const handleSubmitMallApplication = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSubmittingMall(true);
    const res = await commerceApi.submitShopMallApplication({
      businessName: mallBusinessName.trim(),
      taxCode: mallTaxCode.trim().toUpperCase(),
      licenseUrl: mallLicenseUrl.trim(),
      commitmentAccepted: mallCommitmentAccepted,
    });
    setIsSubmittingMall(false);
    if (res.success && res.data) {
      setShop((prev) => (prev ? { ...prev, ...res.data } : res.data!));
      setShowMallForm(false);
      showGlobalToast({
        type: 'success',
        title: locale === 'en' ? 'Mall application submitted' : 'Đã nộp hồ sơ FitVision Mall',
        message:
          locale === 'en'
            ? 'Your legal documents have been sent to FitVision 3D administrators for verification.'
            : 'Hồ sơ pháp lý của gian hàng đã được gửi tới hệ thống FitVision 3D để thẩm định.',
      });
      void loadShopData();
    } else {
      showGlobalToast({
        type: 'error',
        title: locale === 'en' ? 'Could not submit Mall application' : 'Không thể nộp hồ sơ Mall',
        message: res.error?.message || t('shopPortalW2.tryAgain'),
      });
    }
  };

  if (!isAuthenticated || (userRole !== 'store' && userRole !== 'admin')) {
    return (
      <div className="min-h-screen bg-[#F7F7F5] text-slate-900 flex items-center justify-center p-6 font-sans">
        <div className="max-w-md w-full bg-white rounded-3xl border border-slate-200 shadow-sm p-8 text-center space-y-5">
          <div className="w-16 h-16 rounded-2xl bg-amber-50 border border-amber-200 text-amber-600 flex items-center justify-center mx-auto">
            <Store size={30} />
          </div>
          <div>
            <h1 className="text-xl font-black text-slate-950">{t('shopPortalW2.gateTitle')}</h1>
            <p className="text-xs text-slate-500 mt-1.5 leading-relaxed">
              {t('shopPortalW2.gateDesc')}
            </p>
          </div>
          <div className="flex flex-col gap-2.5">
            {!isAuthenticated && (
              <>
                <button
                  type="button"
                  onClick={openSignIn}
                  className="w-full py-3 rounded-xl bg-[#14171C] hover:bg-blue-600 text-white text-xs font-bold cursor-pointer transition-colors"
                >
                  {t('shopPortalW2.gateSignInBtn')}
                </button>
                <button
                  type="button"
                  onClick={openOnboarding}
                  className="w-full py-2.5 rounded-xl bg-amber-50 hover:bg-amber-100 border border-amber-300 text-amber-900 text-xs font-bold cursor-pointer transition-colors"
                >
                  {t('shopPortalW2.gateRegisterBtn')}
                </button>
              </>
            )}
            <a
              href="/"
              className="w-full py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-bold flex items-center justify-center gap-1.5"
            >
              <ArrowLeft size={14} /> {t('shopPortalW2.gateBackHomeBtn')}
            </a>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#F7F7F5] text-slate-900 flex font-sans">
      {/* Left Fixed Seller Sidebar - Unified Atelier Light Palette */}
      <aside className="w-[260px] bg-white border-r border-slate-200/80 flex flex-col justify-between sticky top-0 h-screen flex-shrink-0">
        <div>
          <div className="p-5 border-b border-slate-100 flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-[#14171C] text-white flex items-center justify-center font-black shadow-xs">
              <Store size={18} />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <h2 className="text-xs font-black text-slate-950 truncate">
                  {shop?.shop_name || t('shopPortal.brandFallback')}
                </h2>
                {shop?.is_mall && (
                  <span className="px-1.5 py-0.5 rounded bg-rose-600 text-white text-[9px] font-black uppercase tracking-wider">
                    MALL
                  </span>
                )}
              </div>
              <p className="text-[10px] font-bold tracking-widest uppercase text-slate-400">
                {t('shopPortal.sellerCenter')}
              </p>
            </div>
          </div>

          <nav className="p-3 space-y-1">
            <button
              type="button"
              onClick={() => setActiveTab('OVERVIEW')}
              className={`w-full flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                activeTab === 'OVERVIEW'
                  ? 'bg-[#14171C] text-white shadow-xs'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-slate-950'
              }`}
            >
              <TrendingUp size={15} /> {t('shopPortal.navOverview')}
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('PRODUCTS')}
              className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                activeTab === 'PRODUCTS'
                  ? 'bg-[#14171C] text-white shadow-xs'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-slate-950'
              }`}
            >
              <span className="flex items-center gap-2.5">
                <Package size={15} /> {t('shopPortal.navProducts')}
              </span>
              <span className="text-[10px] font-mono opacity-80">{products.length}/{effectiveProductQuota}</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('ORDERS')}
              className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                activeTab === 'ORDERS'
                  ? 'bg-[#14171C] text-white shadow-xs'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-slate-950'
              }`}
            >
              <span className="flex items-center gap-2.5">
                <ShoppingBag size={15} /> {t('shopPortal.navOrders')}
              </span>
              <span className="text-[10px] font-mono opacity-80">
                {orders.length}
                {pendingReviewsCount > 0 ? ` • ${pendingReviewsCount}💬` : ''}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('PAYOUTS')}
              className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                activeTab === 'PAYOUTS'
                  ? 'bg-[#14171C] text-white shadow-xs'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-slate-950'
              }`}
            >
              <span className="flex items-center gap-2.5">
                <Wallet size={15} /> {t('shopPayPalW2.navLabel')}
              </span>
              <span className="text-[10px] font-mono opacity-80">
                {payoutData?.summary?.readyVnd
                  ? `${Math.round(payoutData.summary.readyVnd / 1000)}k`
                  : 'PayPal'}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('VOUCHERS')}
              className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                activeTab === 'VOUCHERS'
                  ? 'bg-[#14171C] text-white shadow-xs'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-slate-950'
              }`}
            >
              <span className="flex items-center gap-2.5">
                <Tag size={15} /> {locale === 'en' ? 'Shop Vouchers' : 'Voucher Gian Hàng'}
              </span>
              <span className="text-[10px] font-mono opacity-80">Promo</span>
            </button>

            <div className="pt-3 mt-3 border-t border-slate-100 space-y-1">
              <p className="px-3 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                {t('shopPortal.navAiSection')}
              </p>
              <button
                type="button"
                onClick={() => setActiveTab('SIZE_CHART')}
                className={`w-full flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                  activeTab === 'SIZE_CHART'
                    ? 'bg-[#14171C] text-white shadow-xs'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-950'
                }`}
              >
                <Ruler size={15} /> {t('shopPortal.navSizeChart')}
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('SETTINGS')}
                className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                  activeTab === 'SETTINGS'
                    ? 'bg-[#14171C] text-white shadow-xs'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-950'
                }`}
              >
                <span className="flex items-center gap-2.5">
                  <Settings size={15} /> {t('shopPortal.navSettings')}
                </span>
                {shop?.operational_mode === 'VACATION' && (
                  <span className="px-1.5 py-0.5 rounded bg-amber-400 text-slate-950 text-[9px] font-black">
                    {t('shopPortal.badgeVacationShort')}
                  </span>
                )}
              </button>
              {shop && shop.status === 'APPROVED' && (shop.brand_slug || shop.shop_name) && (
                <Link
                  to={`/stores/${encodeURIComponent(shop.brand_slug || shop.shop_name)}`}
                  className="w-full flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl text-xs font-bold text-blue-700 bg-blue-50/70 hover:bg-blue-100 transition-colors"
                >
                  <ExternalLink size={15} /> {t('shopPortal.viewStorefront')}
                </Link>
              )}
            </div>
          </nav>
        </div>

        <div className="p-4 border-t border-slate-100 space-y-2">
          <div className="px-2 py-1.5">
            <p className="text-xs font-bold text-slate-900 truncate">{currentUser?.full_name}</p>
            <p className="text-[10px] text-slate-400 truncate">{currentUser?.email}</p>
          </div>
          <button
            type="button"
            onClick={() => void signOut()}
            className="w-full py-2 rounded-xl border border-rose-200 bg-white hover:bg-rose-50 text-rose-600 text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <LogOut size={13} /> {t('shopPortal.signOut')}
          </button>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="h-14 bg-white/95 backdrop-blur-sm border-b border-slate-200 px-6 flex items-center justify-between sticky top-0 z-20">
          <div className="flex items-center gap-3">
            <span className="text-xs font-bold text-slate-950">
              {shop?.shop_name ? shop.shop_name : t('shopPortal.brandFallback')}
            </span>
            {authNeedsRelogin ? (
              <span className="px-2.5 py-0.5 rounded-full bg-rose-50 text-rose-700 border border-rose-200 text-[10px] font-bold">
                {t('shopPortal.reloginTitle')}
              </span>
            ) : shop?.is_mall ? (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-rose-50 text-rose-700 border border-rose-200 text-[10px] font-extrabold">
                <BadgeCheck size={12} /> {t('shopStorefront.tierMall')}
              </span>
            ) : shop ? (
              <span className="px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 text-[10px] font-bold">
                {t('shopPortal.statusActive')}
              </span>
            ) : null}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void loadShopData()}
              className="px-3 py-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
            >
              <RefreshCw size={13} className={isLoading ? 'animate-spin' : ''} /> {t('shopPortal.refresh')}
            </button>
            <div className="flex items-center bg-slate-100 rounded-full p-0.5 text-[11px] font-bold">
              <button
                type="button"
                onClick={() => setLocale('vi')}
                className={`px-2 py-0.5 rounded-full cursor-pointer ${
                  locale === 'vi' ? 'bg-white shadow-2xs text-slate-950' : 'text-slate-500'
                }`}
              >
                VI
              </button>
              <button
                type="button"
                onClick={() => setLocale('en')}
                className={`px-2 py-0.5 rounded-full cursor-pointer ${
                  locale === 'en' ? 'bg-white shadow-2xs text-slate-950' : 'text-slate-500'
                }`}
              >
                EN
              </button>
            </div>
          </div>
        </header>

        <main className="p-6 pb-24 space-y-6 max-w-6xl w-full mx-auto">
          {authNeedsRelogin && (
            <div className="bg-rose-50 border border-rose-200 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-start gap-3">
                <KeyRound size={18} className="text-rose-600 flex-shrink-0 mt-0.5" />
                <div>
                  <p className="text-xs font-black text-rose-950">
                    {t('shopPortalW2.reloginBannerTitle')}
                  </p>
                  <p className="text-[11px] text-rose-800 mt-0.5">
                    {t('shopPortalW2.reloginBannerDesc', { email: currentUser?.email || '' })}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={openSignIn}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold cursor-pointer flex-shrink-0"
              >
                {t('shopPortalW2.reloginBannerBtn')}
              </button>
            </div>
          )}

          {isLoading ? (
            <div className="bg-white rounded-3xl border border-slate-200 p-12 text-center text-sm text-slate-500">
              {t('shopPortalW2.loadingData')}
            </div>
          ) : shop && shop.status !== 'APPROVED' ? (
            <div className="space-y-6">
              <div
                className={`rounded-3xl border-2 p-6 space-y-4 ${
                  shop.status === 'REJECTED' || shop.status === 'SUSPENDED'
                    ? 'bg-rose-50/70 border-rose-200'
                    : 'bg-amber-50/70 border-amber-200'
                }`}
              >
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="flex items-start gap-3">
                    <div
                      className={`w-12 h-12 rounded-2xl flex items-center justify-center shrink-0 ${
                        shop.status === 'REJECTED' || shop.status === 'SUSPENDED'
                          ? 'bg-rose-100 text-rose-700'
                          : 'bg-amber-100 text-amber-700'
                      }`}
                    >
                      {shop.status === 'PENDING' ? <Clock size={24} /> : <AlertTriangle size={24} />}
                    </div>
                    <div>
                      <span className="text-[10px] font-black uppercase tracking-wider px-2.5 py-0.5 rounded-full bg-white border border-slate-200 text-slate-800">
                        {t('shopPortalW2.shopStatusPrefix', { status: shop.status })}
                      </span>
                      <h2 className="text-lg font-black text-slate-950 mt-1.5">
                        {shop.status === 'PENDING'
                          ? t('shopPortalW2.statusPendingTitle')
                          : shop.status === 'SUSPENDED'
                            ? t('shopPortalW2.statusSuspendedTitle')
                            : t('shopPortalW2.statusRejectedTitle')}
                      </h2>
                      <p className="text-xs text-slate-600 mt-0.5">
                        {t('shopPortalW2.statusPendingDesc')}
                      </p>
                      {shop.rejection_reason && (
                        <div className="mt-2.5 px-3.5 py-2.5 rounded-xl bg-white border border-rose-200 text-xs text-rose-800 font-semibold">
                          {t('shopPortalW2.rejectionReasonPrefix', { reason: shop.rejection_reason })}
                        </div>
                      )}
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs bg-white rounded-2xl border border-slate-200 p-4">
                  <div>
                    <div className="text-[10px] font-bold uppercase text-slate-400">{t('shopPortalW2.cardShopName')}</div>
                    <div className="font-bold text-slate-900 mt-1">{shop.shop_name}</div>
                    <div className="text-slate-600">
                      {t('shopPortalW2.cardOwnerPrefix', { owner: currentUser?.full_name || currentUser?.email || '' })}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] font-bold uppercase text-slate-400">{t('shopPortalW2.cardContactAddress')}</div>
                    <div className="font-mono font-bold text-slate-900 mt-1">{shop.phone_number}</div>
                    <div className="text-slate-600">{shop.shop_address}</div>
                  </div>
                  <div>
                    <div className="text-[10px] font-bold uppercase text-slate-400">{t('shopPortalW2.cardPaypalEmail')}</div>
                    {shop.paypal_payout_email ? (
                      <div className="font-mono font-bold text-blue-700 mt-1">{shop.paypal_payout_email}</div>
                    ) : (
                      <div className="text-amber-700 font-semibold mt-1">{t('shopPortalW2.cardPaypalUnlinked')}</div>
                    )}
                  </div>
                </div>
              </div>

              {shop.status !== 'SUSPENDED' && (
                <form
                  onSubmit={handleResubmitShopApplication}
                  className="bg-white rounded-3xl border border-slate-200 p-6 space-y-4 shadow-2xs"
                >
                  <div className="border-b border-slate-100 pb-3">
                    <h3 className="text-sm font-black text-slate-950 flex items-center gap-1.5">
                      <ShieldCheck size={16} className="text-blue-600" /> {t('shopPortalW2.resubmitFormTitle')}
                    </h3>
                    <p className="text-xs text-slate-500 mt-0.5">
                      {t('shopPortalW2.resubmitFormSubtitle')}
                    </p>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    <div>
                      <label className="text-[11px] font-bold text-slate-700 block mb-1">{t('shopPortalW2.fieldBrandName')}</label>
                      <input
                        required
                        value={profileName}
                        onChange={(e) => setProfileName(e.target.value)}
                        className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-semibold"
                      />
                    </div>
                    <div>
                      <label className="text-[11px] font-bold text-slate-700 block mb-1">{t('shopPortalW2.fieldHotline')}</label>
                      <input
                        required
                        value={profilePhone}
                        onChange={(e) => setProfilePhone(e.target.value)}
                        className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-mono"
                      />
                    </div>
                    <div>
                      <label className="text-[11px] font-bold text-slate-700 block mb-1">{t('shopPortalW2.fieldAddress')}</label>
                      <input
                        required
                        value={profileAddress}
                        onChange={(e) => setProfileAddress(e.target.value)}
                        className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
                      />
                    </div>
                    <div>
                      <label className="text-[11px] font-bold text-slate-700 block mb-1">
                        <CreditCard size={11} className="inline mr-1" /> {t('shopPortalW2.fieldPaypalEmail')}
                      </label>
                      <input
                        type="email"
                        value={profilePaypalEmail}
                        onChange={(e) => setProfilePaypalEmail(e.target.value)}
                        placeholder={t('shopPayPalW2.emailInputPlaceholder')}
                        className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-mono"
                      />
                    </div>
                  </div>

                  <div className="flex justify-end">
                    <button
                      type="submit"
                      disabled={isResubmittingProfile}
                      className="px-5 py-2.5 rounded-xl bg-[#14171C] hover:bg-blue-600 text-white text-xs font-bold cursor-pointer disabled:opacity-60"
                    >
                      {isResubmittingProfile ? t('shopPortalW2.resubmitSending') : t('shopPortalW2.resubmitBtn')}
                    </button>
                  </div>
                </form>
              )}
            </div>
          ) : (
            <>
              {/* TAB 1: OVERVIEW & EDIT SHOP PROFILE */}
              {activeTab === 'OVERVIEW' && (
                <div className="space-y-6">
                  <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
                    <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-2xs min-w-0 overflow-hidden">
                      <p className="text-[11px] font-bold uppercase text-slate-400">{t('shopPortal.kpiProducts')}</p>
                      <p className="text-xl 2xl:text-2xl font-black text-slate-950 mt-2 font-mono tabular-nums">{products.length}</p>
                      <p className="text-[11px] text-slate-500 mt-1">
                        {t('shopPortal.kpiProductsSub').replace('{quota}', String(effectiveProductQuota))}
                      </p>
                    </div>
                    <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-2xs min-w-0 overflow-hidden">
                      <p className="text-[11px] font-bold uppercase text-slate-400">{t('shopPortal.kpiOrders')}</p>
                      <p className="text-xl 2xl:text-2xl font-black text-slate-950 mt-2 font-mono tabular-nums">{orders.length}</p>
                      <p className="text-[11px] text-slate-500 mt-1">{t('shopPortal.kpiOrdersSub')}</p>
                    </div>
                    <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-2xs min-w-0 overflow-hidden">
                      <p className="text-[11px] font-bold uppercase text-slate-400">
                        {locale === 'vi' ? 'Doanh thu thực nhận (Net)' : 'Recognized Net Revenue'}
                      </p>
                      <p className="text-xl 2xl:text-2xl font-black text-emerald-700 mt-2 font-mono tabular-nums break-words">
                        {formatCurrency(recognizedNetRevenue)}
                      </p>
                      <p className="text-[11px] text-slate-500 mt-1">
                        {locale === 'vi'
                          ? 'Chỉ tính đơn đã hoàn thành · Đã trừ phí sàn & PayPal'
                          : 'Completed orders only · After platform & PayPal fees'}
                      </p>
                      <button
                        type="button"
                        onClick={() => setActiveTab('PAYOUTS')}
                        className="mt-2.5 pt-2.5 border-t border-slate-100 w-full text-left flex flex-col gap-0.5 text-[11px] text-amber-700 hover:text-amber-900 cursor-pointer bg-transparent"
                      >
                        <span className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5 font-bold">
                          <span>{locale === 'vi' ? 'Đang ký quỹ (chờ giao):' : 'In Escrow (pending):'}</span>
                          <span className="font-mono tabular-nums whitespace-nowrap">
                            {formatCurrency(escrowPendingStats.grossVnd)} →
                          </span>
                        </span>
                        <span className="text-[10px] font-medium text-slate-500">
                          {locale === 'vi'
                            ? `${escrowPendingStats.ordersCount} đơn chưa hoàn thành · Dự kiến thực nhận ${formatCurrency(escrowPendingStats.estimatedNetVnd)}`
                            : `${escrowPendingStats.ordersCount} active orders · Est. net ${formatCurrency(escrowPendingStats.estimatedNetVnd)}`}
                        </span>
                      </button>
                    </div>
                    <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-2xs min-w-0 overflow-hidden">
                      <p className="text-[11px] font-bold uppercase text-slate-400">{t('shopPortal.kpiReviews')}</p>
                      <p className="text-xl 2xl:text-2xl font-black text-amber-600 mt-2 font-mono tabular-nums">{pendingReviewsCount}</p>
                      <p className="text-[11px] text-slate-500 mt-1">
                        {t('shopPortal.kpiReviewsTotal').replace('{count}', String(reviews.length))}
                      </p>
                    </div>
                  </div>

                  {/* Monthly Revenue Breakdown (6 months, UTC+7) + Live Inventory Health */}
                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
                    <div className="lg:col-span-7 bg-white rounded-3xl border border-slate-200 p-5 sm:p-6 shadow-2xs flex flex-col justify-between gap-4">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div>
                          <div className="flex items-center gap-2">
                            <TrendingUp size={16} className="text-emerald-600" />
                            <h3 className="text-sm font-black text-slate-950">
                              {locale === 'en'
                                ? 'Recognized Net Revenue (Last 6 Months)'
                                : 'Doanh Thu Thực Nhận Theo Tháng (6 Tháng Gần Nhất)'}
                            </h3>
                          </div>
                          <p className="text-[11px] text-slate-500 mt-0.5">
                            {locale === 'en'
                              ? `Current (${monthlyRevenueStats.currentMonth.fullLabelEn}): ${formatCurrency(monthlyRevenueStats.currentMonth.netVnd)} (${monthlyRevenueStats.currentMonth.ordersCount} completed orders)`
                              : `${monthlyRevenueStats.currentMonth.fullLabelVi}: ${formatCurrency(monthlyRevenueStats.currentMonth.netVnd)} (${monthlyRevenueStats.currentMonth.ordersCount} đơn đã hoàn thành)`}
                          </p>
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          {monthlyRevenueStats.momChangePct !== null && (
                            <span
                              className={`inline-flex items-center px-2.5 py-1 rounded-full text-[11px] font-bold font-mono tabular-nums ${
                                monthlyRevenueStats.momChangePct >= 0
                                  ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                  : 'bg-rose-50 text-rose-700 border border-rose-200'
                              }`}
                            >
                              {monthlyRevenueStats.momChangePct >= 0 ? '+' : ''}
                              {monthlyRevenueStats.momChangePct}% {locale === 'en' ? 'MoM' : 'so với tháng trước'}
                            </span>
                          )}
                          <span className="inline-flex items-center px-2.5 py-1 rounded-full bg-slate-100 text-slate-700 text-[11px] font-semibold font-mono tabular-nums">
                            {locale === 'en' ? 'Today (Net):' : 'Hôm nay:'} {formatCurrency(monthlyRevenueStats.todayNetVnd)}
                          </span>
                        </div>
                      </div>

                      {escrowPendingStats.ordersCount > 0 && (
                        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-amber-50/80 border border-amber-200 px-3 py-2 text-[11px] text-amber-900">
                          <span>
                            {locale === 'en'
                              ? `⏳ In Platform Escrow (not yet completed): ${formatCurrency(escrowPendingStats.grossVnd)} (${escrowPendingStats.ordersCount} order(s) · Est. Net ${formatCurrency(escrowPendingStats.estimatedNetVnd)})`
                              : `⏳ Đang ký quỹ trên sàn (chưa hoàn thành): ${formatCurrency(escrowPendingStats.grossVnd)} (${escrowPendingStats.ordersCount} đơn · Dự kiến thực nhận ${formatCurrency(escrowPendingStats.estimatedNetVnd)})`}
                          </span>
                          <button
                            type="button"
                            onClick={() => setActiveTab('PAYOUTS')}
                            className="font-bold text-amber-950 underline cursor-pointer bg-transparent shrink-0"
                          >
                            {locale === 'en' ? 'View Ledger' : 'Xem sao kê'}
                          </button>
                        </div>
                      )}

                      <div className="grid grid-cols-6 gap-2 sm:gap-3 items-end h-40 pt-4 border-t border-slate-100">
                        {monthlyRevenueStats.buckets.map((bucket) => {
                          const heightPct =
                            bucket.netVnd > 0
                              ? Math.max(12, Math.round((bucket.netVnd / monthlyRevenueStats.maxNetVnd) * 100))
                              : 4;
                          const compactAmt =
                            bucket.netVnd >= 1_000_000
                              ? `${(bucket.netVnd / 1_000_000).toFixed(1).replace(/\.0$/, '')}tr`
                              : bucket.netVnd >= 1_000
                                ? `${Math.round(bucket.netVnd / 1_000)}k`
                                : '0₫';
                          return (
                            <div
                              key={bucket.monthKey}
                              title={`${locale === 'en' ? bucket.fullLabelEn : bucket.fullLabelVi}: ${formatCurrency(bucket.netVnd)} Net (${bucket.ordersCount} ${locale === 'en' ? 'completed orders' : 'đơn hoàn thành'})`}
                              className="flex flex-col items-center justify-end h-full gap-1.5 group"
                            >
                              <span className="text-[10px] font-mono tabular-nums font-bold text-slate-600 group-hover:text-slate-950 truncate max-w-full">
                                {compactAmt}
                              </span>
                              <div className="w-full max-w-[44px] flex-1 flex items-end">
                                <div
                                  style={{ height: `${heightPct}%` }}
                                  className={`w-full rounded-t-xl transition-all duration-300 ${
                                    bucket.isCurrent && bucket.netVnd > 0
                                      ? 'bg-emerald-600 group-hover:bg-emerald-700 shadow-xs'
                                      : bucket.netVnd > 0
                                        ? 'bg-slate-800 group-hover:bg-slate-950'
                                        : 'bg-slate-200'
                                  }`}
                                />
                              </div>
                              <div className="text-center leading-tight">
                                <p
                                  className={`text-[11px] font-bold ${
                                    bucket.isCurrent ? 'text-emerald-700' : 'text-slate-600'
                                  }`}
                                >
                                  {bucket.shortLabel}
                                </p>
                                <p className="text-[9px] text-slate-400 font-mono tabular-nums">
                                  {bucket.ordersCount} {locale === 'en' ? 'ord' : 'đơn'}
                                </p>
                              </div>
                            </div>
                          );
                        })}
                      </div>

                      <p className="text-[10px] text-slate-400">
                        {locale === 'en'
                          ? 'Real-time UTC+7 aggregation · Synced with FitVision Seller Copilot (ask "doanh thu tháng 12").'
                          : 'Tổng hợp trực tiếp theo múi giờ VN (UTC+7) · Đồng bộ cùng trợ lý AI (thử hỏi "doanh thu tháng này").'}
                      </p>
                    </div>

                    <div className="lg:col-span-5 bg-white rounded-3xl border border-slate-200 p-5 sm:p-6 shadow-2xs flex flex-col justify-between gap-4">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <Package size={16} className="text-slate-900" />
                          <h3 className="text-sm font-black text-slate-950">
                            {locale === 'en' ? 'Live Inventory Health' : 'Tình Trạng Tồn Kho Trực Tiếp'}
                          </h3>
                        </div>
                        <button
                          type="button"
                          onClick={() => setActiveTab('PRODUCTS')}
                          className="text-[11px] font-bold text-blue-700 hover:text-blue-900 cursor-pointer bg-transparent"
                        >
                          {locale === 'en' ? 'Manage →' : 'Quản lý kho →'}
                        </button>
                      </div>

                      <div className="grid grid-cols-3 gap-2">
                        <div className="rounded-2xl bg-slate-50 border border-slate-100 p-3">
                          <p className="text-[10px] font-bold uppercase text-slate-400">
                            {locale === 'en' ? 'Total Stock' : 'Tổng tồn'}
                          </p>
                          <p className="text-lg font-black text-slate-950 font-mono tabular-nums mt-0.5">
                            {inventoryHealth.totalUnits}
                          </p>
                        </div>
                        <div className="rounded-2xl bg-amber-50/70 border border-amber-200/70 p-3">
                          <p className="text-[10px] font-bold uppercase text-amber-700">
                            {locale === 'en' ? 'Low (1–3)' : 'Sắp hết'}
                          </p>
                          <p className="text-lg font-black text-amber-700 font-mono tabular-nums mt-0.5">
                            {inventoryHealth.lowStockCount}
                          </p>
                        </div>
                        <div className="rounded-2xl bg-rose-50/70 border border-rose-200/70 p-3">
                          <p className="text-[10px] font-bold uppercase text-rose-700">
                            {locale === 'en' ? 'Out (= 0)' : 'Hết hàng'}
                          </p>
                          <p className="text-lg font-black text-rose-700 font-mono tabular-nums mt-0.5">
                            {inventoryHealth.outOfStockCount}
                          </p>
                        </div>
                      </div>

                      <div className="space-y-2 flex-1">
                        {inventoryHealth.topAlerts.length === 0 ? (
                          <div className="h-full min-h-[84px] rounded-2xl bg-emerald-50/60 border border-emerald-200/70 p-3.5 flex items-center gap-2.5 text-emerald-800">
                            <CheckCircle2 size={16} className="shrink-0 text-emerald-600" />
                            <p className="text-xs font-medium">
                              {locale === 'en'
                                ? 'All product size variants currently have healthy stock (> 3 units).'
                                : 'Tất cả biến thể size/màu hiện đều còn tồn kho an toàn (> 3 sản phẩm).'}
                            </p>
                          </div>
                        ) : (
                          inventoryHealth.topAlerts.map((item) => (
                            <div
                              key={item.key}
                              className="flex items-center justify-between gap-2 rounded-xl border border-slate-100 bg-slate-50/70 px-3 py-2 text-xs"
                            >
                              <div className="min-w-0">
                                <p className="font-semibold text-slate-900 truncate">{item.productName}</p>
                                <p className="text-[10px] text-slate-500">
                                  Size {item.size}
                                  {item.color ? ` · ${item.color}` : ''}
                                </p>
                              </div>
                              <span
                                className={`shrink-0 px-2 py-0.5 rounded-full text-[10px] font-black font-mono tabular-nums ${
                                  item.stock === 0
                                    ? 'bg-rose-100 text-rose-700'
                                    : 'bg-amber-100 text-amber-800'
                                }`}
                              >
                                {item.stock === 0
                                  ? locale === 'en'
                                    ? 'OUT'
                                    : 'HẾT (0)'
                                  : `${locale === 'en' ? 'Left' : 'Còn'} ${item.stock}`}
                              </span>
                            </div>
                          ))
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Shop Tier & Upgrade Progress Card (REGULAR -> PREFERRED -> MALL) */}
                  {reputation && (
                    <div className="bg-white rounded-3xl border border-slate-200 p-5 sm:p-6 shadow-2xs space-y-4">
                      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
                        <div className="space-y-1">
                          <div className="flex items-center gap-2 flex-wrap">
                            <h3 className="text-sm font-black text-slate-950">
                              {locale === 'en' ? 'Shop Tier & Upgrade Roadmap' : 'Hạng Gian Hàng & Lộ Trình Thăng Hạng'}
                            </h3>
                            {reputation.tier === 'MALL' ? (
                              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-rose-600 text-white text-[10px] font-black uppercase">
                                <BadgeCheck size={12} /> FitVision Mall
                              </span>
                            ) : reputation.tier === 'PREFERRED' ? (
                              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-amber-100 text-amber-900 border border-amber-300 text-[10px] font-black uppercase">
                                ★ {locale === 'en' ? 'Preferred Shop' : 'Shop Yêu Thích'}
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-700 border border-slate-200 text-[10px] font-bold uppercase">
                                {locale === 'en' ? 'Regular Shop' : 'Shop Thường'}
                              </span>
                            )}
                          </div>
                          <p className="text-[11px] text-slate-500">
                            {locale === 'en'
                              ? `Product quota for your current tier: ${products.length} / ${effectiveProductQuota} items.`
                              : `Hạn mức sản phẩm theo hạng hiện tại: ${products.length} / ${effectiveProductQuota} sản phẩm (Thường: 50 · Yêu Thích: 100 · Mall: 200).`}
                          </p>
                        </div>

                        {!shop?.is_mall && shop?.mall_application_status !== 'PENDING_MALL' && (
                          <button
                            type="button"
                            onClick={() => {
                              setMallBusinessName((prev) => prev || shop?.mall_business_name || shop?.shop_name || '');
                              setMallTaxCode((prev) => prev || shop?.mall_tax_code || '');
                              setMallLicenseUrl((prev) => prev || shop?.mall_license_url || '');
                              setShowMallForm((v) => !v);
                            }}
                            className="px-3.5 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold cursor-pointer transition-colors"
                          >
                            {showMallForm
                              ? (locale === 'en' ? 'Close Mall Form' : 'Đóng biểu mẫu Mall')
                              : (locale === 'en' ? 'Apply for FitVision Mall' : 'Đăng ký lên FitVision Mall')}
                          </button>
                        )}
                      </div>

                      {/* Preferred Shop Auto-Graduation Progress */}
                      {reputation.preferredProgress && !shop?.is_mall && (
                        <div className="space-y-2.5">
                          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                            <span className="font-bold text-slate-800">
                              {locale === 'en'
                                ? 'Auto-upgrade to Preferred Shop (Real Metrics)'
                                : 'Tiến độ tự động lên Shop Yêu Thích (dữ liệu thực tế)'}
                            </span>
                            <span className="font-mono font-bold text-blue-700">
                              {reputation.preferredProgress.metCount}/{reputation.preferredProgress.totalCount}{' '}
                              {locale === 'en' ? 'criteria met' : 'tiêu chí đạt'}
                            </span>
                          </div>
                          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-5 gap-2 text-[11px]">
                            {[
                              {
                                label: locale === 'en' ? 'Completed orders' : 'Đơn hoàn thành',
                                value: `${reputation.preferredProgress.completedOrders.current} / ${reputation.preferredProgress.completedOrders.target}`,
                                met: reputation.preferredProgress.completedOrders.met,
                              },
                              {
                                label: locale === 'en' ? 'Avg rating' : 'Đánh giá TB',
                                value: `${reputation.preferredProgress.avgRating.current.toFixed(1)}★ / ${reputation.preferredProgress.avgRating.target}★`,
                                met: reputation.preferredProgress.avgRating.met,
                              },
                              {
                                label: locale === 'en' ? 'Verified reviews' : 'Lượt đánh giá thật',
                                value: `${reputation.preferredProgress.reviewsCount.current} / ${reputation.preferredProgress.reviewsCount.target}`,
                                met: reputation.preferredProgress.reviewsCount.met,
                              },
                              {
                                label: locale === 'en' ? 'Reply rate' : 'Tỷ lệ phản hồi',
                                value: `${reputation.preferredProgress.responseRatePct.current}% / ${reputation.preferredProgress.responseRatePct.target}%`,
                                met: reputation.preferredProgress.responseRatePct.met,
                              },
                              {
                                label: locale === 'en' ? 'Return/refund rate' : 'Tỷ lệ hoàn hàng',
                                value: `${reputation.preferredProgress.issueRatePct.current}% (≤ ${reputation.preferredProgress.issueRatePct.maxAllowed}%)`,
                                met: reputation.preferredProgress.issueRatePct.met,
                              },
                            ].map((item) => (
                              <div
                                key={item.label}
                                className={`p-2.5 rounded-xl border ${
                                  item.met
                                    ? 'bg-emerald-50/70 border-emerald-200 text-emerald-900'
                                    : 'bg-slate-50 border-slate-200 text-slate-700'
                                }`}
                              >
                                <div className="text-[10px] font-semibold opacity-80">{item.label}</div>
                                <div className="font-mono font-black mt-0.5 flex items-center justify-between gap-1">
                                  <span>{item.value}</span>
                                  <span>{item.met ? '✓' : '○'}</span>
                                </div>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}

                      {/* Mall Application Status Banners */}
                      {shop?.is_mall && (
                        <div className="p-3.5 rounded-2xl bg-rose-50/80 border border-rose-200 text-xs text-rose-950 flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <div className="font-black">✓ Gian hàng chính hãng FitVision Mall</div>
                            <p className="text-[11px] text-rose-900/80 mt-0.5">
                              Toàn bộ sản phẩm được gắn nhãn MALL đỏ, xuất hiện trong bộ lọc Chính hãng và hưởng hạn mức tối đa {reputation.productQuota ?? 200} sản phẩm.
                            </p>
                          </div>
                        </div>
                      )}

                      {!shop?.is_mall && shop?.mall_application_status === 'PENDING_MALL' && (
                        <div className="p-3.5 rounded-2xl bg-amber-50 border border-amber-300 text-xs text-amber-950 space-y-1">
                          <div className="font-black">⏳ Hồ sơ đăng ký FitVision Mall đang chờ thẩm định</div>
                          <p className="text-[11px] text-amber-900">
                            Doanh nghiệp: <b>{shop.mall_business_name}</b> · MST: <span className="font-mono font-bold">{shop.mall_tax_code}</span>
                          </p>
                        </div>
                      )}

                      {!shop?.is_mall && shop?.mall_application_status === 'REJECTED' && shop.mall_rejection_reason && (
                        <div className="p-3.5 rounded-2xl bg-rose-50 border border-rose-200 text-xs text-rose-900 space-y-1">
                          <div className="font-black">⚠ Hồ sơ FitVision Mall cần bổ sung / bị từ chối</div>
                          <p className="text-[11px]">Lý do: {shop.mall_rejection_reason}</p>
                        </div>
                      )}

                      {/* Mall Application Form */}
                      {showMallForm && !shop?.is_mall && shop?.mall_application_status !== 'PENDING_MALL' && (
                        <form onSubmit={handleSubmitMallApplication} className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-3">
                          <div className="text-xs font-black text-slate-900">
                            {locale === 'en'
                              ? 'FitVision Mall Legal Verification Form'
                              : 'Hồ Sơ Kiểm Định Thương Hiệu Chính Hãng (FitVision Mall)'}
                          </div>
                          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                            <div>
                              <label className="block text-[11px] font-bold text-slate-700 mb-1">
                                Tên doanh nghiệp / Hộ kinh doanh *
                              </label>
                              <input
                                type="text"
                                required
                                value={mallBusinessName}
                                onChange={(e) => setMallBusinessName(e.target.value)}
                                placeholder="VD: Công ty TNHH Thời Trang Atelier Việt Nam"
                                className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs outline-none focus:border-rose-500"
                              />
                            </div>
                            <div>
                              <label className="block text-[11px] font-bold text-slate-700 mb-1">
                                Mã số thuế (MST) *
                              </label>
                              <input
                                type="text"
                                required
                                value={mallTaxCode}
                                onChange={(e) => setMallTaxCode(e.target.value)}
                                placeholder="VD: 0401234567"
                                className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs font-mono outline-none focus:border-rose-500"
                              />
                            </div>
                          </div>
                          <div>
                            <label className="block text-[11px] font-bold text-slate-700 mb-1">
                              Link Giấy phép kinh doanh / Chứng nhận thương hiệu (https://...) *
                            </label>
                            <input
                              type="url"
                              required
                              value={mallLicenseUrl}
                              onChange={(e) => setMallLicenseUrl(e.target.value)}
                              placeholder="https://drive.google.com/... hoặc URL ảnh giấy phép"
                              className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs font-mono outline-none focus:border-rose-500"
                            />
                          </div>
                          <label className="flex items-start gap-2 text-[11px] text-slate-700 cursor-pointer">
                            <input
                              type="checkbox"
                              required
                              checked={mallCommitmentAccepted}
                              onChange={(e) => setMallCommitmentAccepted(e.target.checked)}
                              className="mt-0.5 accent-rose-600 cursor-pointer"
                            />
                            <span>
                              Tôi cam kết 100% sản phẩm là hàng chính hãng, xuất xứ minh bạch và tuân thủ chính sách đổi trả chuẩn FitVision Mall.
                            </span>
                          </label>
                          <div className="flex items-center justify-end gap-2">
                            <button
                              type="button"
                              onClick={() => setShowMallForm(false)}
                              className="px-3.5 py-2 rounded-xl bg-white border border-slate-300 text-xs font-bold text-slate-700 cursor-pointer"
                            >
                              Hủy
                            </button>
                            <button
                              type="submit"
                              disabled={isSubmittingMall}
                              className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                            >
                              {isSubmittingMall ? 'Đang gửi hồ sơ...' : 'Gửi hồ sơ xét duyệt Mall'}
                            </button>
                          </div>
                        </form>
                      )}
                    </div>
                  )}

                  {/* Quick How-To Flow Card */}
                  <div className="bg-[#14171C] text-white rounded-3xl p-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
                    <div className="space-y-1.5">
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-white/10 text-amber-300 text-[10px] font-bold uppercase tracking-wider">
                        <Sparkles size={12} /> {t('shopPortal.flowBadge')}
                      </span>
                      <h3 className="text-lg font-black">{t('shopPortal.flowTitle')}</h3>
                      <p className="text-xs text-slate-300 max-w-2xl leading-relaxed">
                        {t('shopPortal.flowDesc')}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setActiveTab('PRODUCTS');
                        setShowAddForm(true);
                      }}
                      className="px-5 py-3 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs font-black flex items-center gap-1.5 flex-shrink-0 cursor-pointer transition-colors"
                    >
                      <Plus size={15} /> {t('shopPortal.flowCta')}
                    </button>
                  </div>

                  {/* Shop Summary & Quick Link to Settings Tab */}
                  {shop && (
                    <div className="bg-white rounded-3xl border border-slate-200 p-6 space-y-4 shadow-2xs">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-4">
                        <div className="flex items-center gap-3.5 min-w-0">
                          <div className="w-12 h-12 rounded-2xl bg-slate-100 border border-slate-200 flex items-center justify-center font-black text-slate-900 overflow-hidden shrink-0">
                            {shop.logo_url ? (
                              <img src={shop.logo_url} alt={shop.shop_name} className="w-full h-full object-cover" />
                            ) : (
                              shop.shop_name.slice(0, 2).toUpperCase()
                            )}
                          </div>
                          <div className="min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              <h3 className="text-sm font-black text-slate-950 truncate">{shop.shop_name}</h3>
                              <span
                                className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                                  shop.operational_mode === 'VACATION'
                                    ? 'bg-amber-100 text-amber-900'
                                    : 'bg-emerald-100 text-emerald-900'
                                }`}
                              >
                                {shop.operational_mode === 'VACATION'
                                  ? t('shopPortal.statusVacation')
                                  : t('shopPortal.statusActive')}
                              </span>
                            </div>
                            <p className="text-xs text-slate-500 truncate mt-0.5">
                              {shop.tagline || t('shopPortal.noTagline')}
                            </p>
                          </div>
                        </div>

                        <div className="flex items-center gap-2 flex-wrap shrink-0">
                          <Link
                            to={`/stores/${encodeURIComponent(shop.brand_slug || shop.shop_name)}`}
                            className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-700 bg-slate-100 hover:bg-slate-200 border border-slate-200 px-3.5 py-2 rounded-xl transition-colors"
                          >
                            <ExternalLink size={13} /> {t('shopPortal.viewStorefront')}
                          </Link>
                          <button
                            type="button"
                            onClick={() => setActiveTab('SETTINGS')}
                            className="inline-flex items-center gap-1.5 text-xs font-bold text-white bg-[#14171C] hover:bg-slate-800 px-4 py-2 rounded-xl cursor-pointer transition-colors"
                          >
                            <Settings size={13} /> {t('shopPortal.openSettings')}
                          </button>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
                        <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200">
                          <p className="text-[11px] text-slate-500">{t('shopPortal.summaryContact')}</p>
                          <p className="font-bold text-slate-900 mt-1 font-mono">{shop.phone_number}</p>
                          <p className="text-[11px] text-slate-500 mt-0.5">
                            {t('shopPortal.summarySla')}: {formatPrepTimeLabel(shop.prep_time_days, locale)}
                          </p>
                        </div>
                        <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200">
                          <p className="text-[11px] text-slate-500">{t('shopPortalW2.summaryAddrStatus')}</p>
                          <p className="font-bold text-slate-900 mt-1 truncate" title={shop.shop_address}>
                            {shop.shop_address || t('shopPortalW2.summaryNoAddr')}
                          </p>
                          <p
                            className={`text-[11px] font-semibold mt-0.5 ${
                              shop.operational_mode === 'VACATION' ? 'text-amber-700' : 'text-emerald-700'
                            }`}
                          >
                            {shop.operational_mode === 'VACATION' ? t('shopPortalW2.summaryVacation') : t('shopPortalW2.summaryActive')}
                          </p>
                        </div>
                        <div className="p-3.5 rounded-2xl bg-blue-50/70 border border-blue-200 flex flex-col justify-between gap-2">
                          <div>
                            <p className="text-[11px] text-slate-500 flex items-center gap-1">
                              <Wallet size={12} className="text-blue-700" /> {t('shopPayPalW2.summaryWalletTitle')}
                            </p>
                            {shop.paypal_payout_email ? (
                              <p className="font-bold font-mono text-blue-800 mt-1 truncate" title={shop.paypal_payout_email}>
                                {shop.paypal_payout_email}
                              </p>
                            ) : (
                              <p className="text-[11px] text-amber-700 font-semibold mt-1">
                                {t('shopPayPalW2.unlinkedBadge')}
                              </p>
                            )}
                          </div>
                          <button
                            type="button"
                            onClick={() => setActiveTab('PAYOUTS')}
                            className="self-start px-2.5 py-1 rounded-lg bg-white border border-blue-300 hover:bg-blue-100 text-blue-800 text-[11px] font-bold cursor-pointer"
                          >
                            {t('shopPayPalW2.openWalletBtn')}
                          </button>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* TAB 2: PRODUCTS + VIDEO + ANTI-SPAM */}
              {activeTab === 'PRODUCTS' && (
                <div className="space-y-5">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                      <h2 className="text-lg font-black text-slate-950">{t('shopPortal.productsTitle')}</h2>
                      <p className="text-xs text-slate-500">{t('shopPortal.productsSubtitle')}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setShowAddForm(!showAddForm)}
                      className="px-4 py-2.5 rounded-xl bg-[#14171C] hover:bg-blue-600 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer transition-colors self-start"
                    >
                      {showAddForm ? <X size={14} /> : <Plus size={14} />}
                      {showAddForm ? t('shopPortal.closeFormBtn') : t('shopPortal.addProductBtn')}
                    </button>
                  </div>

                  {showAddForm && (
                    <form
                      noValidate
                      onSubmit={handleCreateProduct}
                      className="bg-white rounded-3xl border-2 border-slate-300 p-6 space-y-5 shadow-md"
                    >
                      <div className="flex items-center justify-between border-b border-slate-200 pb-3">
                        <h3 className="text-sm font-black text-slate-950">{t('shopPortal.addFormTitle')}</h3>
                        <span className="text-[11px] font-semibold text-slate-500">
                          {t('shopPortal.autoBrandLabel')} <b className="text-slate-950">{shop?.shop_name}</b>
                        </span>
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                        <div className="md:col-span-2">
                          <label className="text-[11px] font-bold text-slate-800 block mb-1">
                            {t('shopPortal.fieldProductName')}
                          </label>
                          <input
                            ref={nameInputRef}
                            value={newName}
                            onChange={(e) => {
                              setNewName(e.target.value);
                              if (fieldErrors.name) setFieldErrors((prev) => ({ ...prev, name: undefined }));
                            }}
                            placeholder={t('shopPortal.fieldProductNamePlaceholder')}
                            className={`w-full px-3.5 py-2.5 rounded-xl border bg-white text-xs font-medium text-slate-950 placeholder:text-slate-400 outline-none focus:ring-2 ${
                              fieldErrors.name
                                ? 'border-rose-500 ring-2 ring-rose-500/20 focus:border-rose-600'
                                : 'border-slate-400 focus:border-slate-950 focus:ring-slate-900/10'
                            }`}
                          />
                          {fieldErrors.name && (
                            <p className="text-[11px] font-bold text-rose-600 mt-1">{fieldErrors.name}</p>
                          )}
                        </div>
                        <div>
                          <label className="text-[11px] font-bold text-slate-800 block mb-1">
                            {t('shopPortal.fieldCategory')}
                          </label>
                          <select
                            value={newCategory}
                            onChange={(e) => setNewCategory(e.target.value as typeof newCategory)}
                            className="w-full px-3.5 py-2.5 rounded-xl border border-slate-400 bg-white text-xs font-medium text-slate-950 outline-none focus:border-slate-950 focus:ring-2 focus:ring-slate-900/10"
                          >
                            <option value="shirt">{t('shopPortal.sizeCatShirt')}</option>
                            <option value="polo">{t('shopPortal.sizeCatPolo')}</option>
                            <option value="pants">{t('shopPortal.sizeCatPants')}</option>
                            <option value="chinos">{t('shopPortalW2.catChinos')}</option>
                            <option value="dress">{t('shopPortal.sizeCatDress')}</option>
                            <option value="blazer">{t('shopPortalW2.catBlazer')}</option>
                          </select>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
                        <div>
                          <label className="text-[11px] font-bold text-slate-800 block mb-1">
                            {t('shopPortal.fieldGender')}
                          </label>
                          <select
                            value={newGender}
                            onChange={(e) => setNewGender(e.target.value as typeof newGender)}
                            className="w-full px-3.5 py-2.5 rounded-xl border border-slate-400 bg-white text-xs font-medium text-slate-950 outline-none focus:border-slate-950 focus:ring-2 focus:ring-slate-900/10"
                          >
                            <option value="male">{t('shopPortal.genderMale')}</option>
                            <option value="female">{t('shopPortal.genderFemale')}</option>
                            <option value="unisex">{t('shopPortal.genderUnisex')}</option>
                          </select>
                        </div>
                        <div>
                          <label className="text-[11px] font-bold text-slate-800 block mb-1">
                            {t('shopPortal.fieldBasePrice')}
                          </label>
                          <input
                            ref={priceInputRef}
                            type="number"
                            min={1000}
                            placeholder="590000"
                            value={newPrice}
                            onChange={(e) => {
                              setNewPrice(e.target.value);
                              if (fieldErrors.price) setFieldErrors((prev) => ({ ...prev, price: undefined }));
                            }}
                            className={`w-full px-3.5 py-2.5 rounded-xl border bg-white text-xs font-mono font-semibold text-slate-950 placeholder:text-slate-400 placeholder:font-sans placeholder:font-normal outline-none focus:ring-2 ${
                              fieldErrors.price
                                ? 'border-rose-500 ring-2 ring-rose-500/20 focus:border-rose-600'
                                : 'border-slate-400 focus:border-slate-950 focus:ring-slate-900/10'
                            }`}
                          />
                          {fieldErrors.price && (
                            <p className="text-[11px] font-bold text-rose-600 mt-1">{fieldErrors.price}</p>
                          )}
                        </div>
                        <div>
                          <div className="flex items-center justify-between gap-1 mb-1">
                            <label className="text-[11px] font-bold text-slate-800">
                              {discountMode === 'discount_amount'
                                ? t('shopPortal.fieldDiscountAmount')
                                : t('shopPortal.fieldFinalPrice')}
                            </label>
                            <div className="inline-flex rounded-lg bg-slate-200 p-0.5 text-[9px] font-bold">
                              <button
                                type="button"
                                onClick={() => setDiscountMode('discount_amount')}
                                className={`px-1.5 py-0.5 rounded-md cursor-pointer ${
                                  discountMode === 'discount_amount' ? 'bg-white text-slate-950 shadow-2xs' : 'text-slate-600'
                                }`}
                              >
                                {t('shopPortal.discountModeOff')}
                              </button>
                              <button
                                type="button"
                                onClick={() => setDiscountMode('final_price')}
                                className={`px-1.5 py-0.5 rounded-md cursor-pointer ${
                                  discountMode === 'final_price' ? 'bg-white text-slate-950 shadow-2xs' : 'text-slate-600'
                                }`}
                              >
                                {t('shopPortalW2.discountModeFinal')}
                              </button>
                            </div>
                          </div>
                          <input
                            ref={salePriceInputRef}
                            type="number"
                            min={1000}
                            placeholder={
                              discountMode === 'discount_amount'
                                ? t('shopPortalW2.promoPlaceholderOff')
                                : t('shopPortalW2.promoPlaceholderFinal')
                            }
                            value={newSalePrice}
                            onChange={(e) => {
                              setNewSalePrice(e.target.value);
                              if (fieldErrors.salePrice) setFieldErrors((prev) => ({ ...prev, salePrice: undefined }));
                            }}
                            className={`w-full px-3.5 py-2.5 rounded-xl border bg-white text-xs font-mono font-semibold text-slate-950 placeholder:text-slate-400 placeholder:font-sans placeholder:font-normal outline-none focus:ring-2 ${
                              fieldErrors.salePrice
                                ? 'border-rose-500 ring-2 ring-rose-500/20 focus:border-rose-600'
                                : 'border-slate-400 focus:border-slate-950 focus:ring-slate-900/10'
                            }`}
                          />
                          {Number(newPrice) >= 1000 && Number(newSalePrice) > 0 && (() => {
                            const orig = Number(newPrice);
                            const promoVal = Number(newSalePrice);
                            const finalVnd = discountMode === 'discount_amount' ? orig - promoVal : promoVal;
                            const discountVnd = orig - finalVnd;
                            const pct = Math.round((discountVnd / orig) * 100);
                            if (finalVnd >= 1000 && finalVnd < orig) {
                              return (
                                <p className="text-[11px] mt-1 font-medium text-emerald-700">
                                  {t('shopPortalW2.homepagePreviewPrefix')}{' '}
                                  <span className="line-through text-slate-400 font-mono">{orig.toLocaleString('vi-VN')}₫</span>{' '}
                                  ➔ <b className="font-mono text-rose-600">{finalVnd.toLocaleString('vi-VN')}₫</b>{' '}
                                  <span className="text-[10px]">
                                    {t('shopPortalW2.discountSummary', {
                                      pct,
                                      amount: discountVnd.toLocaleString('vi-VN'),
                                    })}
                                  </span>
                                </p>
                              );
                            }
                            return null;
                          })()}
                          {fieldErrors.salePrice && (
                            <p className="text-[11px] font-bold text-rose-600 mt-1">{fieldErrors.salePrice}</p>
                          )}
                        </div>
                        <div>
                          <label className="text-[11px] font-bold text-slate-800 block mb-1">{t('shopPortalW2.stretchLabel')}</label>
                          <select
                            value={newStretch}
                            onChange={(e) => setNewStretch(e.target.value)}
                            className="w-full px-3.5 py-2.5 rounded-xl border border-slate-400 bg-white text-xs font-medium text-slate-950 outline-none focus:border-slate-950 focus:ring-2 focus:ring-slate-900/10"
                          >
                            <option value="Không co giãn">{t('shopPortalW2.stretchNone')}</option>
                            <option value="Co giãn nhẹ (2-3%)">{t('shopPortalW2.stretchLight')}</option>
                            <option value="Co giãn tốt (4-way)">{t('shopPortalW2.stretchFourWay')}</option>
                          </select>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        <div>
                          <label className="text-[11px] font-bold text-slate-800 block mb-1">
                            {t('shopPortal.fabricLabel')}
                          </label>
                          <input
                            value={newFabric}
                            onChange={(e) => setNewFabric(e.target.value)}
                            placeholder={t('shopPortalW2.fabricPlaceholder')}
                            className="w-full px-3.5 py-2.5 rounded-xl border border-slate-400 bg-white text-xs font-medium text-slate-950 placeholder:text-slate-400 outline-none focus:border-slate-950 focus:ring-2 focus:ring-slate-900/10"
                          />
                        </div>

                        {/* All Garment Sizes Selection (XS -> XXL) */}
                        <div>
                          <label className="text-[11px] font-bold text-slate-800 block mb-1">
                            {t('shopPortal.sizesLabel')}
                          </label>
                          <div className="flex flex-wrap gap-1.5">
                            {ALL_GARMENT_SIZES.map((sz) => {
                              const active = selectedSizes.includes(sz);
                              return (
                                <button
                                  key={sz}
                                  type="button"
                                  onClick={() => handleToggleSizeOption(sz)}
                                  className={`px-3 py-1.5 rounded-xl text-xs font-mono font-bold border cursor-pointer transition-all ${
                                    active
                                      ? 'bg-[#14171C] text-white border-[#14171C] shadow-2xs'
                                      : 'bg-white text-slate-600 border-slate-400 hover:border-slate-900'
                                  }`}
                                >
                                  {sz}
                                </button>
                              );
                            })}
                          </div>
                          {/* Clear Stock-Per-Size Box with 1-Click Quick Fill */}
                          <div className="mt-2.5 p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="text-[11px] font-bold text-slate-700">
                                {t('shopPortal.stockPerSizeLabel')}{' '}
                                <span className="font-mono font-semibold text-emerald-700">
                                  ({t('shopPortal.stockTotalPrefix')}{' '}
                                  {selectedSizes.reduce((sum, sz) => sum + parseStockDraft(sizeStockMap[sz], 0), 0)}{' '}
                                  {t('shopPortal.stockUnit')} {t('shopPortal.stockPerColorSuffix')})
                                </span>
                              </span>
                              <div className="inline-flex items-center gap-1">
                                <span className="text-[10px] text-slate-500">{t('shopPortal.stockApplyAllLabel')}</span>
                                {[0, 10, 20, 50].map((presetQty) => (
                                  <button
                                    key={presetQty}
                                    type="button"
                                    onClick={() =>
                                      setSizeStockMap((prev) => {
                                        const next = { ...prev };
                                        selectedSizes.forEach((sz) => {
                                          next[sz] = String(presetQty);
                                        });
                                        return next;
                                      })
                                    }
                                    className="px-2 py-0.5 rounded-md bg-white hover:bg-[#14171C] hover:text-white border border-slate-300 text-[10px] font-mono font-bold text-slate-700 cursor-pointer transition-colors"
                                  >
                                    {presetQty}
                                  </button>
                                ))}
                              </div>
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-2">
                              {selectedSizes.map((sz) => (
                                <label
                                  key={sz}
                                  className="flex items-center justify-between gap-1.5 px-2.5 py-1.5 rounded-lg bg-white border border-slate-300 focus-within:border-slate-950 min-w-0 overflow-hidden"
                                >
                                  <span className="text-[11px] font-mono font-black text-slate-900 whitespace-nowrap shrink-0">
                                    {t('shopPortalW2.sizePrefix', { size: sz })}
                                  </span>
                                  <div className="flex items-center gap-1 min-w-0">
                                    <input
                                      type="text"
                                      inputMode="numeric"
                                      value={sizeStockMap[sz] ?? ''}
                                      onChange={(e) =>
                                        setSizeStockMap((prev) => ({
                                          ...prev,
                                          [sz]: sanitizeStockInput(e.target.value),
                                        }))
                                      }
                                      onBlur={() =>
                                        setSizeStockMap((prev) => ({
                                          ...prev,
                                          [sz]: String(parseStockDraft(prev[sz], 0)),
                                        }))
                                      }
                                      className="w-10 min-w-0 text-right bg-transparent font-mono text-xs font-bold text-slate-950 outline-none"
                                    />
                                    <span className="text-[10px] text-slate-400 whitespace-nowrap shrink-0">{t('shopPortal.stockUnit')}</span>
                                  </div>
                                </label>
                              ))}
                            </div>
                          </div>
                        </div>
                      </div>

                      {/* 2-Layer Multi-Select Colors + Main Image + Optional Per-Color Thumbnails */}
                      <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-4">
                        <div>
                          <label className="text-xs font-black text-slate-950 flex items-center gap-1.5">
                            <Palette size={14} className="text-blue-600" />
                            {t('shopPortal.colorsSectionTitle')} ({colorVariants.length}/6)
                          </label>
                          <p className="text-[11px] text-slate-500 mt-0.5">
                            {t('shopPortal.colorsQuickHint')}
                          </p>
                        </div>

                        {/* Main Product Image (Required Cover — auto-inherited by colors without custom photo) */}
                        <div className="p-3 rounded-xl bg-white border border-slate-200 flex flex-col sm:flex-row sm:items-center gap-3.5">
                          <label className="relative flex-shrink-0 cursor-pointer group self-start">
                            <img
                              src={primaryProductImage || DEFAULT_SAMPLE_IMG}
                              alt="Main product"
                              className="w-20 h-24 rounded-xl object-cover border border-slate-300 group-hover:border-slate-950 bg-slate-100 transition-colors"
                            />
                            <span className="absolute inset-x-1 bottom-1 py-0.5 rounded bg-black/75 text-white text-[9px] font-bold text-center">
                              {t('shopPortal.changeImageBtn')}
                            </span>
                            <input
                              type="file"
                              accept="image/*"
                              onChange={handlePrimaryImageUpload}
                              className="hidden"
                            />
                          </label>
                          <div className="flex-1 min-w-0 space-y-1.5">
                            <p className="text-xs font-bold text-slate-900">{t('shopPortal.mainImageLabel')}</p>
                            <p className="text-[11px] text-slate-500">{t('shopPortal.mainImageHint')}</p>
                            <div className="flex gap-2 pt-0.5">
                              <input
                                value={primaryProductImage.startsWith('data:image') ? '' : primaryProductImage}
                                onChange={(e) => setPrimaryProductImage(e.target.value)}
                                placeholder={
                                  primaryProductImage.startsWith('data:image')
                                    ? t('shopPortalW2.localPhotoSelected')
                                    : t('shopPortal.pasteImageUrl')
                                }
                                className="flex-1 min-w-0 px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-[11px] text-slate-900 outline-none focus:border-slate-950"
                              />
                              <label className="px-3 py-1.5 rounded-lg bg-[#14171C] hover:bg-slate-800 text-white text-[11px] font-bold flex items-center gap-1 cursor-pointer shrink-0">
                                <Upload size={12} /> {t('shopPortal.changeImageBtn')}
                                <input
                                  type="file"
                                  accept="image/*"
                                  onChange={handlePrimaryImageUpload}
                                  className="hidden"
                                />
                              </label>
                            </div>
                          </div>
                        </div>

                        {/* Layer 1: 1-Click Multi-Select Color Chips (just like Size pills) */}
                        <div className="space-y-2">
                          <div className="flex items-center justify-between gap-2 flex-wrap">
                            <span className="text-[11px] font-bold text-slate-800">
                              {t('shopPortal.quickColorsLabel')}
                            </span>
                            {colorVariants.length < 6 && (
                              <button
                                type="button"
                                onClick={() => setShowCustomColorForm((v) => !v)}
                                className="text-[11px] font-bold text-blue-700 hover:underline cursor-pointer"
                              >
                                {t('shopPortal.customColorBtn')}
                              </button>
                            )}
                          </div>

                          <div className="flex flex-wrap gap-1.5">
                            {[
                              FASHION_COLOR_PALETTE[0],  // Đen Tuyền
                              FASHION_COLOR_PALETTE[1],  // Trắng Tinh
                              FASHION_COLOR_PALETTE[2],  // Trắng Kem
                              FASHION_COLOR_PALETTE[3],  // Be Sữa
                              FASHION_COLOR_PALETTE[19], // Xám Nhạt
                              FASHION_COLOR_PALETTE[20], // Xám Khói
                              FASHION_COLOR_PALETTE[13], // Xanh Navy
                              FASHION_COLOR_PALETTE[15], // Xanh Da Trời
                              FASHION_COLOR_PALETTE[18], // Xanh Rêu
                              FASHION_COLOR_PALETTE[21], // Nâu Bò
                              FASHION_COLOR_PALETTE[8],  // Đỏ Đô
                              FASHION_COLOR_PALETTE[9],  // Hồng Phấn
                            ].map((preset) => {
                              const active = colorVariants.some(
                                (c) =>
                                  c.colorHex.toLowerCase() === preset.hex.toLowerCase() ||
                                  c.colorName.toLowerCase() === preset.name.toLowerCase()
                              );
                              return (
                                <button
                                  key={preset.hex}
                                  type="button"
                                  onClick={() => handleToggleQuickColor(preset)}
                                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-[11px] font-bold border transition-all cursor-pointer ${
                                    active
                                      ? 'bg-[#14171C] text-white border-[#14171C] shadow-2xs'
                                      : 'bg-white text-slate-700 border-slate-300 hover:border-slate-900'
                                  }`}
                                >
                                  <span
                                    className="w-3 h-3 rounded-full border border-slate-300 shrink-0"
                                    style={{ backgroundColor: preset.hex }}
                                  />
                                  <span>{preset.name}</span>
                                </button>
                              );
                            })}
                          </div>

                          {/* Optional Custom Color Picker */}
                          {showCustomColorForm && colorVariants.length < 6 && (
                            <div className="p-2.5 rounded-xl bg-white border border-slate-300 flex flex-wrap items-center gap-2">
                              <input
                                type="color"
                                value={customColorHex}
                                onChange={(e) => {
                                  const hx = e.target.value;
                                  setCustomColorHex(hx);
                                  setCustomColorName(detectNearestColorName(hx));
                                }}
                                className="w-8 h-8 rounded-lg border border-slate-300 cursor-pointer shrink-0"
                              />
                              <input
                                value={customColorName}
                                onChange={(e) => setCustomColorName(e.target.value)}
                                placeholder={t('shopPortal.customColorNamePlaceholder')}
                                className="flex-1 min-w-[140px] px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs outline-none focus:border-slate-950"
                              />
                              <button
                                type="button"
                                onClick={() => {
                                  const cleanName = customColorName.trim() || detectNearestColorName(customColorHex);
                                  const result = addCustomColorWithoutToggle(colorVariants, {
                                    name: cleanName,
                                    hex: customColorHex,
                                  });
                                  if (result.status === 'duplicate') {
                                    showGlobalToast({
                                      type: 'warning',
                                      title: t('shopPortalW2.duplicateColorTitle'),
                                      message: cleanName,
                                    });
                                    return;
                                  }
                                  if (result.status === 'max_reached') {
                                    showGlobalToast({
                                      type: 'warning',
                                      title: t('shopPortal.maxColorsToast'),
                                      message: '',
                                    });
                                    return;
                                  }
                                  setColorVariants(result.variants);
                                  setShowCustomColorForm(false);
                                }}
                                className="px-3 py-1.5 rounded-lg bg-[#14171C] text-white text-xs font-bold cursor-pointer"
                              >
                                {t('shopPortal.addCustomColorBtn')}
                              </button>
                            </div>
                          )}
                        </div>

                        {/* Layer 2: Compact Optional Per-Color Thumbnail Strip */}
                        <div className="space-y-2 pt-2 border-t border-slate-200">
                          <span className="text-[11px] font-bold text-slate-700 block">
                            {t('shopPortal.perColorImagesLabel')}
                          </span>
                          <div className="flex flex-wrap gap-2.5">
                            {colorVariants.map((cv, idx) => {
                              const hasCustomImg = Boolean(cv.imageUrl && cv.imageUrl.trim());
                              const displayImg = hasCustomImg ? cv.imageUrl : primaryProductImage || DEFAULT_SAMPLE_IMG;
                              return (
                                <div
                                  key={`${cv.colorHex}-${idx}`}
                                  className="w-24 bg-white rounded-xl border border-slate-200 p-2 flex flex-col items-center gap-1.5 relative"
                                >
                                  {colorVariants.length > 1 && (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setColorVariants((prev) => prev.filter((_, i) => i !== idx))
                                      }
                                      className="absolute -top-1.5 -right-1.5 w-5 h-5 rounded-full bg-white border border-slate-300 text-slate-500 hover:text-rose-600 hover:border-rose-300 flex items-center justify-center cursor-pointer shadow-2xs"
                                      title={t('shopPortal.productDelete')}
                                    >
                                      <X size={11} />
                                    </button>
                                  )}

                                  <label className="relative w-16 h-20 rounded-lg overflow-hidden border border-slate-200 cursor-pointer group">
                                    <img
                                      src={displayImg}
                                      alt={cv.colorName}
                                      className="w-full h-full object-cover group-hover:opacity-80 transition-opacity"
                                    />
                                    <span
                                      className={`absolute inset-x-0.5 bottom-0.5 py-0.5 rounded text-[8px] font-bold text-center ${
                                        hasCustomImg
                                          ? 'bg-emerald-600/90 text-white'
                                          : 'bg-black/65 text-white'
                                      }`}
                                    >
                                      {hasCustomImg
                                        ? t('shopPortal.customImageBadge')
                                        : t('shopPortal.sharedImageBadge')}
                                    </span>
                                    <input
                                      type="file"
                                      accept="image/*"
                                      onChange={(e) => handleVariantImageUpload(idx, e)}
                                      className="hidden"
                                    />
                                  </label>

                                  <div className="flex items-center gap-1 w-full justify-center">
                                    <span
                                      className="w-2.5 h-2.5 rounded-full border border-slate-300 shrink-0"
                                      style={{ backgroundColor: cv.colorHex }}
                                    />
                                    <span className="text-[10px] font-bold text-slate-800 truncate" title={cv.colorName}>
                                      {cv.colorName}
                                    </span>
                                  </div>

                                  {hasCustomImg && (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setColorVariants((prev) =>
                                          prev.map((item, i) => (i === idx ? { ...item, imageUrl: '' } : item))
                                        )
                                      }
                                      className="text-[9px] font-semibold text-slate-400 hover:text-slate-700 cursor-pointer"
                                    >
                                      {t('shopPortal.resetToMainImage')}
                                    </button>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      </div>

                      {/* Video URL or Local MP4/WebM Upload + Live Preview */}
                      <div className="p-4 rounded-2xl bg-slate-100/70 border border-slate-300 space-y-2.5">
                        <div className="flex items-center justify-between">
                          <label className="text-[11px] font-bold text-slate-900 flex items-center gap-1.5">
                            <Video size={14} className="text-blue-600" />
                            {t('shopPortalW2.videoSectionLabel')}
                          </label>
                          {newVideoUrl && (
                            <button
                              type="button"
                              onClick={() => {
                                setNewVideoUrl('');
                                setNewVideoFileName('');
                              }}
                              className="text-[10px] font-bold text-rose-600 hover:underline cursor-pointer"
                            >
                              {t('shopPortalW2.removeVideoBtn')}
                            </button>
                          )}
                        </div>
                        <div className="flex flex-col sm:flex-row gap-2">
                          <input
                            value={
                              newVideoUrl.startsWith('data:video')
                                ? t('shopPortalW2.uploadedVideoPrefix', { name: newVideoFileName })
                                : newVideoUrl
                            }
                            onChange={(e) => {
                              setNewVideoUrl(e.target.value);
                              setNewVideoFileName('');
                            }}
                            placeholder={t('shopPortalW2.videoPlaceholder')}
                            className="flex-1 px-3.5 py-2.5 rounded-xl border border-slate-400 bg-white text-xs text-slate-950 placeholder:text-slate-400 outline-none focus:border-slate-950"
                          />
                          <label className="px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer flex-shrink-0">
                            <Upload size={13} /> {t('shopPortalW2.chooseVideoBtn')}
                            <input
                              type="file"
                              accept="video/mp4,video/webm"
                              onChange={handleVideoFileUpload}
                              className="hidden"
                            />
                          </label>
                        </div>
                        {newVideoUrl && !newVideoUrl.includes('youtube.com') && !newVideoUrl.includes('youtu.be') && (
                          <video
                            src={newVideoUrl}
                            controls
                            playsInline
                            className="w-56 h-36 rounded-xl border border-slate-300 bg-black object-cover mt-2"
                          />
                        )}
                      </div>

                      <div>
                        <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                          <label className="text-[11px] font-bold text-slate-800">
                            {t('shopPortalW2.descLabel')}
                          </label>
                          <button
                            type="button"
                            disabled={isGeneratingDesc}
                            onClick={() => void handleSuggestDescription()}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-purple-50 hover:bg-purple-100 text-purple-700 border border-purple-300 text-[11px] font-bold cursor-pointer transition-colors disabled:opacity-60"
                          >
                            <Wand2 size={12} />
                            {isGeneratingDesc ? t('shopPortalW2.aiSuggestingBtn') : t('shopPortalW2.aiSuggestBtn')}
                          </button>
                        </div>
                        <textarea
                          rows={4}
                          value={newDescription}
                          onChange={(e) => setNewDescription(e.target.value)}
                          placeholder={t('shopPortalW2.descPlaceholder')}
                          className="w-full px-3.5 py-2.5 rounded-xl border border-slate-400 bg-white text-xs text-slate-950 placeholder:text-slate-400 outline-none leading-relaxed focus:border-slate-950 focus:ring-2 focus:ring-slate-900/10"
                        />
                      </div>

                      <div className="flex justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => setShowAddForm(false)}
                          className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-bold cursor-pointer"
                        >
                          {t('shopPortalW2.cancelBtn')}
                        </button>
                        <button
                          type="submit"
                          disabled={isCreating}
                          className="px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                        >
                          <CheckCircle2 size={14} /> {isCreating ? t('shopPortal.publishingBtn') : t('shopPortal.publishBtn')}
                        </button>
                      </div>
                    </form>
                  )}

                  {products.length === 0 ? (
                    <div className="bg-white rounded-3xl border border-slate-200 p-12 text-center text-xs text-slate-500">
                      {t('shopPortal.emptyProducts')}
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                      {products.map((p) => {
                        const uniqueColors = Array.from(
                          new Map(
                            (p.variants || [])
                              .filter((v) => v.color_name || v.color_hex)
                              .map((v) => [
                                `${(v.color_hex || '').toLowerCase()}|${(v.color_name || '').toLowerCase()}`,
                                {
                                  name: v.color_name || t('shopPortalW2.defaultColor'),
                                  hex: v.color_hex || '#CBD5E1',
                                },
                              ])
                          ).values()
                        );
                        const uniqueSizes = Array.from(
                          new Set((p.variants || []).map((v) => v.size_label).filter(Boolean))
                        );
                        return (
                        <div
                          key={p.id}
                          onClick={() => setEditingProduct(p)}
                          className={`bg-white rounded-2xl border p-4 flex flex-col justify-between gap-3 transition-all cursor-pointer hover:border-slate-400 hover:shadow-sm ${
                            p.is_hidden ? 'border-slate-200 opacity-60' : 'border-slate-200'
                          }`}
                        >
                          <div className="flex gap-3">
                            <div className="relative flex-shrink-0">
                              <img
                                src={p.image_url}
                                alt={p.name}
                                className="w-20 h-24 rounded-xl object-cover border border-slate-100"
                              />
                              {p.video_url && (
                                <span className="absolute bottom-1 left-1 px-1.5 py-0.5 rounded bg-black/80 text-white text-[9px] font-bold flex items-center gap-0.5">
                                  <Video size={9} /> Video
                                </span>
                              )}
                            </div>
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-1.5 mb-1">
                                {p.is_mall && (
                                  <span className="px-1.5 py-0.5 rounded bg-rose-600 text-white text-[9px] font-black uppercase">
                                    MALL
                                  </span>
                                )}
                                <span className="text-[10px] font-bold uppercase text-slate-400">{p.category}</span>
                              </div>
                              <h4 className="text-xs font-bold text-slate-950 line-clamp-2">{p.name}</h4>
                              <p className="text-xs font-mono font-black text-emerald-700 mt-1.5">
                                {formatCurrency(p.sale_price ?? p.price)}
                              </p>
                              <p className="text-[10px] text-slate-400 mt-0.5 font-mono tabular-nums">
                                ★ {(p.reviews_count || 0) > 0 ? Number(p.rating ?? 0).toFixed(1) : '0.0'} ({p.reviews_count || 0} {t('shopPortal.reviewsCountUnit')})
                              </p>
                            </div>
                          </div>

                          {(uniqueColors.length > 0 || uniqueSizes.length > 0) && (
                            <div className="space-y-1.5 pt-2 border-t border-slate-100">
                              {uniqueColors.length > 0 && (
                                <div className="flex flex-wrap items-center gap-1.5">
                                  {uniqueColors.map((col, ci) => (
                                    <span
                                      key={`${col.hex}-${ci}`}
                                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-slate-50 border border-slate-200 text-[10px] font-semibold text-slate-700"
                                    >
                                      <span
                                        className="w-2.5 h-2.5 rounded-full border border-slate-300 shrink-0"
                                        style={{ backgroundColor: col.hex }}
                                      />
                                      <span className="truncate max-w-[90px]">{col.name}</span>
                                    </span>
                                  ))}
                                </div>
                              )}
                              {uniqueSizes.length > 0 && (
                                <div className="flex flex-wrap items-center gap-1 text-[10px] font-mono text-slate-500">
                                  <span className="font-sans font-semibold text-slate-400">{t('shopPortalW2.sizeTagLabel')}</span>
                                  {uniqueSizes.map((sz) => (
                                    <span
                                      key={sz}
                                      className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 font-bold"
                                    >
                                      {sz}
                                    </span>
                                  ))}
                                </div>
                              )}
                            </div>
                          )}

                          <div
                            className="flex items-center justify-between pt-3 border-t border-slate-100 gap-2"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <button
                              type="button"
                              onClick={() => setEditingProduct(p)}
                              className="flex-1 py-1.5 rounded-lg bg-[#14171C] hover:bg-slate-800 text-white text-[11px] font-bold flex items-center justify-center gap-1 cursor-pointer"
                            >
                              <Pencil size={12} /> {t('shopPortal.productEdit')}
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                void copyProductShareLink(p, locale === 'en' ? 'en' : 'vi');
                                setCopiedProductId(p.id);
                                setTimeout(() => {
                                  setCopiedProductId((prev) => (prev === p.id ? null : prev));
                                }, 1800);
                              }}
                              className={`px-2.5 py-1.5 rounded-lg border text-[11px] font-bold flex items-center justify-center gap-1 cursor-pointer transition-colors ${
                                copiedProductId === p.id
                                  ? 'border-emerald-300 bg-emerald-50 text-emerald-700'
                                  : 'border-slate-200 hover:bg-slate-50 text-slate-700'
                              }`}
                              title={locale === 'en' ? 'Copy product link' : 'Sao chép link sản phẩm'}
                            >
                              {copiedProductId === p.id ? (
                                <Check size={12} className="text-emerald-600" />
                              ) : (
                                <Link2 size={12} />
                              )}
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleToggleHide(p)}
                              className="px-2.5 py-1.5 rounded-lg border border-slate-200 text-[11px] font-bold flex items-center justify-center gap-1 hover:bg-slate-50 cursor-pointer"
                            >
                              {p.is_hidden ? (
                                <>
                                  <Eye size={12} /> {t('shopPortal.productShow')}
                                </>
                              ) : (
                                <>
                                  <EyeOff size={12} /> {t('shopPortal.productHide')}
                                </>
                              )}
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleDeleteProduct(p)}
                              className="px-2.5 py-1.5 rounded-lg border border-rose-200 text-rose-600 text-[11px] font-bold flex items-center gap-1 hover:bg-rose-50 cursor-pointer"
                            >
                              <Trash2 size={12} />
                            </button>
                          </div>
                        </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              {/* TAB 3: CUSTOMER ORDERS & REVIEWS/REPLIES */}
              {activeTab === 'ORDERS' && (
                <div className="space-y-8">
                  {/* Orders Section */}
                  <div className="space-y-3">
                    <div>
                      <h2 className="text-lg font-black text-slate-950">{t('shopPortal.ordersTitle')}</h2>
                      <p className="text-xs text-slate-500">{t('shopPortal.ordersSubtitle')}</p>
                    </div>
                    {orders.length === 0 ? (
                      <div className="bg-white rounded-3xl border border-slate-200 p-10 text-center text-xs text-slate-500">
                        {t('shopPortal.emptyOrders')}
                      </div>
                    ) : (
                      <div className="space-y-3">
                        {orders.map((order) => (
                          <div key={order.id} className="bg-white rounded-2xl border border-slate-200 p-5 space-y-2.5">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div>
                                <span className="font-mono text-xs font-black text-slate-950">
                                  #{order.id}
                                </span>
                                <span className="ml-2 text-xs font-bold text-slate-700">
                                  {order.recipient?.full_name || order.customer_name}
                                </span>
                                {order.recipient?.phone && (
                                  <span className="ml-2 text-xs font-mono text-blue-700">{order.recipient.phone}</span>
                                )}
                              </div>
                              <div className="flex items-center gap-2 flex-wrap">
                                {order.status === 'pending' || order.status === 'confirmed' ? (
                                  <select
                                    value={order.status}
                                    onChange={(e) =>
                                      void handleUpdateOrderStatus(order.id, e.target.value as Order['status'])
                                    }
                                    aria-label={`Order ${order.id}`}
                                    className="px-2.5 py-1 rounded-full text-[11px] font-bold bg-blue-50 text-blue-800 border border-blue-200 cursor-pointer"
                                  >
                                    {order.status === 'pending' && (
                                      <>
                                        <option value="pending">{t('shopPortal.orderStatusPending')}</option>
                                        <option value="confirmed">{t('shopPortal.orderStatusConfirmed')}</option>
                                        <option value="cancelled">{t('shopPortal.orderStatusCancelled')}</option>
                                      </>
                                    )}
                                    {order.status === 'confirmed' && (
                                      <>
                                        <option value="confirmed">{t('shopPortal.orderStatusConfirmed')}</option>
                                        <option value="shipping">{t('shopPortal.orderStatusShipping')}</option>
                                        <option value="cancelled">{t('shopPortal.orderStatusCancelled')}</option>
                                      </>
                                    )}
                                  </select>
                                ) : order.status === 'shipping' ? (
                                  <span className="px-2.5 py-1 rounded-full text-[11px] font-bold bg-blue-50 text-blue-800 border border-blue-200">
                                    {order.buyer_confirmed_at
                                      ? locale === 'en'
                                        ? 'Buyer received · Awaiting Admin'
                                        : '✓ Khách đã nhận · Chờ Sàn duyệt'
                                      : `${t('shopPortal.orderStatusShipping')} · ${locale === 'en' ? 'Awaiting buyer confirm' : 'Chờ khách nhận hàng'}`}
                                  </span>
                                ) : order.status === 'completed' ? (
                                  <span className="px-2.5 py-1 rounded-full text-[11px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                                    {t('shopPortal.orderStatusCompleted')}
                                  </span>
                                ) : (
                                  <span className="px-2.5 py-1 rounded-full text-[11px] font-bold bg-rose-50 text-rose-700 border border-rose-200">
                                    {t('shopPortal.orderStatusCancelled')}
                                  </span>
                                )}
                                <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                                  order.payment_status === 'refunded' || order.return_status === 'REFUNDED'
                                    ? 'bg-teal-50 text-teal-800 border border-teal-200'
                                    : order.payment_status === 'paid'
                                      ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                      : 'bg-amber-50 text-amber-700 border border-amber-200'
                                }`}>
                                  {order.payment_status === 'refunded' || order.return_status === 'REFUNDED'
                                    ? (locale === 'en' ? 'Refunded' : '✓ Đã hoàn tiền')
                                    : order.payment_status === 'paid'
                                      ? t('shopPortal.paidBadge')
                                      : t('shopPortal.unpaidBadge')}
                                </span>
                                <span className="text-xs font-mono font-black text-emerald-700">
                                  {formatCurrency(order.total_amount)}
                                </span>
                                {!(order.payment_status === 'refunded' || order.return_status === 'REFUNDED') &&
                                  (order.return_status === 'SHOP_APPROVED' ||
                                    order.payment_status === 'refund_pending' ||
                                    (order.status === 'cancelled' && order.payment_status === 'paid')) && (
                                  <button
                                    type="button"
                                    onClick={() => setRefundBankOrderId(order.id)}
                                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold bg-slate-100 hover:bg-blue-50 text-slate-700 hover:text-blue-800 border border-slate-200 hover:border-blue-200 transition cursor-pointer"
                                  >
                                    <CreditCard size={12} />
                                    <span>STK hoàn tiền</span>
                                  </button>
                                )}
                              </div>
                            </div>
                            {order.tracking_code && (
                              <p className="text-[11px] font-mono font-bold text-indigo-700 bg-indigo-50 border border-indigo-200 px-3 py-1 rounded-lg w-fit">
                                {order.shipping_carrier ? `${order.shipping_carrier} · ` : ''}
                                {locale === 'en' ? 'Tracking:' : 'Mã vận đơn:'} {order.tracking_code}
                              </p>
                            )}
                            {order.return_status === 'REQUESTED' && (
                              <div className="p-3 rounded-xl bg-amber-50 border border-amber-300 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                                <div className="text-xs text-amber-950">
                                  <div className="font-black">⚠ Khách hàng yêu cầu hoàn hàng / hoàn tiền</div>
                                  {order.return_reason && (
                                    <p className="text-[11px] text-amber-900 mt-0.5">Lý do: {order.return_reason}</p>
                                  )}
                                </div>
                                <div className="flex items-center gap-2 shrink-0">
                                  <button
                                    type="button"
                                    onClick={() => void handleReviewOrderReturn(order.id, 'APPROVE')}
                                    className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold cursor-pointer"
                                  >
                                    ✓ Đồng ý hoàn hàng
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => void handleReviewOrderReturn(order.id, 'REJECT')}
                                    className="px-3 py-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 text-[11px] font-bold cursor-pointer"
                                  >
                                    Từ chối
                                  </button>
                                </div>
                              </div>
                            )}
                            {order.return_status === 'SHOP_APPROVED' && (
                              <p className="text-[11px] font-bold text-blue-800 bg-blue-50 border border-blue-200 px-3 py-1.5 rounded-lg">
                                {locale === 'en'
                                  ? '✓ Return approved — Awaiting FitVision 3D refund to customer bank account.'
                                  : '✓ Gian hàng đã đồng ý hoàn hàng — Đang chờ hệ thống FitVision 3D hoàn tiền về tài khoản khách hàng.'}
                              </p>
                            )}
                            {(order.payment_status === 'refunded' || order.return_status === 'REFUNDED') && (
                              <p className="text-[11px] font-bold text-teal-800 bg-teal-50 border border-teal-200 px-3 py-1.5 rounded-lg">
                                {locale === 'en'
                                  ? '✓ FitVision 3D has refunded the customer — Transaction finalized.'
                                  : '✓ Hệ thống FitVision 3D đã hoàn tiền về tài khoản khách hàng — Giao dịch hoàn tất.'}
                              </p>
                            )}
                            {Array.isArray(order.items) && order.items.length > 0 && (
                              <div className="space-y-2 rounded-xl bg-slate-50/80 border border-slate-200/80 p-3">
                                <p className="text-[10px] font-black uppercase tracking-wider text-slate-500">
                                  {locale === 'en'
                                    ? `Ordered Items (${order.items.reduce((s, it) => s + Math.max(1, Number(it.quantity || 1)), 0)})`
                                    : `Sản phẩm trong đơn (${order.items.reduce((s, it) => s + Math.max(1, Number(it.quantity || 1)), 0)} SP)`}
                                </p>
                                <div className="space-y-2">
                                  {order.items.map((item, idx) => {
                                    const matchedProd = products.find((p) => p.id === item.product?.id);
                                    const thumbUrl = item.product?.image_url || matchedProd?.image_url || '';
                                    const unitPrice = Number(
                                      item.product?.sale_price && item.product.sale_price > 0
                                        ? item.product.sale_price
                                        : item.product?.price || 0
                                    );
                                    const qty = Math.max(1, Number(item.quantity || 1));
                                    return (
                                      <div
                                        key={item.id || `${order.id}-item-${idx}`}
                                        className="flex items-center justify-between gap-3 bg-white rounded-lg border border-slate-100 px-2.5 py-2"
                                      >
                                        <div className="flex items-center gap-2.5 min-w-0">
                                          {thumbUrl ? (
                                            <img
                                              src={thumbUrl}
                                              alt={item.product?.name || 'Product'}
                                              className="w-11 h-11 rounded-lg object-cover border border-slate-200 shrink-0 bg-slate-100"
                                            />
                                          ) : (
                                            <div className="w-11 h-11 rounded-lg border border-slate-200 bg-slate-100 text-slate-400 flex items-center justify-center shrink-0">
                                              <Package size={16} />
                                            </div>
                                          )}
                                          <div className="min-w-0">
                                            <p className="text-xs font-bold text-slate-900 truncate">
                                              {item.product?.name || matchedProd?.name || (locale === 'en' ? 'Product' : 'Sản phẩm')}
                                            </p>
                                            <p className="text-[11px] text-slate-500 mt-0.5 flex flex-wrap items-center gap-1.5">
                                              <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 font-mono font-bold text-[10px]">
                                                Size {item.variant?.size_label || 'STD'}
                                              </span>
                                              {item.variant?.color_name && (
                                                <span>· {item.variant.color_name}</span>
                                              )}
                                              <span className="font-mono font-bold text-slate-800">× {qty}</span>
                                            </p>
                                          </div>
                                        </div>
                                        {unitPrice > 0 && (
                                          <span className="text-xs font-mono font-bold text-slate-800 shrink-0 tabular-nums">
                                            {formatCurrency(unitPrice * qty)}
                                          </span>
                                        )}
                                      </div>
                                    );
                                  })}
                                </div>
                              </div>
                            )}
                            <p className="text-xs text-slate-500">
                              {t('shopPortal.shippingAddressLabel')} {order.recipient?.address}
                              {order.recipient?.city ? `, ${order.recipient.city}` : ''}
                            </p>
                            {order.recipient?.note && (
                              <p className="text-[11px] text-amber-800 bg-amber-50 px-3 py-1.5 rounded-lg">
                                {t('shopPortal.customerNoteLabel')} {order.recipient.note}
                              </p>
                            )}
                            {order.measurement_snapshot && (
                              <div className="bg-blue-50/70 border border-blue-200 rounded-xl p-3 space-y-1.5">
                                <div className="flex items-center justify-between text-[11px] font-black text-blue-900 uppercase">
                                  <span>📏 {t('shopPortal.attached3dMeasurements')}</span>
                                  <span className="font-mono font-semibold text-blue-700">
                                    {order.measurement_snapshot.stature_cm}cm · {order.measurement_snapshot.weight_kg}kg
                                  </span>
                                </div>
                                <div className="grid grid-cols-3 sm:grid-cols-6 gap-1.5 text-[11px] font-mono text-slate-800">
                                  <span>{t('shopPortal.chestShort')}: <b>{order.measurement_snapshot.chest_circ_cm}</b></span>
                                  <span>{t('shopPortal.waistShort')}: <b>{order.measurement_snapshot.waist_circ_cm}</b></span>
                                  <span>{t('shopPortal.hipShort')}: <b>{order.measurement_snapshot.hip_circ_cm}</b></span>
                                  {order.measurement_snapshot.shoulder_breadth_cm != null && (
                                    <span>{t('shopPortal.shoulderShort')}: <b>{order.measurement_snapshot.shoulder_breadth_cm}</b></span>
                                  )}
                                  {order.measurement_snapshot.arm_length_cm != null && (
                                    <span>{t('shopPortal.armShort')}: <b>{order.measurement_snapshot.arm_length_cm}</b></span>
                                  )}
                                  {order.measurement_snapshot.inseam_cm != null && (
                                    <span>{t('shopPortal.inseamShort')}: <b>{order.measurement_snapshot.inseam_cm}</b></span>
                                  )}
                                </div>
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Customer Reviews & Shop Reply Section */}
                  <div className="space-y-3">
                    <div>
                      <h3 className="text-base font-black text-slate-950 flex items-center gap-2">
                        <MessageSquare size={17} className="text-blue-600" />
                        {t('shopPortal.reviewsTitle')} ({reviews.length})
                      </h3>
                      <p className="text-xs text-slate-500">{t('shopPortal.ordersSubtitle')}</p>
                    </div>
                    {reviews.length === 0 ? (
                      <div className="bg-white rounded-3xl border border-slate-200 p-10 text-center text-xs text-slate-500">
                        {t('shopPortal.emptyReviews')}
                      </div>
                    ) : (
                      <div className="space-y-3">
                        {reviews.map((rev) => (
                          <div key={rev.id} className="bg-white rounded-2xl border border-slate-200 p-4 space-y-2.5">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex items-center gap-2">
                                <span className="text-xs font-black text-slate-950">{rev.user_name}</span>
                                <span className="flex items-center gap-0.5 text-amber-500 text-xs font-bold">
                                  <Star size={12} fill="currentColor" /> {rev.rating}.0
                                </span>
                                {rev.product_name && (
                                  <span className="text-[10px] font-semibold px-2 py-0.5 rounded bg-slate-100 text-slate-600">
                                    {rev.product_name}
                                  </span>
                                )}
                              </div>
                              <span className="text-[10px] text-slate-400">
                                {new Date(rev.created_at).toLocaleString('vi-VN')}
                              </span>
                            </div>

                            <p className="text-xs text-slate-700">{rev.comment}</p>

                            {rev.shop_reply ? (
                              <div className="p-3 rounded-xl bg-blue-50/70 border border-blue-100 text-xs text-slate-800">
                                <span className="font-bold text-blue-700">{t('shopPortal.shopReplyLabel')} </span>
                                {rev.shop_reply}
                              </div>
                            ) : replyingReviewId === rev.id ? (
                              <div className="space-y-2 pt-1">
                                <div className="flex gap-2">
                                  <input
                                    value={replyDraft}
                                    onChange={(e) => setReplyDraft(e.target.value)}
                                    placeholder={t('shopPortal.replyPlaceholder')}
                                    className="flex-1 px-3 py-2 rounded-xl border border-slate-200 text-xs outline-none focus:border-slate-900"
                                  />
                                  <button
                                    type="button"
                                    disabled={isSendingReply}
                                    onClick={() => void handleSendReply(rev.id)}
                                    className="px-3.5 py-2 rounded-xl bg-[#14171C] hover:bg-blue-600 text-white text-xs font-bold flex items-center gap-1 cursor-pointer"
                                  >
                                    <Send size={12} /> {t('shopPortal.replySend')}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setReplyingReviewId(null);
                                      setReplyDraft('');
                                    }}
                                    className="px-3 py-2 rounded-xl border border-slate-200 text-xs font-bold cursor-pointer"
                                  >
                                    {t('shopPortal.replyCancel')}
                                  </button>
                                </div>
                                {shop?.quick_reply_template && (
                                  <button
                                    type="button"
                                    onClick={() => setReplyDraft(shop.quick_reply_template || '')}
                                    className="text-[11px] font-bold text-amber-700 hover:text-amber-900 bg-amber-50 border border-amber-200 px-2.5 py-1 rounded-lg inline-flex items-center gap-1 cursor-pointer"
                                  >
                                    <Sparkles size={11} /> {t('shopPortal.insertQuickReply')}
                                  </button>
                                )}
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => {
                                  setReplyingReviewId(rev.id);
                                  setReplyDraft('');
                                }}
                                className="text-[11px] font-bold text-blue-600 hover:underline cursor-pointer"
                              >
                                {t('shopPortal.replyAction')}
                              </button>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* TAB 3B: PAYPAL PAYOUTS & REVENUE LEDGER */}
              {activeTab === 'PAYOUTS' && (
                <div className="space-y-6">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                      <h2 className="text-lg font-black text-slate-950">{t('shopPayPalW2.tabTitle')}</h2>
                      <p className="text-xs text-slate-500 mt-0.5">
                        {t('shopPayPalW2.tabSubtitle')}
                      </p>
                    </div>
                  </div>

                  {/* PayPal Payout Email Binding Box */}
                  <form
                    onSubmit={handleSavePayPalEmail}
                    className="bg-white rounded-3xl border border-slate-200 p-5 space-y-3 shadow-2xs"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h3 className="text-sm font-black text-slate-950 flex items-center gap-1.5">
                          <Wallet size={16} className="text-blue-600" /> {t('shopPayPalW2.bindingTitle')}
                        </h3>
                        <p className="text-[11px] text-slate-500 mt-0.5">
                          {t('shopPayPalW2.bindingDesc')}
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          disabled={isVerifyingPaypalWallet}
                          onClick={() => void handleVerifyShopPayPalWallet()}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10.5px] font-bold bg-blue-50 hover:bg-blue-100 text-[#003087] border border-blue-200 cursor-pointer disabled:opacity-50 transition"
                        >
                          {isVerifyingPaypalWallet ? <Loader2 size={11} className="animate-spin" /> : <CheckCircle2 size={11} />}
                          <span>{locale === 'en' ? 'Verify PayPal Wallet' : 'Kiểm tra ví PayPal'}</span>
                        </button>
                        <span
                          className={`px-2.5 py-1 rounded-full text-[10px] font-bold border ${
                            shop?.paypal_payout_email
                              ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                              : 'bg-amber-50 text-amber-800 border-amber-200'
                          }`}
                        >
                          {shop?.paypal_payout_email ? t('shopPayPalW2.linkedCheckBadge') : t('shopPayPalW2.unlinkedPendingBadge')}
                        </span>
                      </div>
                    </div>

                    {paypalWalletCheck && (
                      <div
                        className={`p-3 rounded-xl border text-xs font-medium ${
                          paypalWalletCheck.severity === 'ok'
                            ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                            : paypalWalletCheck.severity === 'warning'
                              ? 'bg-amber-50 border-amber-200 text-amber-900'
                              : 'bg-rose-50 border-rose-200 text-rose-800'
                        }`}
                      >
                        <span className="font-bold mr-1.5">
                          [{paypalWalletCheck.mode.toUpperCase()}] {paypalWalletCheck.email || '(Trống)'}:
                        </span>
                        {locale === 'en' ? paypalWalletCheck.reasonEn : paypalWalletCheck.reasonVi}
                      </div>
                    )}

                    <div className="grid grid-cols-1 xl:grid-cols-12 gap-2.5">
                      <input
                        type="email"
                        required
                        value={profilePaypalEmail}
                        onChange={(e) => setProfilePaypalEmail(e.target.value)}
                        placeholder={t('shopPayPalW2.emailPlaceholderLong')}
                        className="xl:col-span-5 min-w-0 px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white text-xs font-mono outline-none focus:border-blue-600"
                      />
                      {isGoogleShopOwner ? (
                        <div className="xl:col-span-4 flex items-center gap-2 min-w-0">
                          <input
                            type="text"
                            inputMode="numeric"
                            maxLength={6}
                            required
                            value={paypalOtpCode}
                            onChange={(e) => setPaypalOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                            placeholder={t('shopPayPalW2.otpPlaceholderShort')}
                            className="flex-1 min-w-0 px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white text-xs font-mono outline-none focus:border-blue-600"
                          />
                          <button
                            type="button"
                            disabled={isSendingPaypalOtp}
                            onClick={() => void handleRequestPayPalOtp()}
                            className="shrink-0 px-3 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 border border-slate-300 text-slate-900 text-xs font-bold whitespace-nowrap cursor-pointer disabled:opacity-60"
                          >
                            {isSendingPaypalOtp ? t('shopPayPalW2.sendingOtp') : t('shopPayPalW2.sendOtpBtn')}
                          </button>
                        </div>
                      ) : (
                        <input
                          type="password"
                          required
                          value={paypalCurrentPassword}
                          onChange={(e) => setPaypalCurrentPassword(e.target.value)}
                          placeholder={t('shopPayPalW2.passwordPlaceholderShort')}
                          className="xl:col-span-4 min-w-0 px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white text-xs outline-none focus:border-blue-600"
                        />
                      )}
                      <button
                        type="submit"
                        disabled={isSavingPaypalEmail}
                        className="xl:col-span-3 px-4 py-2.5 rounded-xl bg-[#003087] hover:bg-[#002366] text-white text-xs font-bold flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-60"
                      >
                        <Save size={14} className="shrink-0" /> {isSavingPaypalEmail ? t('shopPayPalW2.savingBtn') : t('shopPayPalW2.saveBtn')}
                      </button>
                    </div>
                    {isGoogleShopOwner && paypalOtpHint && (
                      <p className="text-[11px] font-semibold text-blue-700 bg-blue-50 border border-blue-200 rounded-xl px-3 py-2">
                        {paypalOtpHint}
                      </p>
                    )}
                  </form>

                  {/* 4 Financial KPIs */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
                    <div className="bg-white p-5 rounded-2xl border border-emerald-200 shadow-2xs min-w-0 overflow-hidden">
                      <p className="text-[11px] font-bold uppercase text-slate-400">{t('shopPayPalW2.kpiReadyTitle')}</p>
                      <p className="text-xl font-black text-emerald-700 mt-2 font-mono tabular-nums break-words">
                        {formatCurrency(payoutData?.summary?.readyVnd || 0)}
                      </p>
                      <p className="text-[11px] font-mono text-emerald-600 mt-1">
                        ≈ ${(payoutData?.summary?.readyUsd || 0).toFixed(2)} USD
                      </p>
                    </div>
                    <div className="bg-white p-5 rounded-2xl border border-amber-200 shadow-2xs min-w-0 overflow-hidden">
                      <p className="text-[11px] font-bold uppercase text-slate-400">{t('shopPayPalW2.kpiEscrowTitle')}</p>
                      <p className="text-xl font-black text-amber-700 mt-2 font-mono tabular-nums break-words">
                        {formatCurrency(payoutData?.summary?.escrowHoldVnd || 0)}
                      </p>
                      <p className="text-[11px] text-slate-500 mt-1">
                        {t('shopPayPalW2.kpiEscrowSub', { days: payoutData?.policy?.holdDays ?? 0 })}
                      </p>
                    </div>
                    <div className="bg-white p-5 rounded-2xl border border-blue-200 shadow-2xs min-w-0 overflow-hidden">
                      <p className="text-[11px] font-bold uppercase text-slate-400">{t('shopPayPalW2.kpiPaidOutTitle')}</p>
                      <p className="text-xl font-black text-blue-700 mt-2 font-mono tabular-nums break-words">
                        {formatCurrency(payoutData?.summary?.paidOutVnd || 0)}
                      </p>
                      <p className="text-[11px] text-slate-500 mt-1">{t('shopPayPalW2.kpiPaidOutSub')}</p>
                      {(payoutData?.summary?.processingVnd || 0) > 0 && (
                        <p className="text-[10.5px] font-mono font-bold text-amber-700 mt-1">
                          {locale === 'vi' ? 'Đang chuyển PayPal: ' : 'Processing via PayPal: '}
                          {formatCurrency(payoutData?.summary?.processingVnd || 0)}
                        </p>
                      )}
                    </div>
                    <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-2xs min-w-0 overflow-hidden">
                      <p className="text-[11px] font-bold uppercase text-slate-400">{t('shopPayPalW2.kpiFeesTitle')}</p>
                      <p className="text-xl font-black text-slate-800 mt-2 font-mono tabular-nums break-words">
                        {formatCurrency(
                          (payoutData?.summary?.totalPlatformFeeVnd || 0) +
                            (payoutData?.summary?.totalPaypalFeeVnd || 0)
                        )}
                      </p>
                      <p className="text-[11px] text-slate-500 mt-1">
                        {t('shopPayPalW2.kpiFeesSub', {
                          pct: Math.round((payoutData?.policy?.platformFeeRate ?? 0.05) * 100),
                        })}
                      </p>
                    </div>
                  </div>

                  {/* Policy Explanation Box */}
                  <div className="p-4 rounded-2xl bg-slate-900 text-slate-100 text-xs flex flex-wrap items-center justify-between gap-3">
                    <div className="space-y-1">
                      <div className="font-black text-amber-300">
                        {t('shopPayPalW2.policyRuleHeader', {
                          pct: Math.round((payoutData?.policy?.platformFeeRate ?? 0.05) * 100),
                          rate: (payoutData?.policy?.exchangeRateVnd ?? 25400).toLocaleString('vi-VN'),
                        })}
                      </div>
                      <p className="text-[11px] text-slate-300">
                        {t('shopPayPalW2.policyRuleBody', { days: payoutData?.policy?.holdDays ?? 0 })}
                      </p>
                      <div className="mt-2 pt-2 border-t border-white/15 text-[11px] font-mono text-emerald-300">
                        {locale === 'vi'
                          ? `Công thức: Thực nhận Shop (Net) = Giá trị đơn (Gross) − Phí sàn (${Math.round((payoutData?.policy?.platformFeeRate ?? 0.05) * 100)}%) − Phí cổng PayPal (PayPal thu trực tiếp)`
                          : `Formula: Shop Net = Order Gross − Platform Fee (${Math.round((payoutData?.policy?.platformFeeRate ?? 0.05) * 100)}%) − PayPal Gateway Fee (charged by PayPal)`}
                      </div>
                    </div>
                  </div>

                  {/* Itemized Order Revenue Ledger */}
                  <div className="bg-white rounded-3xl border border-slate-200 overflow-hidden shadow-2xs">
                    <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
                      <h3 className="text-sm font-black text-slate-950">
                        {t('shopPayPalW2.ledgerTitle', { count: payoutData?.orderLedgers?.length || 0 })}
                      </h3>
                      <span className="text-[11px] text-slate-500">{t('shopPayPalW2.ledgerSubtitle')}</span>
                    </div>
                    <div className="overflow-x-auto">
                      <table className="w-full min-w-[780px] text-left text-xs">
                        <thead className="bg-slate-50 text-slate-500 uppercase text-[10px] font-bold border-b border-slate-200">
                          <tr>
                            <th className="py-3 px-4">{t('shopPayPalW2.colOrderProduct')}</th>
                            <th className="py-3 px-4">{t('shopPayPalW2.colGross')}</th>
                            <th className="py-3 px-4">{t('shopPayPalW2.colPlatformFee')}</th>
                            <th className="py-3 px-4">{t('shopPayPalW2.colPaypalFee')}</th>
                            <th className="py-3 px-4">{t('shopPayPalW2.colNetPayout')}</th>
                            <th className="py-3 px-4">{t('shopPayPalW2.colEligibility')}</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {!payoutData?.orderLedgers?.length ? (
                            <tr>
                              <td colSpan={6} className="py-8 text-center text-slate-500">
                                {t('shopPayPalW2.emptyLedger')}
                              </td>
                            </tr>
                          ) : (
                            payoutData.orderLedgers.map((item) => (
                              <tr key={item.orderId} className="hover:bg-slate-50/70">
                                <td className="py-3 px-4">
                                  <div className="font-mono font-bold text-blue-700">{item.orderId}</div>
                                  <div className="text-[11px] text-slate-600">
                                    {item.itemsSummary.map((it) => `${it.name} (${it.size} ×${it.qty})`).join(', ')}
                                  </div>
                                  <div className="text-[10px] text-slate-400">
                                    {t('shopPayPalW2.orderStatusMeta', {
                                      orderStatus: item.orderStatus,
                                      payoutStatus: item.payoutStatus,
                                    })}
                                  </div>
                                </td>
                                <td className="py-3 px-4 font-mono font-bold text-slate-900 whitespace-nowrap">
                                  {formatCurrency(item.grossVnd)}
                                  <div className="text-[10px] text-slate-500">${item.grossUsd.toFixed(2)}</div>
                                </td>
                                <td className="py-3 px-4 font-mono text-rose-700 whitespace-nowrap">
                                  -{formatCurrency(item.platformFeeVnd)}
                                </td>
                                <td className="py-3 px-4 font-mono text-rose-600 whitespace-nowrap">
                                  -{formatCurrency(item.paypalFeeVnd)}
                                </td>
                                <td className="py-3 px-4 font-mono font-black text-emerald-700 whitespace-nowrap">
                                  {formatCurrency(item.netPayoutVnd)}
                                  <div className="text-[10px] text-emerald-600">${item.netPayoutUsd.toFixed(2)}</div>
                                </td>
                                <td className="py-3 px-4 whitespace-nowrap">
                                  {item.payoutStatus === 'PAID_OUT' ? (
                                    <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-blue-100 text-blue-800 text-[10px] font-bold whitespace-nowrap">
                                      {t('shopPayPalW2.statusPaidOut')}
                                    </span>
                                  ) : item.payoutStatus === 'PROCESSING' ? (
                                    <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[10px] font-bold whitespace-nowrap">
                                      ⏳ {t('shopPayPalW2.statusProcessing', 'Đang xử lý PayPal')}
                                    </span>
                                  ) : item.eligibleForPayout ? (
                                    <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[10px] font-bold whitespace-nowrap">
                                      {t('shopPayPalW2.statusEligible')}
                                    </span>
                                  ) : (
                                    <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200 text-[10px] font-semibold whitespace-nowrap">
                                      {item.ineligibleReason || t('shopPayPalW2.statusIneligible')}
                                    </span>
                                  )}
                                </td>
                              </tr>
                            ))
                          )}
                        </tbody>
                      </table>
                    </div>
                  </div>

                  {/* Payout Batch History */}
                  <div className="bg-white rounded-3xl border border-slate-200 overflow-hidden shadow-2xs">
                    <div className="px-5 py-4 border-b border-slate-100">
                      <h3 className="text-sm font-black text-slate-950">
                        {t('shopPayPalW2.batchHistoryTitle', { count: payoutData?.payoutBatches?.length || 0 })}
                      </h3>
                    </div>
                    <div className="divide-y divide-slate-100">
                      {!payoutData?.payoutBatches?.length ? (
                        <div className="p-6 text-center text-xs text-slate-500">
                          {t('shopPayPalW2.emptyBatches')}
                        </div>
                      ) : (
                        payoutData.payoutBatches.map((batch) => {
                          const batchCls =
                            batch.status === 'SUCCESS'
                              ? 'bg-emerald-100 text-emerald-800'
                              : batch.status === 'FAILED'
                                ? 'bg-rose-100 text-rose-800'
                                : 'bg-amber-100 text-amber-800';
                          return (
                            <div key={batch.id} className="p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
                              <div>
                                <div className="font-mono font-bold text-slate-900">
                                  {t('shopPayPalW2.batchIdLine', {
                                    id: batch.id,
                                    batchId: batch.paypal_payout_batch_id || 'N/A',
                                  })}
                                </div>
                                <div className="text-[11px] text-slate-500">
                                  {t('shopPayPalW2.sentToPrefix')} <b className="font-mono">{batch.recipient_paypal_email}</b> ·{' '}
                                  {new Date(batch.created_at).toLocaleString('vi-VN')}
                                </div>
                                {batch.status === 'FAILED' && batch.note && (
                                  <div className="text-[11px] text-rose-700 font-semibold mt-1">
                                    {t('shopPayPalW2.batchFailedNote', { note: batch.note })}
                                  </div>
                                )}
                              </div>
                              <div className="text-right">
                                <div className="font-mono font-black text-emerald-700">
                                  +{formatCurrency(batch.net_payout_vnd)} (${Number(batch.net_payout_usd || 0).toFixed(2)} USD)
                                </div>
                                <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${batchCls}`}>
                                  {batch.status}
                                </span>
                              </div>
                            </div>
                          );
                        })
                      )}
                    </div>
                  </div>
                </div>
              )}

              {/* TAB 3C: SHOP VOUCHERS (REQUEST ADMIN APPROVAL) */}
              {activeTab === 'VOUCHERS' && shop && (
                <ShopVouchersTab
                  shopName={shop.shop_name}
                  onNotify={(type, text) => {
                    showGlobalToast({
                      type,
                      title: type === 'error' ? (locale === 'en' ? 'Voucher Error' : 'Lỗi Voucher') : (locale === 'en' ? 'Shop Voucher' : 'Voucher Gian Hàng'),
                      message: text,
                    });
                  }}
                />
              )}

              {/* TAB 4: BUILT-IN LIGHT ATELIER 3D SIZE SPEC MATRIX (NO EXTERNAL REDIRECTS) */}
              {activeTab === 'SIZE_CHART' && (
                <div className="space-y-5">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                      <h2 className="text-lg font-black text-slate-950">{t('shopPortal.sizeChartTitle')}</h2>
                      <p className="text-xs text-slate-500 mt-0.5">{t('shopPortal.sizeChartSubtitle')}</p>
                    </div>
                    <button
                      type="button"
                      onClick={handleSaveSizeSpecs}
                      className="px-4 py-2.5 rounded-xl bg-[#14171C] hover:bg-blue-600 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer self-start"
                    >
                      <Save size={14} /> {t('shopPortal.saveSizeChart')}
                    </button>
                  </div>

                  {/* Explanation Banner */}
                  <div className="bg-blue-50/80 border border-blue-200 rounded-2xl p-4 text-xs text-slate-700 leading-relaxed space-y-1">
                    <div>
                      <b className="text-blue-900">{t('shopPortal.sizeExplainTitle')}</b>{' '}
                      {t('shopPortal.sizeExplainDesc')}
                    </div>
                    <p className="text-[11px] font-semibold text-emerald-800">
                      {locale === 'en'
                        ? '✓ Live sync: Saving updates all 6 sizes (XS → XXL) and immediately publishes these specs to every product of your shop on the storefront.'
                        : '✓ Đồng bộ công khai: Khi bấm Lưu, đủ 6 cỡ (XS → XXL) sẽ được cập nhật và đồng bộ ngay lập tức vào bảng thông số size của toàn bộ sản phẩm đang mở bán cho khách hàng xem.'}
                    </p>
                  </div>

                  <div className="bg-white rounded-3xl border border-slate-200 p-5 space-y-4 shadow-2xs">
                    <div className="flex flex-wrap items-center gap-2">
                      {(
                        [
                          { id: 'shirt', label: t('shopPortal.sizeCatShirt') },
                          { id: 'polo', label: t('shopPortal.sizeCatPolo') },
                          { id: 'pants', label: t('shopPortal.sizeCatPants') },
                          { id: 'dress', label: t('shopPortal.sizeCatDress') },
                        ] as { id: GarmentCategoryKey; label: string }[]
                      ).map((cat) => (
                        <button
                          key={cat.id}
                          type="button"
                          onClick={() => setSelectedSizeCategory(cat.id)}
                          className={`px-4 py-2 rounded-xl text-xs font-bold cursor-pointer transition-all ${
                            selectedSizeCategory === cat.id
                              ? 'bg-[#14171C] text-white'
                              : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                          }`}
                        >
                          {cat.label}
                        </button>
                      ))}
                    </div>

                    <div className="overflow-x-auto">
                      <table className="w-full text-left border-collapse text-xs">
                        <thead>
                          <tr className="border-b border-slate-200 text-[11px] font-bold uppercase text-slate-500">
                            <th className="py-3 px-3">{t('shopPortal.colSize')}</th>
                            {selectedSizeCategory !== 'pants' && (
                              <>
                                <th className="py-3 px-3">{t('shopPortal.colChestMin')}</th>
                                <th className="py-3 px-3">{t('shopPortal.colChestMax')}</th>
                                <th className="py-3 px-3">{t('shopPortal.colShoulder')}</th>
                              </>
                            )}
                            <th className="py-3 px-3">{t('shopPortal.colWaistMin')}</th>
                            <th className="py-3 px-3">{t('shopPortal.colWaistMax')}</th>
                            <th className="py-3 px-3">{t('shopPortal.colHipMax')}</th>
                            <th className="py-3 px-3">{t('shopPortal.colLength')}</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {sizeSpecs[selectedSizeCategory].map((row) => (
                            <tr key={row.size} className="hover:bg-slate-50/70">
                              <td className="py-2.5 px-3 font-black text-slate-950">{row.size}</td>
                              {selectedSizeCategory !== 'pants' && (
                                <>
                                  <td className="py-2 px-3">
                                    <input
                                      type="number"
                                      value={row.chest_min}
                                      onChange={(e) => handleSizeCellChange(row.size, 'chest_min', Number(e.target.value))}
                                      className="w-20 px-2.5 py-1.5 rounded-lg border border-slate-200 font-mono text-xs"
                                    />
                                  </td>
                                  <td className="py-2 px-3">
                                    <input
                                      type="number"
                                      value={row.chest_max}
                                      onChange={(e) => handleSizeCellChange(row.size, 'chest_max', Number(e.target.value))}
                                      className="w-20 px-2.5 py-1.5 rounded-lg border border-slate-200 font-mono text-xs"
                                    />
                                  </td>
                                  <td className="py-2 px-3">
                                    <input
                                      type="number"
                                      value={row.shoulder}
                                      onChange={(e) => handleSizeCellChange(row.size, 'shoulder', Number(e.target.value))}
                                      className="w-20 px-2.5 py-1.5 rounded-lg border border-slate-200 font-mono text-xs"
                                    />
                                  </td>
                                </>
                              )}
                              <td className="py-2 px-3">
                                <input
                                  type="number"
                                  value={row.waist_min}
                                  onChange={(e) => handleSizeCellChange(row.size, 'waist_min', Number(e.target.value))}
                                  className="w-20 px-2.5 py-1.5 rounded-lg border border-slate-200 font-mono text-xs"
                                />
                              </td>
                              <td className="py-2 px-3">
                                <input
                                  type="number"
                                  value={row.waist_max}
                                  onChange={(e) => handleSizeCellChange(row.size, 'waist_max', Number(e.target.value))}
                                  className="w-20 px-2.5 py-1.5 rounded-lg border border-slate-200 font-mono text-xs"
                                />
                              </td>
                              <td className="py-2 px-3">
                                <input
                                  type="number"
                                  value={row.hip_max}
                                  onChange={(e) => handleSizeCellChange(row.size, 'hip_max', Number(e.target.value))}
                                  className="w-20 px-2.5 py-1.5 rounded-lg border border-slate-200 font-mono text-xs"
                                />
                              </td>
                              <td className="py-2 px-3">
                                <input
                                  type="number"
                                  value={row.length}
                                  onChange={(e) => handleSizeCellChange(row.size, 'length', Number(e.target.value))}
                                  className="w-20 px-2.5 py-1.5 rounded-lg border border-slate-200 font-mono text-xs"
                                />
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </div>
              )}

              {/* TAB 5: SHOP SETTINGS (CHUẨN SHOPEE SELLER CENTRE) */}
              {activeTab === 'SETTINGS' && shop && (
                <ShopSettingsTab
                  shop={shop}
                  bankAccount={bankAccount}
                  reputation={reputation}
                  userEmail={currentUser?.email}
                  authProvider={dashboardAuthProvider ?? authProvider}
                  onShopUpdated={(updated) => setShop(updated)}
                  onBankUpdated={(updated) => setBankAccount(updated)}
                  onReloadDashboard={loadShopData}
                  onSignedOutAll={async () => {
                    await signOut();
                  }}
                />
              )}
            </>
          )}
        </main>
      </div>
      <AuthModal />
      <OrderRefundBankModal
        orderId={refundBankOrderId}
        onClose={() => setRefundBankOrderId(null)}
      />
      <ShopProductEditModal
        product={editingProduct}
        onClose={() => setEditingProduct(null)}
        onUpdated={(updated) => {
          setProducts((prev) => prev.map((item) => (item.id === updated.id ? updated : item)));
        }}
      />
      {isAuthenticated && userRole === 'store' && (
        <GeminiAssistantWidget
          botId="shop"
          accountKey={currentUser?.id || null}
          isAuthenticated={isAuthenticated}
        />
      )}
    </div>
  );
};
