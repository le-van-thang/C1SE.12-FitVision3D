import React, { useState, useMemo, useEffect, useRef } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  ShoppingBag,
  Sparkles,
  Camera,
  Scissors,
  CheckCircle2,
  SlidersHorizontal,
  ChevronRight,
  ChevronLeft,
  Ruler,
  ShieldCheck,
  Search,
  Star,
  User as UserIcon,
  LogIn,
  Store,
  Layers,
  HelpCircle,
  Menu,
  X,
  ArrowRight,
  TrendingUp,
  Shirt,
  Eye,
  Package,
  Plus,
  LogOut,
  Clock,
  ChevronUp,
  ChevronDown,
  Copy,
  Check,
  Truck,
  RotateCcw,
  Tag,
} from 'lucide-react';
import { MOCK_PRODUCTS, INITIAL_USER_BODY } from './mockProducts';
import { calculateProductFit } from './fitCalculator';
import { triggerFlyToCartAnimation } from '@/utils/flyToCart';
import {
  matchesHighlightFilter,
  sortStorefrontProducts,
  type ProductHighlightFilter,
  type ProductSortKey,
} from './productFilterHelpers';
import { showGlobalToast } from '@/components/common/GlobalToastHost';
import { recommendGarmentSizes } from '@/utils/garmentSizeCalculator';
import {
  BODY_PROFILE_UPDATED_EVENT,
  loadUserBodyProfile,
  saveUserBodyProfile,
  hydrateBodyProfileFromBackend,
} from '@/utils/bodyProfileStorage';
import { FitAnalysisDrawer } from './FitAnalysisDrawer';
import { SmartCartDrawer } from './SmartCartDrawer';
import { QuickBiometricModal } from './QuickBiometricModal';
import { VellVirtualStudioModal } from './VellVirtualStudioModal';
import { MaisonVellRunwayModal } from './MaisonVellRunwayModal';
import { NowhereThermalSlipModal } from './NowhereThermalSlipModal';
import { FashionSidebarNav } from './FashionSidebarNav';
import { StoreLookbookComboSection } from './StoreLookbookComboSection';
import { commerceApi, type DbPublicCombo } from '@/services/commerceApi';
import { StoreTechnologyAndFooter } from './StoreTechnologyAndFooter';
import { CustomerProfileModal } from './CustomerProfileModal';
import { CheckoutModal } from './CheckoutModal';
import { GeminiAssistantWidget } from '@/components/ai/GeminiAssistantWidget';
import {
  loadPlatformConfig,
  syncPlatformConfigFromBackend,
  type PlatformConfig,
} from '@/services/platformConfig';
import type { FashionProduct, ProductVariant, UserBodyProfile, CartItem } from './types';
import { useAuth } from '@/context/AuthContext';
import { useOrders } from '@/context/OrderContext';
import { AuthModal } from '@/components/auth/AuthModal';
import { MerchantOnboardingModal } from '@/components/store/MerchantOnboardingModal';
import { StoreStatusModal } from '@/components/store/StoreStatusModal';
import { UserProfileDropdown } from '@/components/common/UserProfileDropdown';
import { LanguageSwitcher } from '@/components/common/LanguageSwitcher';
import { useI18n } from '@/i18n';
import { getVoucherRuntimeMeta } from '@/utils/voucherDisplay';
import { getLocalizedProductName } from '@/utils/productLocalization';

// ── SHOPEE-STYLE PRODUCT CAMPAIGN BANNER SLIDES ──
interface HeroProductSlide {
  id: string;
  productId: string;
  categoryTagKey: string;
  titleKey: string;
  fabricKey: string;
  price: number;
  originalPrice?: number;
  fitPercentage: number;
  fitSize: string;
  fitChest: number;
  fitWaist: number;
  imageUrl: string;
  badgeLabelKey: string;
  badgeColor: string;
}

const HERO_PRODUCT_SLIDES: HeroProductSlide[] = [
  {
    id: 'slide-blazer',
    productId: 'prod-05',
    categoryTagKey: 'storefrontW1.slideBlazerCategory',
    titleKey: 'storefrontW1.slideBlazerTitle',
    fabricKey: 'storefrontW1.slideBlazerFabric',
    price: 1650000,
    originalPrice: 1950000,
    fitPercentage: 98,
    fitSize: 'L',
    fitChest: 96,
    fitWaist: 78,
    imageUrl: 'https://images.unsplash.com/photo-1507679799987-c73779587ccf?auto=format&fit=crop&w=1000&q=85',
    badgeLabelKey: 'storefrontW1.slideBlazerBadge',
    badgeColor: 'bg-amber-500 text-white',
  },
  {
    id: 'slide-oxford',
    productId: 'prod-01',
    categoryTagKey: 'storefrontW1.slideOxfordCategory',
    titleKey: 'storefrontW1.slideOxfordTitle',
    fabricKey: 'storefrontW1.slideOxfordFabric',
    price: 590000,
    originalPrice: 680000,
    fitPercentage: 97,
    fitSize: 'M',
    fitChest: 96,
    fitWaist: 78,
    imageUrl: 'https://images.unsplash.com/photo-1602810318383-e386cc2a3ccf?auto=format&fit=crop&w=1000&q=85',
    badgeLabelKey: 'storefrontW1.slideOxfordBadge',
    badgeColor: 'bg-red-500 text-white',
  },
  {
    id: 'slide-trouser',
    productId: 'prod-03',
    categoryTagKey: 'storefrontW1.slideTrouserCategory',
    titleKey: 'storefrontW1.slideTrouserTitle',
    fabricKey: 'storefrontW1.slideTrouserFabric',
    price: 765000,
    originalPrice: 850000,
    fitPercentage: 96,
    fitSize: 'M',
    fitChest: 96,
    fitWaist: 78,
    imageUrl: 'https://images.unsplash.com/photo-1624378439575-d8705ad7ae80?auto=format&fit=crop&w=1000&q=85',
    badgeLabelKey: 'storefrontW1.slideTrouserBadge',
    badgeColor: 'bg-blue-600 text-white',
  },
  {
    id: 'slide-dress',
    productId: 'prod-04',
    categoryTagKey: 'storefrontW1.slideDressCategory',
    titleKey: 'storefrontW1.slideDressTitle',
    fabricKey: 'storefrontW1.slideDressFabric',
    price: 1250000,
    originalPrice: 1450000,
    fitPercentage: 98,
    fitSize: 'XS',
    fitChest: 86,
    fitWaist: 68,
    imageUrl: 'https://images.unsplash.com/photo-1572804013309-59a88b7e92f1?auto=format&fit=crop&w=1000&q=85',
    badgeLabelKey: 'storefrontW1.slideDressBadge',
    badgeColor: 'bg-rose-500 text-white',
  },
];

export const FashionStoreHome: React.FC = () => {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const [studioInitialMode, setStudioInitialMode] = useState<'avatar3d' | 'photo' | 'lookbook'>('avatar3d');
  const { isAuthenticated, userRole, currentUser, currentStore, signOut, openSignIn, openOnboarding, openStatusModal, userPreferences } = useAuth();
  const easePref = userPreferences?.easeAllowancePreference || 'regular';
  const { getUserOrders } = useOrders();
  const { t, locale } = useI18n();

  const userOrders = getUserOrders(currentUser?.id);

  // State: Only expose personalized measurements when authenticated (never show mock data to guests)
  const [userBody, setUserBody] = useState<UserBodyProfile>(INITIAL_USER_BODY);
  const [hasBodyProfile, setHasBodyProfile] = useState<boolean>(false);

  useEffect(() => {
    const syncFromStorage = () => {
      if (!isAuthenticated || !currentUser) {
        setHasBodyProfile(false);
        setFilterByMyFitOnly(false);
        return;
      }

      const saved = loadUserBodyProfile(currentUser.id);
      if (saved) {
        setUserBody(saved);
        setHasBodyProfile(true);
      } else {
        setHasBodyProfile(false);
        setFilterByMyFitOnly(false);
      }
    };

    syncFromStorage();
    if (isAuthenticated && currentUser?.id) {
      void hydrateBodyProfileFromBackend(currentUser.id);
    }
    window.addEventListener(BODY_PROFILE_UPDATED_EVENT, syncFromStorage);
    window.addEventListener('storage', syncFromStorage);
    return () => {
      window.removeEventListener(BODY_PROFILE_UPDATED_EVENT, syncFromStorage);
      window.removeEventListener('storage', syncFromStorage);
    };
  }, [isAuthenticated, currentUser]);

  // Open/close Virtual Fitting Room (?openStudio=1) or Product Fit Analysis Drawer (?product=<id>) from URL query
  useEffect(() => {
    if (searchParams.get('openStudio') === '1') {
      const modeParam = searchParams.get('studioMode');
      setStudioInitialMode(modeParam === 'photo' ? 'photo' : 'avatar3d');
      setIsVellStudioOpen(true);
    } else {
      setIsVellStudioOpen(false);
    }
  }, [searchParams]);

  const productParamId = searchParams.get('product');

  const [activeCategory, setActiveCategory] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [filterByMyFitOnly, setFilterByMyFitOnly] = useState<boolean>(false);
  const [mallOnly, setMallOnly] = useState<boolean>(false);
  const [preferredOnly, setPreferredOnly] = useState<boolean>(false);

  // Advanced Filter States
  const [isFilterOpen, setIsFilterOpen] = useState<boolean>(false);
  const [priceRange, setPriceRange] = useState<string>('all'); // 'all' | 'under-600' | '600-1000' | 'above-1000'
  const [fabricFilter, setFabricFilter] = useState<string>('all'); // 'all' | 'cotton' | 'silk' | 'wool' | 'linen'
  const [sizeFilter, setSizeFilter] = useState<string>('all'); // 'all' | 'XS' | 'S' | 'M' | 'L' | 'XL' | 'XXL'
  const [colorFilter, setColorFilter] = useState<string>('all'); // 'all' | color_hex
  const [highlightFilter, setHighlightFilter] = useState<ProductHighlightFilter>('all');
  const [sortBy, setSortBy] = useState<ProductSortKey | string>('default');
  const [activeMegaMenu, setActiveMegaMenu] = useState<string | null>(null);
  const [copiedVoucherCode, setCopiedVoucherCode] = useState<string | null>(null);
  const [previewColorMap, setPreviewColorMap] = useState<Record<string, { colorHex: string; imageUrl?: string }>>({});
  const [platformConfig, setPlatformConfig] = useState<PlatformConfig>(() => loadPlatformConfig());
  const [dbProducts, setDbProducts] = useState<FashionProduct[]>([]);

  useEffect(() => {
    const syncConfig = () => setPlatformConfig(loadPlatformConfig());
    window.addEventListener('fv3d-platform-config-updated', syncConfig);
    window.addEventListener('storage', syncConfig);

    // Hydrate live products, CMS banners, and vouchers from PostgreSQL
    syncPlatformConfigFromBackend(false).then((synced) => {
      if (Array.isArray(synced?.products)) {
        setDbProducts(synced.products);
      }
    });

    return () => {
      window.removeEventListener('fv3d-platform-config-updated', syncConfig);
      window.removeEventListener('storage', syncConfig);
    };
  }, []);

  // Open FitAnalysisDrawer automatically when arriving from /stores/:slug via /?product=<id>
  useEffect(() => {
    if (!productParamId || dbProducts.length === 0) return;
    const matched = dbProducts.find(
      (p) => p.id === productParamId || p.slug === productParamId
    );
    if (matched) {
      setAnalysisProduct(matched);
      setAnalysisVariant(
        matched.variants.find((v) => Number(v.stock ?? 0) > 0) || matched.variants[0] || null
      );
      setIsAnalysisOpen(true);
    }
  }, [productParamId, dbProducts]);

  const availableColorFilters = useMemo(() => {
    const map = new Map<string, string>();
    dbProducts.forEach((p) => {
      p.variants.forEach((v) => {
        if (!map.has(v.color_hex)) {
          map.set(v.color_hex, v.color_name.split('(')[0].trim());
        }
      });
    });
    return Array.from(map.entries()).map(([hex, name]) => ({ hex, name }));
  }, [dbProducts]);

  const activeFilterCount = useMemo(() => {
    let count = 0;
    if (filterByMyFitOnly) count++;
    if (mallOnly) count++;
    if (preferredOnly) count++;
    if (priceRange !== 'all') count++;
    if (fabricFilter !== 'all') count++;
    if (sizeFilter !== 'all') count++;
    if (colorFilter !== 'all') count++;
    if (highlightFilter !== 'all') count++;
    if (sortBy !== 'default') count++;
    return count;
  }, [filterByMyFitOnly, mallOnly, preferredOnly, priceRange, fabricFilter, sizeFilter, colorFilter, highlightFilter, sortBy]);

  const handleResetAllFilters = () => {
    setActiveCategory('all');
    setSearchQuery('');
    setFilterByMyFitOnly(false);
    setMallOnly(false);
    setPreferredOnly(false);
    setPriceRange('all');
    setFabricFilter('all');
    setSizeFilter('all');
    setColorFilter('all');
    setHighlightFilter('all');
    setSortBy('default');
  };

  const handleCopyVoucher = (code: string) => {
    navigator.clipboard?.writeText(code).catch(() => undefined);
    setCopiedVoucherCode(code);
    setTimeout(() => setCopiedVoucherCode(null), 2000);
  };

  // Cart (strictly scoped per authenticated userId so logout/account-switch never leaks items)
  const getCartStorageKey = (userId?: string | null) =>
    userId ? `fv3d_smart_cart_v1_${userId}` : 'fv3d_smart_cart_v1_guest';

  const activeCartKey = getCartStorageKey(isAuthenticated ? currentUser?.id : null);

  const [cartItems, setCartItems] = useState<CartItem[]>(() => {
    try {
      const raw = localStorage.getItem(activeCartKey);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  });
  const [isCartOpen, setIsCartOpen] = useState<boolean>(false);
  const [justAddedKey, setJustAddedKey] = useState<string | null>(null);
  const [selectedCartIds, setSelectedCartIds] = useState<string[]>([]);
  const cartHydratedUserRef = useRef<string | null>(null);
  const [quickBuyItems, setQuickBuyItems] = useState<CartItem[] | null>(null);
  const [selectedSizeByProduct, setSelectedSizeByProduct] = useState<Record<string, string>>({});
  const [publicCombos, setPublicCombos] = useState<DbPublicCombo[]>([]);
  const [combosLoading, setCombosLoading] = useState<boolean>(true);

  useEffect(() => {
    let active = true;
    setCombosLoading(true);
    void commerceApi
      .listCombos()
      .then((res) => {
        if (!active) return;
        if (res.success && Array.isArray(res.data)) {
          setPublicCombos(res.data);
        } else {
          setPublicCombos([]);
        }
      })
      .catch(() => {
        if (active) setPublicCombos([]);
      })
      .finally(() => {
        if (active) setCombosLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  // Reload/clear cart whenever authenticated account changes or signs out
  useEffect(() => {
    if (!isAuthenticated || !currentUser?.id) {
      cartHydratedUserRef.current = null;
      setCartItems([]);
      setSelectedCartIds([]);
      setQuickBuyItems(null);
      setIsCheckoutModalOpen(false);
      setIsCartOpen(false);
      return;
    }
    try {
      localStorage.removeItem('fv3d_smart_cart_v1');
      setQuickBuyItems(null);
      setIsCheckoutModalOpen(false);
      const raw = localStorage.getItem(getCartStorageKey(currentUser.id));
      const parsed = raw ? JSON.parse(raw) : [];
      if (Array.isArray(parsed) && parsed.length > 0) {
        cartHydratedUserRef.current = currentUser.id;
        setCartItems(parsed);
        setSelectedCartIds(parsed.map((ci: CartItem) => ci.id));
        return;
      }
    } catch {
      // ignore corrupted cart storage
    }
    cartHydratedUserRef.current = null;
    setCartItems([]);
    setSelectedCartIds([]);
  }, [isAuthenticated, currentUser?.id]);

  // Hydrate cart from PostgreSQL cart_items when localStorage is empty (cross-device / AI bot parity)
  useEffect(() => {
    if (!isAuthenticated || !currentUser?.id) return;
    if (cartHydratedUserRef.current === currentUser.id) return;
    if (dbProducts.length === 0) return;

    let cancelled = false;
    const uid = currentUser.id;
    void commerceApi
      .getCart()
      .then((res) => {
        if (cancelled) return;
        const rows = res.success && Array.isArray(res.data?.items) ? res.data.items : [];
        if (rows.length > 0) {
          const restored: CartItem[] = [];
          for (const row of rows) {
            const prod = dbProducts.find((p) => p.id === row.product_id);
            if (!prod || !Array.isArray(prod.variants) || prod.variants.length === 0) continue;
            const variant =
              prod.variants.find(
                (v) =>
                  v.size_label === row.size_label &&
                  (!row.color_hex || v.color_hex.toLowerCase() === row.color_hex.toLowerCase())
              ) ||
              prod.variants.find((v) => v.size_label === row.size_label) ||
              prod.variants[0];
            restored.push({
              id: `${prod.id}::${variant.id || variant.sku || variant.size_label}`,
              product: prod,
              variant,
              quantity: Math.max(1, Number(row.quantity || 1)),
              fit_score: 90,
              is_ai_recommended: false,
            });
          }
          if (restored.length > 0) {
            setCartItems(restored);
            setSelectedCartIds(restored.map((ci) => ci.id));
          }
        }
        cartHydratedUserRef.current = uid;
      })
      .catch(() => {
        if (!cancelled) cartHydratedUserRef.current = uid;
      });

    return () => {
      cancelled = true;
    };
  }, [isAuthenticated, currentUser?.id, dbProducts]);

  useEffect(() => {
    if (isAuthenticated && currentUser?.id) {
      try {
        localStorage.setItem(getCartStorageKey(currentUser.id), JSON.stringify(cartItems));
      } catch {
        // ignore storage quota errors
      }
    }
    setSelectedCartIds((prev) => {
      const validIds = new Set(cartItems.map((ci) => ci.id));
      return prev.filter((id) => validIds.has(id));
    });

    if (!isAuthenticated || !currentUser?.id) {
      return;
    }
    if (cartItems.length > 0 && cartHydratedUserRef.current !== currentUser.id) {
      cartHydratedUserRef.current = currentUser.id;
    }
    if (cartHydratedUserRef.current !== currentUser.id) {
      return;
    }

    const timer = window.setTimeout(() => {
      const payload = cartItems
        .filter((ci) => ci?.product?.id)
        .map((ci) => ({
          productId: ci.product.id,
          variantSku: ci.variant?.sku || '',
          sizeLabel: ci.variant?.size_label || 'M',
          colorName: ci.variant?.color_name || '',
          colorHex: ci.variant?.color_hex || '',
          quantity: Math.max(1, Number(ci.quantity || 1)),
        }));
      void commerceApi.syncCart(payload).catch(() => undefined);
    }, 250);

    return () => window.clearTimeout(timer);
  }, [cartItems, isAuthenticated, currentUser?.id]);

  // Drawers & Modals
  const [analysisProduct, setAnalysisProduct] = useState<FashionProduct | null>(null);
  const [analysisVariant, setAnalysisVariant] = useState<ProductVariant | null>(null);
  const [isAnalysisOpen, setIsAnalysisOpen] = useState<boolean>(false);
  const [isBiometricModalOpen, setIsBiometricModalOpen] = useState<boolean>(false);
  const [isVellStudioOpen, setIsVellStudioOpen] = useState<boolean>(false);
  const [studioInitialProduct, setStudioInitialProduct] = useState<FashionProduct | null>(null);
  const [isMaisonRunwayOpen, setIsMaisonRunwayOpen] = useState<boolean>(false);
  const [isThermalSlipOpen, setIsThermalSlipOpen] = useState<boolean>(false);
  const [isSidebarOpen, setIsSidebarOpen] = useState<boolean>(false);
  const [isProfileModalOpen, setIsProfileModalOpen] = useState<boolean>(false);
  const [profileModalTab, setProfileModalTab] = useState<'profile' | 'membership' | 'measurements' | 'orders' | 'merchant'>('profile');
  const [isCheckoutModalOpen, setIsCheckoutModalOpen] = useState<boolean>(false);
  const [isUserMenuOpen, setIsUserMenuOpen] = useState<boolean>(false);
  const [isBodyProfileCollapsed, setIsBodyProfileCollapsed] = useState<boolean>(false);

  // Shopee-style Auto-sliding Product Campaign Banner State
  const [activeBannerSlide, setActiveBannerSlide] = useState<number>(0);
  const [isBannerPaused, setIsBannerPaused] = useState<boolean>(false);

  useEffect(() => {
    if (isBannerPaused) return;
    const interval = setInterval(() => {
      setActiveBannerSlide((prev) => (prev + 1) % HERO_PRODUCT_SLIDES.length);
    }, 3600);
    return () => clearInterval(interval);
  }, [isBannerPaused]);

  // Save body changes per-user in shared storage
  const handleSaveBody = (newBody: UserBodyProfile) => {
    const withMeta: UserBodyProfile = { ...newBody, source: 'manual' };
    setUserBody(withMeta);
    setHasBodyProfile(true);
    if (isAuthenticated && currentUser) {
      saveUserBodyProfile(currentUser.id, withMeta);
    }
  };

  // Gated actions for personalized 3D Studio & Biometric measurements
  const handleOpenBiometrics = () => {
    if (!isAuthenticated) {
      openSignIn();
      return;
    }
    setIsBiometricModalOpen(true);
  };

  const handleOpenVirtualStudio = (maybeProduct?: FashionProduct | React.SyntheticEvent) => {
    if (!isAuthenticated) {
      showGlobalToast({
        type: 'info',
        title: t('storefrontW1.signInRequiredTitle'),
        message: t('storefrontW1.signInRequiredStudio'),
      });
      openSignIn();
      return;
    }
    setStudioInitialMode('avatar3d');
    if (maybeProduct && typeof maybeProduct === 'object' && 'variants' in maybeProduct) {
      setStudioInitialProduct(maybeProduct);
    } else {
      setStudioInitialProduct(null);
    }
    setIsVellStudioOpen(true);
    if (searchParams.get('openStudio') !== '1') {
      setSearchParams({ openStudio: '1' });
    }
  };

  const handleCloseVirtualStudio = () => {
    setIsVellStudioOpen(false);
    if (searchParams.get('openStudio') === '1') {
      setSearchParams({});
    }
  };

  // Helpers for bilingual product representation
  const getProductName = (p: FashionProduct) => getLocalizedProductName(p, locale);
  const getProductFabric = (p: FashionProduct) => (locale === 'en' && p.fabric_material_en ? p.fabric_material_en : p.fabric_material);
  const getProductDesc = (p: FashionProduct) => (locale === 'en' && p.description_en ? p.description_en : p.description);

  // Active platform catalog (hydrated from PostgreSQL + Admin visibility & price overrides)
  const visibleCatalogProducts = useMemo(() => {
    return dbProducts.filter((p) => !platformConfig.hiddenProductIds.includes(p.id)).map((p) => {
      const overridePrice = platformConfig.priceOverrides[p.id];
      if (!overridePrice || overridePrice <= 0) return p;
      return {
        ...p,
        sale_price: overridePrice,
      };
    });
  }, [dbProducts, platformConfig.hiddenProductIds, platformConfig.priceOverrides]);

  // Live garment size profile (strictly active ONLY after measuring)
  const personalSizeSummary = useMemo(() => {
    if (!isAuthenticated || !hasBodyProfile) return null;
    return recommendGarmentSizes(
      {
        gender: userBody.gender,
        height_cm: userBody.height_cm,
        weight_kg: userBody.weight_kg,
        chest_cm: userBody.chest_cm,
        waist_cm: userBody.waist_cm,
        hips_cm: userBody.hip_cm,
        shoulder_cm: userBody.shoulder_cm,
        inseam_cm: userBody.inseam_cm ?? Math.round(userBody.height_cm * 0.45 * 10) / 10,
      },
      'asia'
    );
  }, [isAuthenticated, hasBodyProfile, userBody]);

  // Pre-calculate fit scores for all products
  const productsWithFit = useMemo(() => {
    return visibleCatalogProducts.map((prod) => {
      const fit = calculateProductFit(userBody, prod, easePref);
      const recommendedVariant =
        prod.variants.find((v) => v.size_label === fit.recommended_size) || prod.variants[0];
      return {
        ...prod,
        fitResult: fit,
        recommendedVariant,
      };
    });
  }, [visibleCatalogProducts, userBody, easePref]);

  // Top 3 personalized product picks based on newly scanned body & gender (hidden until measured)
  const personalizedPicks = useMemo(() => {
    if (!isAuthenticated || !hasBodyProfile) return [];
    const targetGender = userBody.gender === 'female' ? 'female' : userBody.gender === 'male' ? 'male' : null;
    return [...productsWithFit]
      .sort((a, b) => {
        const aGenderMatch = !targetGender || a.gender_target === targetGender || a.gender_target === 'unisex' ? 1 : 0;
        const bGenderMatch = !targetGender || b.gender_target === targetGender || b.gender_target === 'unisex' ? 1 : 0;
        if (bGenderMatch !== aGenderMatch) return bGenderMatch - aGenderMatch;
        return b.fitResult.match_percentage - a.fitResult.match_percentage;
      })
      .slice(0, 3);
  }, [isAuthenticated, hasBodyProfile, productsWithFit, userBody.gender]);

  // Filtered and Sorted products
  const filteredProducts = useMemo(() => {
    const list = productsWithFit.filter((item) => {
      const matchCat = activeCategory === 'all' || item.category === activeCategory;
      const q = searchQuery.trim().toLowerCase();
      const matchSearch =
        !q ||
        getProductName(item).toLowerCase().includes(q) ||
        item.brand_name.toLowerCase().includes(q) ||
        getProductFabric(item).toLowerCase().includes(q);
      const matchFit = !filterByMyFitOnly || item.fitResult.match_percentage >= 90;

      // Price filter
      const effectivePrice = item.sale_price || item.price;
      let matchPrice = true;
      if (priceRange === 'under-600') matchPrice = effectivePrice < 600000;
      else if (priceRange === '600-1000') matchPrice = effectivePrice >= 600000 && effectivePrice <= 1000000;
      else if (priceRange === 'above-1000') matchPrice = effectivePrice > 1000000;

      // Fabric filter
      let matchFabric = true;
      const fabricText = (item.fabric_material + ' ' + (item.fabric_material_en || '')).toLowerCase();
      if (fabricFilter === 'cotton') matchFabric = fabricText.includes('cotton');
      else if (fabricFilter === 'silk') matchFabric = fabricText.includes('lụa') || fabricText.includes('silk');
      else if (fabricFilter === 'wool') matchFabric = fabricText.includes('wool') || fabricText.includes('len');
      else if (fabricFilter === 'linen') matchFabric = fabricText.includes('linen') || fabricText.includes('lanh');

      // Size, Color, Mall & Highlight filter
      const matchSize = sizeFilter === 'all' || item.variants.some((v) => v.size_label === sizeFilter);
      const matchColor = colorFilter === 'all' || item.variants.some((v) => v.color_hex === colorFilter);
      const matchMall = !mallOnly || Boolean(item.is_mall) || item.shop_tier === 'MALL';
      const matchPreferred = !preferredOnly || item.shop_tier === 'PREFERRED';
      const matchHighlight = matchesHighlightFilter(item, highlightFilter);

      return matchCat && matchSearch && matchFit && matchPrice && matchFabric && matchSize && matchColor && matchMall && matchPreferred && matchHighlight;
    });

    return sortStorefrontProducts(list, sortBy);
  }, [productsWithFit, activeCategory, searchQuery, filterByMyFitOnly, mallOnly, preferredOnly, priceRange, fabricFilter, sizeFilter, colorFilter, highlightFilter, sortBy, locale]);

  const highlightCounts = useMemo(() => {
    return {
      bestseller: visibleCatalogProducts.filter((p) => matchesHighlightFilter(p, 'bestseller')).length,
      topRated: visibleCatalogProducts.filter((p) => matchesHighlightFilter(p, 'top-rated')).length,
      discount: visibleCatalogProducts.filter((p) => matchesHighlightFilter(p, 'discount')).length,
    };
  }, [visibleCatalogProducts]);

  // Category counts for vertical sidebar and horizontal tabs
  const categoryCounts = useMemo(() => {
    return {
      all: visibleCatalogProducts.length,
      shirt: visibleCatalogProducts.filter((p) => p.category === 'shirt').length,
      polo: visibleCatalogProducts.filter((p) => p.category === 'polo').length,
      pants: visibleCatalogProducts.filter((p) => p.category === 'pants').length,
      chinos: visibleCatalogProducts.filter((p) => p.category === 'chinos').length,
      dress: visibleCatalogProducts.filter((p) => p.category === 'dress').length,
      blazer: visibleCatalogProducts.filter((p) => p.category === 'blazer').length,
    };
  }, [visibleCatalogProducts]);

  const requireAuthenticatedAction = (reasonKey: string): boolean => {
    if (isAuthenticated) return true;
    showGlobalToast({
      type: 'info',
      title: t('storefrontW1.visitorSignInTitle'),
      message: t(reasonKey),
    });
    openSignIn();
    return false;
  };

  // Cart Actions (newest added/updated item appears first at top of cart)
  const handleAddToCart = (
    product: FashionProduct,
    variant?: ProductVariant,
    openDrawer = false,
    sourceEl?: HTMLElement | null
  ) => {
    if (!requireAuthenticatedAction('storefrontW1.signInRequiredCartSave')) {
      return;
    }
    const targetVariant = variant || product.variants[0];
    if (!targetVariant || Number(targetVariant.stock ?? 0) <= 0) {
      showGlobalToast({
        type: 'warning',
        title: t('storefrontW1.outOfStockTitle'),
        message: t('storefrontW1.outOfStockMsg', {
          name: getProductName(product),
          sizePart: targetVariant ? ` (Size ${targetVariant.size_label})` : '',
        }),
      });
      return;
    }

    const existingItem = cartItems.find(
      (ci) => ci.product.id === product.id && ci.variant.id === targetVariant.id
    );
    if (existingItem && existingItem.quantity >= Number(targetVariant.stock ?? 0)) {
      showGlobalToast({
        type: 'warning',
        title: t('storefrontW1.stockLimitTitle'),
        message: t('storefrontW1.stockLimitMsg', {
          size: targetVariant.size_label,
          stock: targetVariant.stock,
        }),
      });
      return;
    }

    const fit = calculateProductFit(userBody, product, easePref);
    const newId = `cart-${Date.now()}-${Math.random().toString(36).substr(2, 4)}`;
    let selectedIdToActivate = existingItem ? existingItem.id : newId;

    setCartItems((prev) => {
      const existing = prev.find(
        (ci) => ci.product.id === product.id && ci.variant.id === targetVariant.id
      );
      if (existing) {
        selectedIdToActivate = existing.id;
        const cappedQty = Math.min(Number(targetVariant.stock ?? 99), existing.quantity + 1);
        const updatedExisting = { ...existing, quantity: cappedQty };
        const others = prev.filter((ci) => ci.id !== existing.id);
        return [updatedExisting, ...others];
      }
      return [
        {
          id: newId,
          product,
          variant: targetVariant,
          quantity: 1,
          fit_score: fit.match_percentage,
          is_ai_recommended: targetVariant.size_label === fit.recommended_size,
        },
        ...prev,
      ];
    });

    setSelectedCartIds((prev) =>
      prev.includes(selectedIdToActivate) ? prev : [selectedIdToActivate, ...prev]
    );

    if (openDrawer) {
      setIsCartOpen(true);
    } else {
      const addedKey = `${product.id}:${targetVariant.id}`;
      setJustAddedKey(addedKey);
      setTimeout(() => {
        setJustAddedKey((prev) => (prev === addedKey ? null : prev));
      }, 1200);
      triggerFlyToCartAnimation({
        imageUrl: targetVariant.image_url || product.image_url,
        sourceEl,
      });
      if (!sourceEl) {
        showGlobalToast({
          type: 'success',
          title: t('storefrontW1.savedToCartTitle'),
          message: `${getProductName(product)} · Size ${targetVariant.size_label}`,
        });
      }
    }
  };

  const handleQuickBuy = (
    product: FashionProduct,
    variant?: ProductVariant
  ) => {
    if (!requireAuthenticatedAction('storefrontW1.signInRequiredQuickBuy')) {
      return;
    }
    const targetVariant = variant || product.variants[0];
    if (!targetVariant || Number(targetVariant.stock ?? 0) <= 0) {
      showGlobalToast({
        type: 'warning',
        title: t('storefrontW1.outOfStockTitle'),
        message: t('storefrontW1.outOfStockMsg', {
          name: getProductName(product),
          sizePart: targetVariant ? ` · Size ${targetVariant.size_label}` : '',
        }),
      });
      return;
    }
    const fit = calculateProductFit(userBody, product, easePref);
    const singleItem: CartItem = {
      id: `quick-${Date.now()}-${Math.random().toString(36).substr(2, 4)}`,
      product,
      variant: targetVariant,
      quantity: 1,
      fit_score: fit.match_percentage,
      is_ai_recommended: targetVariant.size_label === fit.recommended_size,
    };
    setQuickBuyItems([singleItem]);
    setIsCartOpen(false);
    setIsCheckoutModalOpen(true);
  };

  const handleChangeCartVariant = (cartItemId: string, newVariantId: string) => {
    setCartItems((prev) =>
      prev.map((ci) => {
        if (ci.id !== cartItemId) return ci;
        const nextVariant = ci.product.variants.find((v) => v.id === newVariantId);
        if (!nextVariant) return ci;
        const fit = calculateProductFit(userBody, ci.product, easePref);
        return {
          ...ci,
          variant: nextVariant,
          fit_score: fit.match_percentage,
          is_ai_recommended: nextVariant.size_label === fit.recommended_size,
        };
      })
    );
  };

  const handleAddComboToCart = (combo: DbPublicCombo) => {
    if (!requireAuthenticatedAction('storefrontW1.signInRequiredCombo')) {
      return;
    }

    if (!combo.isAvailable || !Array.isArray(combo.items) || combo.items.length === 0) {
      showGlobalToast({
        type: 'warning',
        title: t('storefrontW1.comboUnavailableTitle'),
        message: t('storefrontW1.comboUnavailableMsg'),
      });
      return;
    }

    // All-or-nothing validation: resolve EVERY product and a stocked variant before mutating cart
    const resolvedEntries: Array<{
      product: FashionProduct;
      variant: ProductVariant;
      requiredQty: number;
      fitScore: number;
      isAiRecommended: boolean;
    }> = [];

    for (const ci of combo.items) {
      const product = visibleCatalogProducts.find((p) => p.id === ci.productId);
      if (!product) {
        showGlobalToast({
          type: 'warning',
          title: t('storefrontW1.comboUnavailableTitle'),
          message: t('storefrontW1.comboUnavailableMsg'),
        });
        return;
      }
      const reqQty = Math.max(1, Number(ci.requiredQuantity || 1));
      const fit = calculateProductFit(userBody, product, easePref);
      const recVariant =
        product.variants.find(
          (v) => v.size_label === fit.recommended_size && Number(v.stock ?? 0) >= reqQty
        ) || product.variants.find((v) => Number(v.stock ?? 0) >= reqQty);

      if (!recVariant) {
        showGlobalToast({
          type: 'warning',
          title: t('storefrontW1.comboUnavailableTitle'),
          message: t('storefrontW1.comboOutOfStockItemMsg', {
            name: getLocalizedProductName(product, locale),
          }),
        });
        return;
      }

      resolvedEntries.push({
        product,
        variant: recVariant,
        requiredQty: reqQty,
        fitScore: fit.match_percentage,
        isAiRecommended: recVariant.size_label === fit.recommended_size,
      });
    }

    const preparedEntries = resolvedEntries.map((entry, idx) => {
      const existing = cartItems.find(
        (ci) => ci.product.id === entry.product.id && ci.variant.id === entry.variant.id
      );
      const targetId =
        existing?.id || `cart-${Date.now()}-${idx}-${entry.product.id}-${Math.random().toString(36).slice(2, 6)}`;
      return { ...entry, targetId };
    });

    const addedOrUpdatedIds = preparedEntries.map((e) => e.targetId);

    setCartItems((prev) => {
      const next = [...prev];
      preparedEntries.forEach(({ product, variant, requiredQty, fitScore, isAiRecommended, targetId }) => {
        const existingIdx = next.findIndex(
          (ci) => ci.product.id === product.id && ci.variant.id === variant.id
        );
        if (existingIdx >= 0) {
          const maxStock = Number(variant.stock ?? 99);
          next[existingIdx] = {
            ...next[existingIdx],
            quantity: Math.min(maxStock, next[existingIdx].quantity + requiredQty),
          };
        } else {
          next.unshift({
            id: targetId,
            product,
            variant,
            quantity: requiredQty,
            fit_score: fitScore,
            is_ai_recommended: isAiRecommended,
          });
        }
      });
      return next;
    });

    if (addedOrUpdatedIds.length > 0) {
      setSelectedCartIds((prev) => Array.from(new Set([...addedOrUpdatedIds, ...prev])));
    }
    showGlobalToast({
      type: 'success',
      title: t('storefrontW1.comboAddedTitle'),
      message: t('storefrontW1.comboAddedMsg', {
        amount: combo.effectiveDiscountVnd.toLocaleString('vi-VN'),
      }),
    });
    setIsCartOpen(true);
  };

  const handleOpenAnalysis = (product: FashionProduct) => {
    const fit = calculateProductFit(userBody, product, easePref);
    const activePreview = previewColorMap[product.id];
    const variant =
      (activePreview &&
        (product.variants.find(
          (v) => v.color_hex === activePreview.colorHex && v.size_label === fit.recommended_size
        ) ||
          product.variants.find((v) => v.color_hex === activePreview.colorHex))) ||
      product.variants.find((v) => v.size_label === fit.recommended_size) ||
      product.variants[0];
    setAnalysisProduct(product);
    setAnalysisVariant(variant);
    setIsAnalysisOpen(true);
  };

  const totalCartCount = cartItems.reduce((acc, item) => acc + item.quantity, 0);

  if (isAuthenticated && userRole === 'admin') {
    return null;
  }

  return (
    <div className="min-h-screen bg-[#F7F7F5] text-[#14161A] font-sans flex flex-col antialiased selection:bg-blue-100 selection:text-blue-900">

      {/* ── UNIFIED STICKY TOP STACK: MARQUEE + OBSIDIAN HEADER + WHITE CATEGORY NAV ── */}
      <div className="sticky top-0 z-40 w-full shadow-md">
        {/* ── BAND 1: TOP EDITORIAL CONTINUOUS MARQUEE ANNOUNCEMENT BAR ── */}
        {platformConfig.marqueeEnabled && (
          <div className="bg-[#0B0D10] text-amber-300 text-[11px] font-semibold border-b border-white/10 overflow-hidden">
            <div className="h-8 flex items-center overflow-hidden">
              <div className="animate-fv-marquee flex items-center">
                {[0, 1].map((dupIdx) => {
                  const items = locale === 'en' ? platformConfig.marqueeItemsEn : platformConfig.marqueeItemsVi;
                  return (
                    <div key={dupIdx} className="flex items-center gap-8 pr-8 whitespace-nowrap">
                      {items.map((text, idx) => (
                        <React.Fragment key={`${dupIdx}-${idx}`}>
                          <span
                            className={
                              idx === 0
                                ? 'flex items-center gap-1.5 text-amber-300'
                                : idx === 2
                                ? 'text-emerald-400'
                                : 'text-stone-200'
                            }
                          >
                            {idx === 0 && <Sparkles size={11} />}
                            <span>{text}</span>
                          </span>
                          <span className="text-stone-600">•</span>
                        </React.Fragment>
                      ))}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {/* ── BAND 2: PRIMARY DARK EDITORIAL HEADER ── */}
        <header className="relative z-30 bg-[#14171C] text-white border-b border-white/10">
          <div className="max-w-7xl mx-auto px-2.5 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-1.5 sm:gap-5">
            
            {/* Left: Menu Drawer Toggle (Desktop & Mobile) + Brand Wordmark */}
            <div className="flex items-center gap-1.5 sm:gap-3 min-w-0">
              <button
                type="button"
                onClick={() => setIsSidebarOpen(true)}
                className="w-8 h-8 sm:w-9 sm:h-9 rounded-lg bg-white/10 hover:bg-white/15 text-white flex items-center justify-center transition-colors cursor-pointer shrink-0"
                aria-label={t('storefrontW1.openMenuAria')}
                title={t('storefrontW1.openMenuTitle')}
              >
                <Menu size={18} />
              </button>

              <a href="/" className="flex items-center gap-1.5 sm:gap-2.5 group min-w-0">
                <div className="w-7 h-7 sm:w-8 sm:h-8 rounded-lg bg-blue-600 flex items-center justify-center text-white shadow-sm group-hover:bg-blue-500 transition-colors shrink-0">
                  <Scissors size={16} strokeWidth={2.2} />
                </div>
                <div className="flex flex-col min-w-0">
                  <span className="font-black text-sm sm:text-lg tracking-normal sm:tracking-wider uppercase text-white leading-none truncate">
                    FitVision <span className="text-blue-400">3D</span>
                  </span>
                  <span className="text-[9px] font-mono uppercase tracking-widest text-stone-400 hidden sm:block mt-0.5">
                    {t('storefrontW1.brandSub')}
                  </span>
                </div>
              </a>
            </div>

            {/* Center (Desktop): Crisp White Search Bar on Dark Header */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const el = document.getElementById('catalog');
                if (el) el.scrollIntoView({ behavior: 'smooth' });
              }}
              className="hidden md:flex flex-1 max-w-md lg:max-w-lg"
            >
              <div className="flex items-center w-full h-10 pl-4 pr-1 rounded-xl bg-white text-slate-900 border border-white/20 focus-within:ring-2 focus-within:ring-blue-500 transition-all shadow-inner">
                <input
                  type="text"
                  placeholder={t('storefrontW1.searchPlaceholder')}
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="w-full h-full bg-transparent border-0 text-xs sm:text-sm font-medium text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-0 pr-2"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    className="p-1 mr-1 rounded-full text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
                  >
                    <X size={14} />
                  </button>
                )}
                <button
                  type="submit"
                  className="h-8 px-3 rounded-lg bg-[#14171C] hover:bg-blue-600 text-white flex items-center justify-center gap-1.5 text-xs font-bold transition-colors cursor-pointer shrink-0"
                  aria-label="Search"
                >
                  <Search size={14} />
                  <span className="hidden lg:inline">{t('storefrontW1.searchBtn')}</span>
                </button>
              </div>
            </form>

            {/* Right: Language Switch + 3D Tools + Account Popover + Cart */}
            <div className="flex items-center gap-1.5 sm:gap-3 shrink-0">
              <div className="hidden sm:block">
                <LanguageSwitcher compact variant="dark" />
              </div>

              {/* Phòng Thử Đồ Ảo 3D */}
              <button
                type="button"
                onClick={handleOpenVirtualStudio}
                className="hidden xl:flex flex-col items-center justify-center px-2.5 py-1 rounded-lg hover:bg-white/10 text-stone-200 hover:text-white transition-colors cursor-pointer"
                title={t('storefrontW1.topbarVirtualRoomTitle')}
              >
                <Sparkles size={17} className="text-blue-400" />
                <span className="text-[10px] font-semibold mt-0.5 whitespace-nowrap">
                  {t('storefrontW1.topbarTryOnShort')}
                </span>
              </button>

              {/* Quét Đo AI 3D (ISO) — Nút nổi bật tinh tế để người dùng nhận ra ngay */}
              <Link
                to="/dashboard"
                className="hidden sm:flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/50 text-emerald-100 hover:text-white transition-all cursor-pointer shadow-xs"
                title={t('storefrontW1.topbarAiScanTitle')}
              >
                <Camera size={15} className="text-emerald-300 shrink-0" />
                <span className="text-[11px] font-extrabold whitespace-nowrap tracking-tight">
                  {t('storefrontW1.topbarAiScanShort')}
                </span>
              </Link>

              {/* Tài Khoản (Popover Dropdown khi đã đăng nhập / Nút Đăng nhập khi chưa) */}
              {isAuthenticated ? (
                <div className="relative">
                  <button
                    type="button"
                    onClick={() => setIsUserMenuOpen(!isUserMenuOpen)}
                    className="flex items-center gap-2 px-2.5 py-1.5 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 transition-colors cursor-pointer"
                  >
                    <div className="w-7 h-7 rounded-full bg-blue-600 text-white font-bold text-xs flex items-center justify-center overflow-hidden shrink-0">
                      {currentUser?.avatar_url ? (
                        <img
                          src={currentUser.avatar_url}
                          alt={currentUser.full_name}
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        (currentUser?.full_name || 'U').charAt(0).toUpperCase()
                      )}
                    </div>
                    <div className="hidden md:block text-left max-w-[110px]">
                      <span className="text-xs font-bold text-white block truncate leading-none">
                        {currentUser?.full_name || t('storefrontW1.defaultCustomerName')}
                      </span>
                      <span className={`text-[9px] font-semibold block truncate mt-0.5 ${userRole === 'admin' ? 'text-amber-300' : 'text-blue-300'}`}>
                        {userRole === 'admin'
                          ? t('storefrontW1.roleAdmin')
                          : userRole === 'store' || currentStore?.status === 'APPROVED'
                          ? t('storefrontW1.roleStoreShort')
                          : currentStore?.status === 'PENDING'
                          ? t('storefrontW1.rolePendingShort')
                          : t('storefrontW1.roleCustomerShort')}
                      </span>
                    </div>
                    <ChevronDown size={13} className={`text-stone-300 transition-transform ${isUserMenuOpen ? 'rotate-180' : ''}`} />
                  </button>

                  {isUserMenuOpen && (
                    <>
                      <div
                        className="fixed inset-0 z-40"
                        onClick={() => setIsUserMenuOpen(false)}
                      />
                      <div className="absolute top-full right-0 mt-2.5 w-72 bg-slate-100 rounded-2xl border border-slate-300 shadow-2xl z-50 animate-in slide-in-from-top-2 duration-150 overflow-hidden text-slate-900">
                        <div className="px-4 py-3 bg-[#14171C] text-white flex items-center justify-between">
                          <div className="min-w-0">
                            <span className={`text-[10px] font-bold uppercase tracking-wider block ${userRole === 'admin' ? 'text-amber-300' : 'text-blue-400'}`}>
                              {userRole === 'admin'
                                ? 'SUPER ADMINISTRATOR'
                                : t('storefrontW1.accountMenuTitle')}
                            </span>
                            <span className="text-xs font-mono font-semibold text-white truncate block">
                              {currentUser?.email}
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={() => setIsUserMenuOpen(false)}
                            className="w-6 h-6 rounded-lg bg-white/10 hover:bg-white/20 text-white flex items-center justify-center cursor-pointer"
                          >
                            <X size={13} />
                          </button>
                        </div>

                        <div className="p-2 space-y-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              setIsUserMenuOpen(false);
                              setProfileModalTab('profile');
                              setIsProfileModalOpen(true);
                            }}
                            className="w-full px-3 py-2 rounded-xl text-left bg-white hover:bg-blue-50 text-xs font-bold text-slate-800 flex items-center justify-between border border-slate-200 hover:border-blue-300 cursor-pointer"
                          >
                            <div className="flex items-center gap-2">
                              <UserIcon size={14} className="text-blue-600" />
                              <span>{t('storefrontW1.menuProfile')}</span>
                            </div>
                            <ChevronRight size={13} className="text-slate-400" />
                          </button>

                          <button
                            type="button"
                            onClick={() => {
                              setIsUserMenuOpen(false);
                              setProfileModalTab('orders');
                              setIsProfileModalOpen(true);
                            }}
                            className="w-full px-3 py-2 rounded-xl text-left bg-white hover:bg-blue-50 text-xs font-bold text-slate-800 flex items-center justify-between border border-slate-200 hover:border-blue-300 cursor-pointer"
                          >
                            <div className="flex items-center gap-2">
                              <Package size={14} className="text-blue-600" />
                              <span>{t('storefrontW1.menuOrders')}</span>
                            </div>
                            <span className="text-[10px] px-2 py-0.5 rounded-full font-mono font-bold bg-blue-600 text-white">
                              {userOrders.length}
                            </span>
                          </button>

                          <button
                            type="button"
                            onClick={() => {
                              setIsUserMenuOpen(false);
                              setProfileModalTab('measurements');
                              setIsProfileModalOpen(true);
                            }}
                            className="w-full px-3 py-2 rounded-xl text-left bg-white hover:bg-purple-50 text-xs font-bold text-slate-800 flex items-center justify-between border border-slate-200 hover:border-purple-300 cursor-pointer"
                          >
                            <div className="flex items-center gap-2">
                              <Ruler size={14} className="text-purple-600" />
                              <span>{t('storefrontW1.menuMeasurements')}</span>
                            </div>
                            <ChevronRight size={13} className="text-slate-400" />
                          </button>

                          {userRole === 'admin' ? (
                            <div className="space-y-1.5">
                              <a
                                href="/admin"
                                className="w-full px-3 py-2 rounded-xl text-left bg-indigo-600 hover:bg-indigo-700 text-xs font-bold text-white flex items-center justify-between cursor-pointer transition-colors"
                              >
                                <div className="flex items-center gap-2">
                                  <ShieldCheck size={14} />
                                  <span>{t('storefrontW1.menuAdminPortal')}</span>
                                </div>
                                <ChevronRight size={13} />
                              </a>
                            </div>
                          ) : userRole === 'store' || currentStore?.status === 'APPROVED' ? (
                            <a
                              href="/shop"
                              className="w-full px-3 py-2 rounded-xl text-left bg-emerald-600 hover:bg-emerald-700 text-xs font-bold text-white flex items-center justify-between cursor-pointer"
                            >
                              <div className="flex items-center gap-2">
                                <Store size={14} />
                                <span>{t('storefrontW1.menuSellerCenter')}</span>
                              </div>
                              <ChevronRight size={13} />
                            </a>
                          ) : currentStore?.status === 'PENDING' ? (
                            <button
                              type="button"
                              onClick={() => {
                                setIsUserMenuOpen(false);
                                openStatusModal();
                              }}
                              className="w-full px-3 py-2 rounded-xl text-left bg-amber-50 hover:bg-amber-100 text-xs font-bold text-amber-900 flex items-center justify-between border border-amber-300 cursor-pointer"
                            >
                              <div className="flex items-center gap-2">
                                <Clock size={14} className="text-amber-600 animate-pulse" />
                                <span>{t('storefrontW1.menuPendingApproval')}</span>
                              </div>
                              <ChevronRight size={13} />
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => {
                                setIsUserMenuOpen(false);
                                setProfileModalTab('merchant');
                                setIsProfileModalOpen(true);
                              }}
                              className="w-full px-3 py-2 rounded-xl text-left bg-amber-500 hover:bg-amber-600 text-xs font-bold text-white flex items-center justify-between cursor-pointer"
                            >
                              <div className="flex items-center gap-2">
                                <Store size={14} />
                                <span>{t('storefrontW1.menuRegisterStore')}</span>
                              </div>
                              <ChevronRight size={13} />
                            </button>
                          )}

                          <button
                            type="button"
                            onClick={() => {
                              setIsUserMenuOpen(false);
                              signOut();
                            }}
                            className="w-full px-3 py-2 rounded-xl text-left bg-rose-50 hover:bg-rose-100 text-xs font-bold text-rose-700 flex items-center gap-2 border border-rose-200 cursor-pointer"
                          >
                            <LogOut size={14} />
                            <span>{t('storefrontW1.menuSignOut')}</span>
                          </button>
                        </div>
                      </div>
                    </>
                  )}
                </div>
              ) : (
                <button
                  type="button"
                  onClick={openSignIn}
                  className="flex items-center gap-1.5 sm:gap-2 px-2 sm:px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-stone-100 hover:text-white transition-colors cursor-pointer shrink-0"
                  title={t('storefrontW1.visitorLoginTooltip')}
                >
                  <UserIcon size={15} className="text-amber-300 shrink-0" />
                  <div className="text-left leading-tight">
                    <span className="hidden sm:block text-[9px] font-mono uppercase tracking-wider text-amber-300">
                      Visitor
                    </span>
                    <span className="text-[11px] font-bold whitespace-nowrap block">
                      {t('storefrontW1.topbarLogin')}
                    </span>
                  </div>
                </button>
              )}

              {/* Giỏ Hàng */}
              <button
                id="fv3d-header-cart-btn"
                type="button"
                onClick={() => {
                  if (!requireAuthenticatedAction('storefrontW1.signInRequiredCartOpen')) {
                    return;
                  }
                  setIsCartOpen(true);
                }}
                className="relative flex flex-col items-center justify-center px-1.5 sm:px-2.5 py-1 rounded-lg hover:bg-white/10 text-stone-200 hover:text-white transition-colors cursor-pointer shrink-0"
              >
                <div className="relative">
                  <ShoppingBag size={17} />
                  <span className="absolute -top-1.5 -right-2.5 min-w-[16px] h-4 px-1 rounded-full bg-amber-400 text-slate-950 text-[9px] font-mono font-extrabold flex items-center justify-center shadow-xs">
                    {totalCartCount}
                  </span>
                </div>
                <span className="text-[10px] font-semibold mt-0.5 whitespace-nowrap">
                  {t('storefrontW1.topbarCart')}
                </span>
              </button>
            </div>
          </div>
        </header>

        {/* ── BAND 3: CRISP WHITE CATEGORY NAVIGATION BAR WITH HOVER MEGA-MENU (Z-20 UNDER STICKY HEADER) ── */}
        <nav
          className="bg-white border-b border-slate-200 hidden lg:block relative z-20"
          onMouseLeave={() => setActiveMegaMenu(null)}
        >
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-11 flex items-center justify-between gap-3">
            <div className="flex items-center gap-4 xl:gap-5 min-w-0">
              {[
                { id: 'all', label: t('storefrontW1.navAll'), megaKey: null },
                { id: 'shirt', label: t('storefrontW1.navShirt'), megaKey: 'tops' },
                { id: 'polo', label: t('storefrontW1.navPolo'), megaKey: 'tops' },
                { id: 'pants', label: t('storefrontW1.navPants'), megaKey: 'bottoms' },
                { id: 'chinos', label: t('storefrontW1.navChinos'), megaKey: 'bottoms' },
                { id: 'dress', label: t('storefrontW1.navDress'), megaKey: 'bottoms' },
                { id: 'blazer', label: t('storefrontW1.navBlazer'), megaKey: 'tops' },
              ].map((cat) => {
                const isActive = activeCategory === cat.id;
                return (
                  <button
                    key={cat.id}
                    type="button"
                    onMouseEnter={() => setActiveMegaMenu(cat.megaKey)}
                    onClick={() => {
                      setActiveCategory(cat.id);
                      setActiveMegaMenu(null);
                      const el = document.getElementById('catalog');
                      if (el) el.scrollIntoView({ behavior: 'smooth' });
                    }}
                    className={`relative h-11 text-[11px] font-bold uppercase tracking-wider whitespace-nowrap transition-colors cursor-pointer flex items-center gap-1 ${
                      isActive ? 'text-blue-600' : 'text-slate-700 hover:text-slate-950'
                    }`}
                  >
                    <span>{cat.label}</span>
                    {cat.megaKey && <ChevronDown size={11} className="opacity-60" />}
                    {isActive && (
                      <span className="absolute bottom-0 left-0 right-0 h-0.5 bg-blue-600 rounded-full" />
                    )}
                  </button>
                );
              })}

              <button
                type="button"
                onClick={handleOpenVirtualStudio}
                className="h-7 px-3 rounded-md bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-bold uppercase tracking-wider flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors"
              >
                <Sparkles size={11} className="shrink-0" />
                <span>{t('storefrontW1.nav3dStudio')}</span>
              </button>
            </div>

            {/* Live 3D Body Status Pill on Right */}
            <button
              type="button"
              onClick={!isAuthenticated ? openSignIn : handleOpenBiometrics}
              className={`flex items-center gap-2 px-3.5 py-1.5 rounded-full text-[11px] font-bold transition-all cursor-pointer whitespace-nowrap shrink-0 ${
                isAuthenticated && hasBodyProfile
                  ? 'bg-emerald-50 hover:bg-emerald-100 border border-emerald-300 text-emerald-900 shadow-2xs'
                  : 'bg-blue-50 hover:bg-blue-100 border-2 border-blue-400 text-blue-800 shadow-xs'
              }`}
            >
              <span
                className={`w-2 h-2 rounded-full shrink-0 ${
                  isAuthenticated && hasBodyProfile
                    ? 'bg-emerald-500 animate-pulse'
                    : 'bg-blue-600 animate-pulse'
                }`}
              />
              {isAuthenticated && hasBodyProfile ? (
                <span className="font-mono font-extrabold text-emerald-950">
                  {userBody.height_cm}cm · {userBody.weight_kg}kg
                </span>
              ) : (
                <span>
                  {!isAuthenticated
                    ? t('storefrontW1.navSignInSetSize')
                    : t('storefrontW1.navSetMeasurements')}
                </span>
              )}
            </button>
          </div>

          {/* Floating Image-Card Mega-Menu Panel (Torano-Inspired Visual Taxonomy) */}
          {activeMegaMenu && (
            <div className="absolute left-0 right-0 top-11 bg-white border-b border-slate-200 shadow-xl z-40 animate-in fade-in duration-150">
              <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-5">
                <div className="flex items-center justify-between mb-3 pb-2 border-b border-slate-100">
                  <span className="text-[11px] font-black uppercase tracking-widest text-slate-500">
                    {activeMegaMenu === 'tops'
                      ? t('storefrontW1.megaTopsHeading')
                      : t('storefrontW1.megaBottomsHeading')}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setActiveCategory('all');
                      setActiveMegaMenu(null);
                    }}
                    className="text-xs font-bold text-blue-600 hover:underline cursor-pointer"
                  >
                    {t('storefrontW1.megaViewAll')}
                  </button>
                </div>

                <div className="grid grid-cols-4 gap-4">
                  {(activeMegaMenu === 'tops'
                    ? [
                        { id: 'shirt', fabric: 'cotton', labelKey: 'storefrontW1.megaShirt', img: MOCK_PRODUCTS[0].image_url, count: categoryCounts.shirt },
                        { id: 'polo', fabric: 'silk', labelKey: 'storefrontW1.megaPolo', img: MOCK_PRODUCTS[1].image_url, count: categoryCounts.polo },
                        { id: 'blazer', fabric: 'linen', labelKey: 'storefrontW1.megaBlazer', img: MOCK_PRODUCTS[4].image_url, count: categoryCounts.blazer },
                        { id: 'all', fabric: 'all', labelKey: 'storefrontW1.megaStudio', img: MOCK_PRODUCTS[0].secondary_image_url || MOCK_PRODUCTS[0].image_url, isStudio: true, count: categoryCounts.all },
                      ]
                    : [
                        { id: 'pants', fabric: 'wool', labelKey: 'storefrontW1.megaTrousers', img: MOCK_PRODUCTS[2].image_url, count: categoryCounts.pants },
                        { id: 'chinos', fabric: 'cotton', labelKey: 'storefrontW1.megaChinos', img: MOCK_PRODUCTS[5].image_url, count: categoryCounts.chinos },
                        { id: 'dress', fabric: 'silk', labelKey: 'storefrontW1.megaSilkDress', img: MOCK_PRODUCTS[3].image_url, count: categoryCounts.dress },
                        { id: 'all', fabric: 'all', labelKey: 'storefrontW1.megaMixMatch', img: MOCK_PRODUCTS[2].image_url, isLookbook: true, count: categoryCounts.all },
                      ]
                  ).map((tile, idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => {
                        setActiveMegaMenu(null);
                        if ('isStudio' in tile && tile.isStudio) {
                          handleOpenVirtualStudio();
                          return;
                        }
                        if ('isLookbook' in tile && tile.isLookbook) {
                          setActiveCategory('all');
                          setFabricFilter('all');
                          const lb = document.getElementById('lookbook-combo');
                          if (lb) lb.scrollIntoView({ behavior: 'smooth' });
                          return;
                        }
                        setActiveCategory(tile.id);
                        setFabricFilter(tile.fabric);
                        const el = document.getElementById('catalog');
                        if (el) el.scrollIntoView({ behavior: 'smooth' });
                      }}
                      className="group text-left rounded-xl border border-slate-200 hover:border-blue-400 bg-slate-50/60 hover:bg-white p-2.5 flex items-center gap-3 transition-all cursor-pointer"
                    >
                      <img
                        src={tile.img}
                        alt=""
                        className="w-14 h-18 object-cover rounded-lg border border-slate-200 flex-shrink-0 group-hover:scale-105 transition-transform"
                      />
                      <div className="min-w-0">
                        <span className="text-xs font-extrabold text-slate-900 group-hover:text-blue-600 block line-clamp-2">
                          {t(tile.labelKey)}
                        </span>
                        <span className="text-[10px] font-mono font-bold text-slate-500 mt-1 block">
                          {t('storefrontW1.megaItemsCount', { count: tile.count })}
                        </span>
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}
        </nav>
      </div>

      {/* ── MAIN CONTENT WRAPPER ── */}
      <div className="flex-1 min-w-0 flex flex-col">

        {/* ── BAND 4: WIDE EDITORIAL STUDIO-GRAY HERO BANNER ── */}
        <section className="relative overflow-hidden bg-gradient-to-br from-[#7B7A76] via-[#6B6A66] to-[#585754] text-white border-b border-stone-500/40">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10 md:py-14">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-center">
              
              {/* Left Column: Editorial Serif Headline & CTAs */}
              <div className="lg:col-span-7 space-y-5 text-left">
                <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-black/20 text-amber-200 border border-white/20 text-[11px] font-bold tracking-wider uppercase backdrop-blur-xs">
                  <Sparkles size={13} className="text-amber-300" />
                  <span>
                    {locale === 'en'
                      ? t('storefrontW1.heroBadge')
                      : platformConfig.heroBadgeVi}
                  </span>
                </div>

                <h1 className="font-display text-3xl sm:text-5xl lg:text-[50px] font-bold tracking-normal text-white leading-[1.18] drop-shadow-xs">
                  {locale === 'en' ? t('storefrontW1.heroTitle1') : platformConfig.heroTitleVi}{' '}
                  <br className="hidden sm:inline" />
                  <span className="text-amber-200 italic">
                    {locale === 'en'
                      ? t('storefrontW1.heroTitleHighlight')
                      : platformConfig.heroHighlightVi}
                  </span>{' '}
                  {t('storefrontW1.heroTitle2')}
                </h1>

                <p className="text-stone-100/95 text-sm sm:text-base leading-relaxed max-w-xl font-normal">
                  {t('storefrontW1.heroDesc')}
                </p>

                <div className="flex items-center gap-2.5 flex-wrap pt-2">
                  <button
                    type="button"
                    onClick={handleOpenVirtualStudio}
                    className="h-11 px-4 sm:px-5 rounded-xl bg-white hover:bg-stone-100 active:scale-95 text-[#14171C] font-bold text-xs sm:text-sm shadow-md flex items-center gap-2 whitespace-nowrap transition-all cursor-pointer"
                  >
                    <Sparkles size={15} className="text-blue-600 shrink-0" />
                    <span>{t('storefrontW1.heroCtaTryOn')}</span>
                  </button>

                  <a
                    href="/dashboard"
                    className="h-11 px-4 sm:px-5 rounded-xl bg-blue-600 hover:bg-blue-500 active:scale-95 text-white font-bold text-xs sm:text-sm shadow-md flex items-center gap-2 whitespace-nowrap transition-all cursor-pointer border border-blue-400/40"
                  >
                    <Camera size={15} className="text-white shrink-0" />
                    <span>{t('storefrontW1.heroCtaScan')}</span>
                  </a>

                  {isAuthenticated && userRole !== 'store' ? (
                    <button
                      type="button"
                      onClick={() => {
                        setProfileModalTab('merchant');
                        setIsProfileModalOpen(true);
                      }}
                      className="h-11 px-4 sm:px-5 rounded-xl bg-[#F5EBD8] hover:bg-white active:scale-95 text-[#14171C] font-bold text-xs sm:text-sm shadow-md border border-[#E5D3B3] flex items-center gap-2 whitespace-nowrap transition-all cursor-pointer"
                    >
                      <Store size={15} className="text-[#9A6E27] shrink-0" />
                      <span>{t('storefrontW1.heroCtaPartner')}</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        const el = document.getElementById('catalog');
                        if (el) el.scrollIntoView({ behavior: 'smooth' });
                      }}
                      className="h-11 px-4 sm:px-5 rounded-xl bg-[#F5EBD8] hover:bg-white active:scale-95 text-[#14171C] font-bold text-xs sm:text-sm shadow-md border border-[#E5D3B3] flex items-center gap-2 whitespace-nowrap transition-all cursor-pointer"
                    >
                      <ShoppingBag size={15} className="text-[#9A6E27] shrink-0" />
                      <span>{t('storefrontW1.heroCtaExplore')}</span>
                    </button>
                  )}
                </div>

                {/* Architectural Editorial Proof Strip inside Hero */}
                <div className="pt-5 mt-2 border-t border-white/20 grid grid-cols-3 gap-4 max-w-xl">
                  <div>
                    <span className="font-mono text-base sm:text-lg font-extrabold text-amber-200 block leading-tight">
                      {t('storefrontW1.heroStatLandmarks')}
                    </span>
                    <span className="text-[11px] text-stone-200/90 font-medium">
                      {t('storefrontW1.heroStatLandmarksSub')}
                    </span>
                  </div>
                  <div className="border-l border-white/15 pl-4">
                    <span className="font-mono text-base sm:text-lg font-extrabold text-white block leading-tight">
                      &lt; 1.2%
                    </span>
                    <span className="text-[11px] text-stone-200/90 font-medium">
                      {t('storefrontW1.heroStatAccuracySub')}
                    </span>
                  </div>
                  <div className="border-l border-white/15 pl-4">
                    <span className="font-mono text-base sm:text-lg font-extrabold text-emerald-300 block leading-tight">
                      0s Save
                    </span>
                    <span className="text-[11px] text-stone-200/90 font-medium">
                      {t('storefrontW1.heroStatPrivacySub')}
                    </span>
                  </div>
                </div>
              </div>

              {/* Right Column: Interactive Product Slide Preview */}
              <div
                className="lg:col-span-5 relative"
                onMouseEnter={() => setIsBannerPaused(true)}
                onMouseLeave={() => setIsBannerPaused(false)}
              >
                <div className="relative mx-auto max-w-md lg:max-w-none aspect-[4/5] rounded-3xl overflow-hidden shadow-2xl border border-white/15 bg-stone-900 group">
                  <img
                    src={HERO_PRODUCT_SLIDES[activeBannerSlide].imageUrl}
                    alt={t(HERO_PRODUCT_SLIDES[activeBannerSlide].titleKey)}
                    className="w-full h-full object-cover transition-transform duration-700 group-hover:scale-105"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/20 to-transparent" />

                  {/* Top Floating Match Badge — Dynamic size match when measured */}
                  <div className="absolute top-4 right-4 z-10 animate-in fade-in slide-in-from-top-2">
                    {isAuthenticated && hasBodyProfile && personalSizeSummary ? (
                      <div className="bg-emerald-600 text-white px-3 py-1.5 rounded-2xl shadow-xl flex items-center gap-1.5 text-xs font-mono font-black border border-emerald-400/40">
                        <CheckCircle2 size={14} />
                        <span>
                          {t('storefrontW1.heroFitReadyBadge', {
                            top: personalSizeSummary.topwear.asia,
                            pants: personalSizeSummary.bottomwear.asia,
                          })}
                        </span>
                      </div>
                    ) : (
                      <div className="bg-slate-900/85 backdrop-blur-md text-white px-3 py-1.5 rounded-2xl shadow-xl flex items-center gap-1.5 text-xs font-bold border border-white/20">
                        <Ruler size={13} className="text-blue-400" />
                        <span>{t('storefrontW1.heroIsoFittedBadge')}</span>
                      </div>
                    )}
                  </div>

                  {/* Slide Carousel Controls */}
                  <button
                    type="button"
                    onClick={() =>
                      setActiveBannerSlide(
                        (prev) => (prev - 1 + HERO_PRODUCT_SLIDES.length) % HERO_PRODUCT_SLIDES.length
                      )
                    }
                    className="absolute left-3 top-1/2 -translate-y-1/2 w-8 h-8 rounded-full bg-black/60 hover:bg-black text-white flex items-center justify-center backdrop-blur-sm transition-all cursor-pointer opacity-70 group-hover:opacity-100"
                    aria-label="Previous Slide"
                  >
                    <ChevronLeft size={16} />
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      setActiveBannerSlide((prev) => (prev + 1) % HERO_PRODUCT_SLIDES.length)
                    }
                    className="absolute right-3 top-1/2 -translate-y-1/2 w-8 h-8 rounded-full bg-black/60 hover:bg-black text-white flex items-center justify-center backdrop-blur-sm transition-all cursor-pointer opacity-70 group-hover:opacity-100"
                    aria-label="Next Slide"
                  >
                    <ChevronRight size={16} />
                  </button>

                  {/* Bottom Product Details Card */}
                  <div className="absolute bottom-4 left-4 right-4 p-4 rounded-2xl bg-black/55 backdrop-blur-md border border-white/20 text-white space-y-1">
                    <span className="text-[10px] font-mono uppercase tracking-wider text-amber-300 font-bold block">
                      {t(HERO_PRODUCT_SLIDES[activeBannerSlide].categoryTagKey)}
                    </span>
                    <h3 className="text-sm font-bold text-white leading-snug line-clamp-1">
                      {t(HERO_PRODUCT_SLIDES[activeBannerSlide].titleKey)}
                    </h3>
                    <div className="flex items-center justify-between pt-1">
                      <span className="text-xs text-amber-300 font-mono font-bold">
                        {HERO_PRODUCT_SLIDES[activeBannerSlide].price.toLocaleString('vi-VN')} ₫
                      </span>
                      {isAuthenticated && hasBodyProfile && personalSizeSummary ? (
                        <span className="text-[10px] font-mono text-emerald-300 bg-emerald-950/60 px-2 py-0.5 rounded-md border border-emerald-700/60 font-bold">
                          {t('storefrontW1.heroSuggestedTopPants', {
                            top: personalSizeSummary.topwear.asia,
                            pants: personalSizeSummary.bottomwear.asia,
                          })}
                        </span>
                      ) : (
                        <span className="text-[10px] text-slate-200 bg-slate-900/70 px-2 py-0.5 rounded-md border border-white/20 font-semibold">
                          {!isAuthenticated
                            ? t('storefrontW1.heroSignInForSize')
                            : t('storefrontW1.heroScanForSize')}
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Slide Indicators */}
                  <div className="absolute bottom-1 left-0 right-0 flex items-center justify-center gap-1.5 pb-1">
                    {HERO_PRODUCT_SLIDES.map((slide, idx) => (
                      <button
                        key={slide.id}
                        type="button"
                        onClick={() => setActiveBannerSlide(idx)}
                        className={`h-1.5 rounded-full transition-all cursor-pointer ${
                          activeBannerSlide === idx ? 'w-6 bg-white' : 'w-1.5 bg-white/40'
                        }`}
                        aria-label={`Slide ${idx + 1}`}
                      />
                    ))}
                  </div>

                </div>
              </div>

            </div>
          </div>
        </section>

      {/* ── BAND 4B: EXCLUSIVE 3D SIZING VOUCHER STRIP (CHAMPAGNE CREAM #F5EBD8) ── */}
      <section className="bg-[#F5EBD8]/75 border-b border-amber-200/80 py-5">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-3.5">
            <div className="flex items-center gap-2">
              <span className="px-2 py-0.5 rounded bg-[#14171C] text-amber-300 text-[10px] font-bold uppercase tracking-wider flex items-center gap-1">
                <Tag size={10} />
                <span>{t('storefrontW1.voucherStripBadge')}</span>
              </span>
              <h3 className="text-xs sm:text-sm font-extrabold text-slate-900">
                {t('storefrontW1.voucherStripHeading')}
              </h3>
            </div>
            <span className="text-[11px] font-medium text-slate-600">
              {t('storefrontW1.voucherStripHint')}
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {platformConfig.vouchers
              .filter(
                (v) =>
                  v.showOnStorefront &&
                  v.approvalStatus !== 'PENDING' &&
                  v.approvalStatus !== 'REJECTED' &&
                  getVoucherRuntimeMeta(v, locale).isUsableNow
              )
              .slice(0, 6)
              .map((v) => {
                const isCopied = copiedVoucherCode === v.code;
                const vMeta = getVoucherRuntimeMeta(v, locale);
                return (
                  <div
                    key={v.code}
                    onClick={() => handleCopyVoucher(v.code)}
                    className="bg-white rounded-xl border border-amber-200/90 hover:border-[#C8963E] p-3 flex items-center justify-between gap-3 shadow-2xs transition-all cursor-pointer group"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="font-mono text-xs font-black text-slate-950 tracking-wider">
                          {v.code}
                        </span>
                        <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                        {v.shopName ? (
                          <span className="text-[9.5px] font-bold px-1.5 py-0.5 rounded bg-amber-50 text-[#9A6E24] border border-amber-200 truncate max-w-[120px]">
                            {locale === 'en' ? `Shop: ${v.shopName}` : `Riêng: ${v.shopName}`}
                          </span>
                        ) : (
                          <span className="text-[9.5px] font-bold px-1.5 py-0.5 rounded bg-blue-50 text-blue-700 border border-blue-200">
                            {locale === 'en' ? 'Platform' : 'Toàn sàn'}
                          </span>
                        )}
                      </div>
                      <p className="text-xs font-bold text-slate-900 truncate mt-0.5">
                        {locale === 'en' ? v.titleEn : v.titleVi}
                      </p>
                      <p className="text-[10px] text-slate-500 truncate">
                        {locale === 'en' ? v.subEn : v.subVi}
                        {vMeta.expiresLabel ? ` · HSD: ${vMeta.expiresLabel}` : ''}
                      </p>
                    </div>
                    <button
                      type="button"
                      className={`px-2.5 py-1.5 rounded-lg text-[10px] font-bold flex items-center gap-1 flex-shrink-0 transition-colors cursor-pointer ${
                        isCopied
                          ? 'bg-emerald-600 text-white'
                          : 'bg-[#14171C] text-white group-hover:bg-blue-600'
                      }`}
                    >
                      {isCopied ? <Check size={11} /> : <Copy size={11} />}
                      <span>{isCopied ? t('storefrontW1.copiedBtn') : t('storefrontW1.copyBtn')}</span>
                    </button>
                  </div>
                );
              })}
          </div>
        </div>
      </section>

      {/* ── BAND 5: 2-COLUMN EDITORIAL CATALOG SECTION ── */}
      <main id="catalog" className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10 md:py-14 flex-1 w-full">

        {/* Editorial Section Heading */}
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 pb-6 mb-6 border-b border-slate-200">
          <div>
            <span className="text-[11px] font-bold uppercase tracking-[0.2em] text-blue-600">
              {t('storefrontW1.catalogTagline')}
            </span>
            <h2 className="font-display text-2xl sm:text-3xl font-bold text-[#14171C] tracking-tight mt-1">
              {t('storefrontW1.catalogHeading')}
            </h2>
            <p className="text-xs sm:text-sm text-slate-600 font-medium mt-1">
              {t('storefrontW1.catalogSubheading')}
            </p>
          </div>

          <div className="self-start md:self-auto flex items-center gap-2.5 flex-wrap">
            <button
              type="button"
              onClick={handleOpenVirtualStudio}
              className="flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#14171C] hover:bg-black text-white text-xs sm:text-sm font-bold shadow-sm transition-all cursor-pointer active:scale-95"
            >
              <Sparkles size={15} className="text-amber-400" />
              <span>{t('storefrontW1.heroCtaTryOn')}</span>
            </button>

            <a
              href="/dashboard"
              className="flex items-center gap-2 px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs sm:text-sm font-bold shadow-sm transition-all cursor-pointer active:scale-95"
            >
              <Camera size={15} className="text-white" />
              <span>{t('storefrontW1.topbarAiScanTitle')}</span>
            </a>
          </div>
        </div>

        {/* ── GUEST ONBOARDING BAR (When not authenticated) ── */}
        {!isAuthenticated && (
          <div className="mb-6 p-4 rounded-2xl bg-gradient-to-r from-blue-50/90 via-slate-50 to-white border border-blue-200/80 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-xl bg-blue-600 text-white flex items-center justify-center font-bold flex-shrink-0 shadow-xs">
                <Sparkles size={17} />
              </div>
              <div>
                <h4 className="text-xs sm:text-sm font-bold text-slate-900">
                  {t('storefrontW1.guestBannerTitle')}
                </h4>
                <p className="text-[11px] sm:text-xs text-slate-600 mt-0.5">
                  {t('storefrontW1.guestBannerDesc')}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2 w-full sm:w-auto flex-shrink-0">
              <button
                type="button"
                onClick={openSignIn}
                className="flex-1 sm:flex-none px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold shadow-xs transition-all cursor-pointer"
              >
                {t('storefrontW1.topbarLogin')}
              </button>
              <button
                type="button"
                onClick={handleOpenBiometrics}
                className="flex-1 sm:flex-none px-3.5 py-2 rounded-xl bg-white hover:bg-slate-100 text-slate-800 border border-slate-200 text-xs font-bold transition-all cursor-pointer"
              >
                {t('storefrontW1.guestBannerQuickMeasurements')}
              </button>
            </div>
          </div>
        )}

        {/* ── SUPER ADMIN COMMAND BAR (When browsing storefront as Admin) ── */}
        {userRole === 'admin' && (
          <div className="mb-6 p-4 rounded-2xl bg-gradient-to-r from-indigo-50 via-slate-50 to-white border-[1.5px] border-indigo-300 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 shadow-2xs">
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-xl bg-indigo-600 text-white flex items-center justify-center font-bold flex-shrink-0 shadow-xs">
                <ShieldCheck size={18} />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h4 className="text-xs sm:text-sm font-bold text-slate-950">
                    {t('storefrontW1.adminBarTitle')}
                  </h4>
                  <span className="px-2 py-0.5 rounded-full bg-indigo-100 text-indigo-800 border border-indigo-200 font-bold text-[10px]">
                    ADMIN
                  </span>
                </div>
                <p className="text-[11px] sm:text-xs text-slate-700 mt-0.5">
                  {t('storefrontW1.adminBarDesc')}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2 w-full sm:w-auto flex-shrink-0">
              <a
                href="/admin"
                className="flex-1 sm:flex-none px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold shadow-xs transition-all cursor-pointer flex items-center justify-center gap-1.5"
              >
                <ShieldCheck size={14} />
                <span>{t('storefrontW1.adminBarOpenPortal')}</span>
              </a>
            </div>
          </div>
        )}

        {/* ── STORE OWNER BANNER (When in Store Role) ── */}
        {userRole === 'store' && (
          <div className="mb-6 p-4 rounded-2xl bg-gradient-to-r from-amber-50 via-orange-50/60 to-white border border-amber-300 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-xl bg-amber-500 text-white flex items-center justify-center font-bold flex-shrink-0 shadow-xs">
                <Store size={18} />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h4 className="text-xs sm:text-sm font-bold text-slate-950">
                    {t('storefrontW1.storeBarTitle')}
                  </h4>
                  <span className="px-2 py-0.5 rounded-full bg-amber-200 text-amber-900 font-bold text-[10px]">
                    Shop Active
                  </span>
                </div>
                <p className="text-[11px] sm:text-xs text-slate-700 mt-0.5">
                  {t('storefrontW1.storeBarDesc')}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2 w-full sm:w-auto flex-shrink-0">
              <Link
                to="/shop"
                className="flex-1 sm:flex-none px-4 py-2.5 rounded-xl bg-[#14171C] hover:bg-blue-600 text-white text-xs font-bold shadow-xs transition-all cursor-pointer flex items-center justify-center gap-1.5"
              >
                <Plus size={14} />
                <span>{t('storefrontW1.storeBarOpenCenter')}</span>
                <ChevronRight size={14} />
              </Link>
            </div>
          </div>
        )}

        {/* ── MOBILE / TABLET SEARCH, CATEGORY PILLS & FILTER TOGGLE (< lg) ── */}
        <div className="lg:hidden space-y-3 mb-6">
          <div className="flex items-center h-11 px-3.5 rounded-xl bg-white border border-slate-300 focus-within:border-blue-600 focus-within:ring-2 focus-within:ring-blue-500/15 transition-all">
            <Search size={17} className="text-slate-400 mr-2 flex-shrink-0" />
            <input
              type="text"
              placeholder={t('storefrontW1.mobileSearchPlaceholder')}
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full h-full bg-transparent border-0 text-xs sm:text-sm font-medium text-slate-900 placeholder:text-slate-400 focus:outline-none"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="p-1 rounded-full text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
              >
                <X size={14} />
              </button>
            )}
          </div>

          <div className="flex items-center gap-1.5 overflow-x-auto pb-1 scrollbar-none">
            {[
              { id: 'all', label: t('storefrontW1.catAll'), count: categoryCounts.all },
              { id: 'shirt', label: t('storefrontW1.tabShirt'), count: categoryCounts.shirt },
              { id: 'polo', label: t('storefrontW1.tabPolo'), count: categoryCounts.polo },
              { id: 'pants', label: t('storefrontW1.tabPants'), count: categoryCounts.pants },
              { id: 'chinos', label: t('storefrontW1.tabChinos'), count: categoryCounts.chinos },
              { id: 'dress', label: t('storefrontW1.tabDress'), count: categoryCounts.dress },
              { id: 'blazer', label: t('storefrontW1.tabBlazer'), count: categoryCounts.blazer },
            ].map((cat) => {
              const isActive = activeCategory === cat.id;
              return (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => setActiveCategory(cat.id)}
                  className={`px-3.5 py-1.5 text-xs font-bold whitespace-nowrap rounded-full transition-all cursor-pointer flex items-center gap-1.5 ${
                    isActive
                      ? 'bg-[#14171C] text-white'
                      : 'bg-white border border-slate-200 text-slate-700 hover:border-slate-300'
                  }`}
                >
                  <span>{cat.label}</span>
                  <span className={`text-[10px] font-mono ${isActive ? 'text-slate-300' : 'text-slate-400'}`}>
                    {cat.count}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setIsFilterOpen(!isFilterOpen)}
              className={`py-2 px-3.5 rounded-xl border text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer ${
                isFilterOpen || activeFilterCount > 0
                  ? 'bg-[#14171C] text-white border-[#14171C]'
                  : 'bg-white text-slate-800 border-slate-200'
              }`}
            >
              <SlidersHorizontal size={14} />
              <span>{t('storefrontW1.filterBtn')}</span>
              {activeFilterCount > 0 && (
                <span className="w-4 h-4 rounded-full bg-blue-500 text-white text-[10px] font-black flex items-center justify-center">
                  {activeFilterCount}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={!isAuthenticated ? openSignIn : handleOpenBiometrics}
              className="py-2 px-3 rounded-xl bg-blue-50 border border-blue-200 text-blue-700 text-xs font-bold flex items-center gap-1.5 cursor-pointer truncate"
            >
              <Ruler size={13} />
              <span className="truncate">
                {isAuthenticated && hasBodyProfile
                  ? `${userBody.height_cm}cm · ${userBody.weight_kg}kg`
                  : t('storefrontW1.bodyProfileBtn')}
              </span>
            </button>
          </div>

          {isFilterOpen && (
            <div className="p-4 rounded-2xl bg-white border border-slate-200 shadow-sm space-y-4">
              <div className="flex items-center justify-between border-b border-slate-100 pb-2.5">
                <span className="text-xs font-bold uppercase tracking-wider text-slate-900">
                  {t('storefrontW1.filterTitle')}
                </span>
                <button
                  type="button"
                  onClick={handleResetAllFilters}
                  className="text-xs font-bold text-rose-600 hover:underline cursor-pointer"
                >
                  {t('storefrontW1.resetFilters')}
                </button>
              </div>

              {isAuthenticated && hasBodyProfile && (
                <label className="flex items-center gap-2 cursor-pointer select-none px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs">
                  <input
                    type="checkbox"
                    checked={filterByMyFitOnly}
                    onChange={(e) => setFilterByMyFitOnly(e.target.checked)}
                    className="w-4 h-4 rounded accent-blue-600 cursor-pointer"
                  />
                  <span className="font-bold text-slate-900">
                    {t('storefrontW1.filterMyFit')}
                  </span>
                </label>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <div>
                  <p className="font-bold text-slate-800 mb-1.5">{t('storefrontW1.priceRange')}</p>
                  <div className="flex flex-wrap gap-1.5">
                    {[
                      { id: 'all', label: t('storefrontW1.priceAll') },
                      { id: 'under-600', label: t('storefrontW1.priceUnder600') },
                      { id: '600-1000', label: t('storefrontW1.price600To1000') },
                      { id: 'above-1000', label: t('storefrontW1.priceAbove1000') },
                    ].map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => setPriceRange(p.id)}
                        className={`px-2.5 py-1.5 rounded-lg font-bold border cursor-pointer ${
                          priceRange === p.id ? 'bg-[#14171C] text-white border-[#14171C]' : 'bg-slate-50 text-slate-700 border-slate-200'
                        }`}
                      >
                        {p.label}
                      </button>
                    ))}
                  </div>
                </div>
                <div>
                  <p className="font-bold text-slate-800 mb-1.5">{t('storefrontW1.fabricTitle')}</p>
                  <div className="flex flex-wrap gap-1.5">
                    {[
                      { id: 'all', label: t('storefrontW1.fabricAll') },
                      { id: 'cotton', label: t('storefrontW1.fabricCotton') },
                      { id: 'silk', label: t('storefrontW1.fabricSilk') },
                      { id: 'wool', label: t('storefrontW1.fabricWool') },
                      { id: 'linen', label: t('storefrontW1.fabricLinen') },
                    ].map((f) => (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() => setFabricFilter(f.id)}
                        className={`px-2.5 py-1.5 rounded-lg font-bold border cursor-pointer ${
                          fabricFilter === f.id ? 'bg-blue-600 text-white border-blue-600' : 'bg-slate-50 text-slate-700 border-slate-200'
                        }`}
                      >
                        {f.label}
                      </button>
                    ))}
                  </div>
                </div>
                <div>
                  <p className="font-bold text-slate-800 mb-1.5">{t('storefrontW1.highlightHeading')}</p>
                  <div className="flex flex-wrap gap-1.5">
                    {[
                      { id: 'all', label: t('storefrontW1.highlightAll'), active: highlightFilter === 'all' && sortBy !== 'most-reviewed', onClick: () => { setHighlightFilter('all'); if (sortBy === 'bestseller' || sortBy === 'top-rated' || sortBy === 'most-reviewed') setSortBy('default'); } },
                      { id: 'bestseller', label: `${t('storefrontW1.highlightBestseller')} (${highlightCounts.bestseller})`, active: highlightFilter === 'bestseller', onClick: () => { setHighlightFilter('bestseller'); setSortBy('bestseller'); } },
                      { id: 'top-rated', label: `${t('storefrontW1.highlightTopRated')} (${highlightCounts.topRated})`, active: highlightFilter === 'top-rated', onClick: () => { setHighlightFilter('top-rated'); setSortBy('top-rated'); } },
                      { id: 'most-reviewed', label: t('storefrontW1.highlightMostReviewed'), active: highlightFilter === 'all' && sortBy === 'most-reviewed', onClick: () => { setHighlightFilter('all'); setSortBy('most-reviewed'); } },
                      { id: 'discount', label: `${t('storefrontW1.highlightDiscount')} (${highlightCounts.discount})`, active: highlightFilter === 'discount', onClick: () => { setHighlightFilter('discount'); } },
                    ].map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={opt.onClick}
                        className={`px-2.5 py-1.5 rounded-lg font-bold border cursor-pointer ${
                          opt.active ? 'bg-blue-600 text-white border-blue-600' : 'bg-slate-50 text-slate-700 border-slate-200'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>
                <div>
                  <p className="font-bold text-slate-800 mb-1.5">{t('storefrontW1.sizeLabel')}</p>
                  <div className="flex flex-wrap gap-1.5">
                    {['all', 'XS', 'S', 'M', 'L', 'XL', 'XXL'].map((sz) => (
                      <button
                        key={sz}
                        type="button"
                        onClick={() => setSizeFilter(sz)}
                        className={`px-2.5 py-1.5 rounded-lg font-mono font-bold border cursor-pointer ${
                          sizeFilter === sz ? 'bg-[#14171C] text-white border-[#14171C]' : 'bg-slate-50 text-slate-700 border-slate-200'
                        }`}
                      >
                        {sz === 'all' ? t('storefrontW1.allShort') : sz}
                      </button>
                    ))}
                  </div>
                </div>
                <div>
                  <p className="font-bold text-slate-800 mb-1.5">{t('storefrontW1.colorLabel')}</p>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setColorFilter('all')}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border cursor-pointer ${
                        colorFilter === 'all' ? 'bg-[#14171C] text-white border-[#14171C]' : 'bg-slate-50 text-slate-700 border-slate-200'
                      }`}
                    >
                      {t('storefrontW1.allShort')}
                    </button>
                    {availableColorFilters.map((col) => (
                      <button
                        key={col.hex}
                        type="button"
                        onClick={() => setColorFilter(col.hex)}
                        className={`w-6 h-6 rounded-full border cursor-pointer transition-transform ${
                          colorFilter === col.hex ? 'ring-2 ring-blue-600 ring-offset-2 scale-110 border-slate-400' : 'border-slate-300'
                        }`}
                        style={{ backgroundColor: col.hex }}
                        title={col.name}
                      />
                    ))}
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* ── 2-COLUMN WORKSPACE: LEFT FILTER + 3D BODY PROFILE (3 cols) | RIGHT PRODUCT GRID (9 cols) ── */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">

          {/* LEFT SIDEBAR: 3D BIOMETRIC PROFILE & CLEAN EDITORIAL FILTERS (Desktop sticky) */}
          <aside className="hidden lg:block lg:col-span-3 space-y-5 sticky top-[156px]">

            {/* Card 1: Compact 3D Body Profile Card */}
            <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-2xs space-y-3">
              <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-slate-100">
                <div className="flex items-center gap-2 min-w-0">
                  <span className={`w-2 h-2 rounded-full flex-shrink-0 ${isAuthenticated && hasBodyProfile ? 'bg-emerald-500' : 'bg-slate-300'}`} />
                  <h3 className="text-[11px] font-black uppercase tracking-wider text-slate-900 truncate">
                    {t('storefrontW1.sidebarBodyProfileTitle')}
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={!isAuthenticated ? openSignIn : handleOpenBiometrics}
                  className="text-[11px] font-bold text-blue-600 hover:text-blue-700 hover:underline cursor-pointer flex-shrink-0"
                >
                  {isAuthenticated && hasBodyProfile
                    ? t('storefrontW1.sidebarEditMeasurements')
                    : t('storefrontW1.setUpShort')}
                </button>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200/80">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 block">
                    {t('storefrontW1.sidebarHeight')}
                  </span>
                  <span className="font-mono text-sm font-black text-slate-900">
                    {isAuthenticated && hasBodyProfile ? `${userBody.height_cm} cm` : '— cm'}
                  </span>
                </div>
                <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200/80">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 block">
                    {t('storefrontW1.sidebarWeight')}
                  </span>
                  <span className="font-mono text-sm font-black text-slate-900">
                    {isAuthenticated && hasBodyProfile ? `${userBody.weight_kg} kg` : '— kg'}
                  </span>
                </div>
                <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200/80">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 block">
                    {t('storefrontW1.sidebarChest')}
                  </span>
                  <span className="font-mono text-sm font-black text-slate-900">
                    {isAuthenticated && hasBodyProfile ? `${userBody.chest_cm} cm` : '— cm'}
                  </span>
                </div>
                <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200/80">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 block">
                    {t('storefrontW1.sidebarWaist')}
                  </span>
                  <span className="font-mono text-sm font-black text-slate-900">
                    {isAuthenticated && hasBodyProfile ? `${userBody.waist_cm} cm` : '— cm'}
                  </span>
                </div>
              </div>

              {isAuthenticated && hasBodyProfile ? (
                <div className="space-y-2 pt-1">
                  {personalSizeSummary && (
                    <div className="flex items-center gap-1.5 text-[10px] font-mono font-bold">
                      <span className="px-2 py-0.5 rounded-md bg-blue-50 text-blue-800 border border-blue-200">
                        {t('storefrontW1.topSizeBadge', { size: personalSizeSummary.topwear.asia })}
                      </span>
                      <span className="px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-800 border border-emerald-200">
                        {t('storefrontW1.pantsSizeBadge', { size: personalSizeSummary.bottomwear.asia })}
                      </span>
                    </div>
                  )}
                  <label className="flex items-start gap-2 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={filterByMyFitOnly}
                      onChange={(e) => setFilterByMyFitOnly(e.target.checked)}
                      className="mt-0.5 w-4 h-4 rounded text-blue-600 border-slate-300 accent-blue-600 cursor-pointer flex-shrink-0"
                    />
                    <span className="text-[11px] font-bold text-slate-800 leading-snug">
                      {t('storefrontW1.filterMyFit')}
                    </span>
                  </label>
                </div>
              ) : (
                <div className="space-y-2 pt-1">
                  <Link
                    to="/dashboard"
                    className="w-full py-2 px-3 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold flex items-center justify-center gap-1.5 transition-colors shadow-2xs"
                  >
                    <Camera size={13} />
                    <span>{t('storefrontW1.scanBodyNowBtn')}</span>
                  </Link>
                  <button
                    type="button"
                    onClick={!isAuthenticated ? openSignIn : handleOpenBiometrics}
                    className="w-full py-2 px-3 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 border border-slate-200 text-xs font-bold flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                  >
                    <Ruler size={13} className="text-slate-600" />
                    <span>
                      {!isAuthenticated
                        ? t('storefrontW1.signInForFitBtn')
                        : t('storefrontW1.quickManualInputBtn')}
                    </span>
                  </button>
                </div>
              )}
            </div>

            {/* Card 2: Accordion-style Storefront Filters (Torano Rhythm) */}
            <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-2xs space-y-5">
              <div className="flex items-center justify-between border-b border-slate-100 pb-2.5">
                <span className="text-[11px] font-black uppercase tracking-wider text-slate-900 flex items-center gap-1.5">
                  <SlidersHorizontal size={13} className="text-blue-600" />
                  <span>{t('storefrontW1.productFiltersHeading')}</span>
                </span>
                {activeFilterCount > 0 && (
                  <button
                    type="button"
                    onClick={handleResetAllFilters}
                    className="text-[11px] font-bold text-rose-600 hover:underline cursor-pointer"
                  >
                    {t('storefrontW1.resetShort')}
                  </button>
                )}
              </div>

              {/* Filter Group A: Categories */}
              <div>
                <h4 className="text-xs font-extrabold text-slate-900 mb-2.5">
                  {t('storefrontW1.categoryLabel')}
                </h4>
                <div className="space-y-1.5">
                  {[
                    { id: 'all', label: t('storefrontW1.catAll'), count: categoryCounts.all },
                    { id: 'shirt', label: t('storefrontW1.tabShirt'), count: categoryCounts.shirt },
                    { id: 'polo', label: t('storefrontW1.tabPolo'), count: categoryCounts.polo },
                    { id: 'pants', label: t('storefrontW1.tabPants'), count: categoryCounts.pants },
                    { id: 'chinos', label: t('storefrontW1.tabChinos'), count: categoryCounts.chinos },
                    { id: 'dress', label: t('storefrontW1.tabDress'), count: categoryCounts.dress },
                    { id: 'blazer', label: t('storefrontW1.tabBlazer'), count: categoryCounts.blazer },
                  ].map((cat) => {
                    const isActive = activeCategory === cat.id;
                    return (
                      <button
                        key={cat.id}
                        type="button"
                        onClick={() => setActiveCategory(cat.id)}
                        className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-xs transition-colors cursor-pointer ${
                          isActive
                            ? 'bg-slate-900 text-white font-bold'
                            : 'text-slate-700 hover:bg-slate-100 font-medium'
                        }`}
                      >
                        <span className="truncate">{cat.label}</span>
                        <span className={`text-[10px] font-mono ${isActive ? 'text-slate-300' : 'text-slate-400'}`}>
                          {cat.count}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Filter Group A2: Highlights & Ranking (Bestseller, Top Rated, Most Reviewed, On Sale) */}
              <div className="pt-4 border-t border-slate-100">
                <h4 className="text-xs font-extrabold text-slate-900 mb-2.5">
                  {t('storefrontW1.highlightHeading')}
                </h4>
                <div className="space-y-1.5">
                  {[
                    {
                      id: 'bestseller',
                      label: t('storefrontW1.highlightBestseller'),
                      count: highlightCounts.bestseller,
                      active: highlightFilter === 'bestseller',
                      onClick: () => {
                        if (highlightFilter === 'bestseller') {
                          setHighlightFilter('all');
                          if (sortBy === 'bestseller') setSortBy('default');
                        } else {
                          setHighlightFilter('bestseller');
                          setSortBy('bestseller');
                        }
                      },
                    },
                    {
                      id: 'top-rated',
                      label: t('storefrontW1.highlightTopRated'),
                      count: highlightCounts.topRated,
                      active: highlightFilter === 'top-rated',
                      onClick: () => {
                        if (highlightFilter === 'top-rated') {
                          setHighlightFilter('all');
                          if (sortBy === 'top-rated') setSortBy('default');
                        } else {
                          setHighlightFilter('top-rated');
                          setSortBy('top-rated');
                        }
                      },
                    },
                    {
                      id: 'most-reviewed',
                      label: t('storefrontW1.highlightMostReviewed'),
                      count: null,
                      active: highlightFilter === 'all' && sortBy === 'most-reviewed',
                      onClick: () => {
                        if (sortBy === 'most-reviewed') {
                          setSortBy('default');
                        } else {
                          setHighlightFilter('all');
                          setSortBy('most-reviewed');
                        }
                      },
                    },
                    {
                      id: 'discount',
                      label: t('storefrontW1.highlightDiscount'),
                      count: highlightCounts.discount,
                      active: highlightFilter === 'discount',
                      onClick: () => {
                        setHighlightFilter(highlightFilter === 'discount' ? 'all' : 'discount');
                      },
                    },
                  ].map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={opt.onClick}
                      className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-xs transition-colors cursor-pointer ${
                        opt.active
                          ? 'bg-blue-600 text-white font-bold shadow-2xs'
                          : 'text-slate-700 hover:bg-slate-100 font-medium'
                      }`}
                    >
                      <span className="truncate">{opt.label}</span>
                      {opt.count !== null && (
                        <span className={`text-[10px] font-mono ${opt.active ? 'text-blue-100' : 'text-slate-400'}`}>
                          {opt.count}
                        </span>
                      )}
                    </button>
                  ))}
                </div>
              </div>

              {/* FitVision Mall & Preferred Shop Toggles */}
              <div className="pt-3 border-t border-slate-100 space-y-2">
                <label className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-rose-50/80 border border-rose-200 text-xs cursor-pointer select-none">
                  <div className="flex items-center gap-1.5">
                    <span className="px-1.5 py-0.5 rounded bg-rose-600 text-white text-[9px] font-black uppercase">
                      MALL
                    </span>
                    <span className="font-bold text-rose-900">
                      {t('storefrontW1.mallOfficialOnly')}
                    </span>
                  </div>
                  <input
                    type="checkbox"
                    checked={mallOnly}
                    onChange={(e) => {
                      setMallOnly(e.target.checked);
                      if (e.target.checked) setPreferredOnly(false);
                    }}
                    className="accent-rose-600 cursor-pointer"
                  />
                </label>
                <label className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-amber-50/80 border border-amber-200 text-xs cursor-pointer select-none">
                  <div className="flex items-center gap-1.5">
                    <span className="px-1.5 py-0.5 rounded bg-amber-500 text-white text-[9px] font-black uppercase">
                      ★
                    </span>
                    <span className="font-bold text-amber-950">
                      {locale === 'en' ? 'Preferred Shops only' : 'Chỉ xem Shop Yêu Thích'}
                    </span>
                  </div>
                  <input
                    type="checkbox"
                    checked={preferredOnly}
                    onChange={(e) => {
                      setPreferredOnly(e.target.checked);
                      if (e.target.checked) setMallOnly(false);
                    }}
                    className="accent-amber-600 cursor-pointer"
                  />
                </label>
              </div>

              {/* Filter Group B: Fabric Material */}
              <div className="pt-4 border-t border-slate-100">
                <h4 className="text-xs font-extrabold text-slate-900 mb-2.5">
                  {t('storefrontW1.fabricTitleShort')}
                </h4>
                <div className="space-y-1.5">
                  {[
                    { id: 'all', label: t('storefrontW1.fabricAll') },
                    { id: 'cotton', label: t('storefrontW1.fabricCotton') },
                    { id: 'silk', label: t('storefrontW1.fabricSilk') },
                    { id: 'wool', label: t('storefrontW1.fabricWool') },
                    { id: 'linen', label: t('storefrontW1.fabricLinen') },
                  ].map((f) => (
                    <label
                      key={f.id}
                      className="flex items-center gap-2 px-1 py-0.5 text-xs text-slate-700 hover:text-slate-950 cursor-pointer select-none"
                    >
                      <input
                        type="radio"
                        name="fabricFilter"
                        checked={fabricFilter === f.id}
                        onChange={() => setFabricFilter(f.id)}
                        className="accent-blue-600 cursor-pointer"
                      />
                      <span className={fabricFilter === f.id ? 'font-bold text-blue-700' : 'font-medium'}>
                        {f.label}
                      </span>
                    </label>
                  ))}
                </div>
              </div>

              {/* Filter Group C: Size Chips */}
              <div className="pt-4 border-t border-slate-100">
                <div className="flex items-center justify-between mb-2.5">
                  <h4 className="text-xs font-extrabold text-slate-900">
                    {t('storefrontW1.sizeLabel')}
                  </h4>
                  {sizeFilter !== 'all' && (
                    <button
                      type="button"
                      onClick={() => setSizeFilter('all')}
                      className="text-[10px] font-bold text-blue-600 hover:underline cursor-pointer"
                    >
                      {t('storefrontW1.clearShort')}
                    </button>
                  )}
                </div>
                <div className="grid grid-cols-3 gap-1.5">
                  {['XS', 'S', 'M', 'L', 'XL', 'XXL'].map((sz) => {
                    const isSelected = sizeFilter === sz;
                    return (
                      <button
                        key={sz}
                        type="button"
                        onClick={() => setSizeFilter(isSelected ? 'all' : sz)}
                        className={`py-1.5 rounded-lg text-[11px] font-mono font-bold border transition-all cursor-pointer ${
                          isSelected
                            ? 'bg-[#14171C] text-white border-[#14171C] shadow-xs'
                            : 'bg-slate-50 text-slate-700 border-slate-200 hover:border-slate-400'
                        }`}
                      >
                        {sz}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Filter Group D: Color Swatches */}
              <div className="pt-4 border-t border-slate-100">
                <div className="flex items-center justify-between mb-2.5">
                  <h4 className="text-xs font-extrabold text-slate-900">
                    {t('storefrontW1.colorLabel')}
                  </h4>
                  {colorFilter !== 'all' && (
                    <button
                      type="button"
                      onClick={() => setColorFilter('all')}
                      className="text-[10px] font-bold text-blue-600 hover:underline cursor-pointer"
                    >
                      {t('storefrontW1.allShort')}
                    </button>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-2.5">
                  {availableColorFilters.map((col) => {
                    const isSelected = colorFilter === col.hex;
                    return (
                      <button
                        key={col.hex}
                        type="button"
                        onClick={() => setColorFilter(isSelected ? 'all' : col.hex)}
                        className={`w-6 h-6 rounded-full border cursor-pointer transition-all ${
                          isSelected
                            ? 'ring-2 ring-blue-600 ring-offset-2 scale-110 border-slate-500'
                            : 'border-slate-300 hover:scale-105'
                        }`}
                        style={{ backgroundColor: col.hex }}
                        title={col.name}
                      />
                    );
                  })}
                </div>
              </div>

              {/* Filter Group E: Price Range */}
              <div className="pt-4 border-t border-slate-100">
                <h4 className="text-xs font-extrabold text-slate-900 mb-2.5">
                  {t('storefrontW1.priceRange')}
                </h4>
                <div className="space-y-1.5">
                  {[
                    { id: 'all', label: t('storefrontW1.priceAll') },
                    { id: 'under-600', label: t('storefrontW1.priceUnder600') },
                    { id: '600-1000', label: t('storefrontW1.price600To1000') },
                    { id: 'above-1000', label: t('storefrontW1.priceAbove1000') },
                  ].map((p) => (
                    <label
                      key={p.id}
                      className="flex items-center gap-2 px-1 py-0.5 text-xs text-slate-700 hover:text-slate-950 cursor-pointer select-none"
                    >
                      <input
                        type="radio"
                        name="priceRangeFilter"
                        checked={priceRange === p.id}
                        onChange={() => setPriceRange(p.id)}
                        className="accent-[#14171C] cursor-pointer"
                      />
                      <span className={priceRange === p.id ? 'font-bold text-slate-950' : 'font-medium'}>
                        {p.label}
                      </span>
                    </label>
                  ))}
                </div>
              </div>
            </div>
          </aside>

          {/* RIGHT MAIN CATALOG AREA (9 cols) */}
          <div className="lg:col-span-9 space-y-5">

            {/* PERSONALIZED FIT PICKS: Strictly shown ONLY after customer has measured/saved 3D body profile */}
            {isAuthenticated && hasBodyProfile && personalizedPicks.length > 0 && (
              <section
                aria-label={t('storefrontW1.personalizedAria')}
                className="rounded-3xl bg-white border-2 border-[#E5D3B3] p-4 sm:p-5 shadow-sm space-y-4"
              >
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-slate-100">
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[#14171C] text-[#F5EBD8] text-[10px] font-black uppercase tracking-wider">
                        <Sparkles size={11} />
                        <span>
                          {t('storefrontW1.personalizedBadge')}
                        </span>
                      </span>
                      <span className="text-[11px] font-mono font-bold text-slate-600">
                        {t('storefrontW1.personalizedStats', {
                          height: userBody.height_cm,
                          weight: userBody.weight_kg,
                          chest: userBody.chest_cm,
                          waist: userBody.waist_cm,
                        })}
                      </span>
                    </div>
                    {personalSizeSummary && (
                      <p className="text-xs text-slate-600 font-medium mt-1.5 flex items-center gap-2 flex-wrap">
                        <span>{t('storefrontW1.recommendedSizesLabel')}</span>
                        <strong className="px-2 py-0.5 rounded-md bg-blue-50 text-blue-800 border border-blue-200 font-mono text-[11px]">
                          {t('storefrontW1.recommendedTopwear', { size: personalSizeSummary.topwear.asia })}
                        </strong>
                        <strong className="px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-800 border border-emerald-200 font-mono text-[11px]">
                          {t('storefrontW1.recommendedBottomwear', {
                            size: personalSizeSummary.bottomwear.asia,
                            waistInches: personalSizeSummary.bottomwear.waist_inches,
                          })}
                        </strong>
                      </p>
                    )}
                  </div>

                  <Link
                    to="/dashboard"
                    className="inline-flex items-center gap-1.5 text-xs font-bold text-blue-600 hover:text-blue-700 hover:underline shrink-0"
                  >
                    <Camera size={13} />
                    <span>{t('storefrontW1.rescan3dLink')}</span>
                    <ChevronRight size={13} />
                  </Link>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                  {personalizedPicks.map((item) => {
                    const price = item.sale_price ?? item.price;
                    return (
                      <div
                        key={`rec-${item.id}`}
                        className="rounded-2xl border border-slate-200 bg-[#FAFAF8] hover:border-[#14171C] hover:bg-white p-2.5 flex items-center gap-3 transition-all shadow-2xs group"
                      >
                        <div
                          onClick={() => handleOpenAnalysis(item)}
                          className="w-16 h-20 rounded-xl overflow-hidden bg-slate-100 flex-shrink-0 cursor-pointer relative"
                        >
                          <img
                            src={item.image_url}
                            alt={getProductName(item)}
                            className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                          />
                        </div>
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex items-center justify-between gap-1">
                            <span className="text-[10px] font-black uppercase text-slate-500 truncate">
                              {item.brand_name}
                            </span>
                            <span className="px-1.5 py-0.5 rounded-full bg-emerald-600 text-white font-mono text-[10px] font-black shrink-0">
                              {item.fitResult.match_percentage}%
                            </span>
                          </div>
                          <h4
                            onClick={() => handleOpenAnalysis(item)}
                            className="text-xs font-extrabold text-slate-900 line-clamp-1 cursor-pointer hover:text-blue-600"
                          >
                            {getProductName(item)}
                          </h4>
                          <div className="flex items-center justify-between gap-1.5 pt-0.5">
                            <span className="text-xs font-mono font-black text-[#14171C]">
                              {price.toLocaleString('vi-VN')} ₫
                            </span>
                            <button
                              type="button"
                              onClick={(e) => handleAddToCart(item, item.recommendedVariant, false, e.currentTarget)}
                              className="px-2 py-1 rounded-lg bg-[#14171C] hover:bg-blue-600 text-white font-mono text-[10px] font-bold transition-colors cursor-pointer shrink-0"
                            >
                              + Size {item.fitResult.recommended_size}
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>
            )}

            {/* Catalog Header Bar: Result Count + Active Search Tag + Sort Select */}
            <div className="bg-white rounded-2xl border border-slate-200 px-4 py-3 flex flex-wrap items-center justify-between gap-3 shadow-2xs">
              <div className="flex items-center gap-2.5 flex-wrap">
                <span className="text-xs font-bold text-slate-800">
                  {t('storefrontW1.showingResults', { count: filteredProducts.length })}
                </span>
                {isAuthenticated && hasBodyProfile && (
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-mono font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                    ISO 8559 Active
                  </span>
                )}
                {searchQuery && (
                  <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-blue-50 border border-blue-200 text-xs font-bold text-blue-800">
                    <span>{t('storefrontW1.searchingFor')} "{searchQuery}"</span>
                    <button
                      type="button"
                      onClick={() => setSearchQuery('')}
                      className="p-0.5 rounded-full hover:bg-blue-200 text-blue-600 cursor-pointer"
                    >
                      <X size={12} />
                    </button>
                  </div>
                )}
              </div>

              <div className="flex items-center gap-2">
                {activeFilterCount > 0 && (
                  <button
                    type="button"
                    onClick={handleResetAllFilters}
                    className="hidden sm:inline-flex text-xs font-bold text-rose-600 hover:underline cursor-pointer mr-1"
                  >
                    {t('storefrontW1.clearFiltersCount', { count: activeFilterCount })}
                  </button>
                )}
                <select
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value)}
                  className="py-1.5 px-3 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold text-slate-800 focus:outline-none focus:border-blue-600 cursor-pointer"
                >
                  <option value="default">{t('storefrontW1.sortDefault')}</option>
                  <option value="bestseller">{t('storefrontW1.sortBestseller')}</option>
                  <option value="top-rated">{t('storefrontW1.sortTopRated')}</option>
                  <option value="most-reviewed">{t('storefrontW1.sortMostReviewed')}</option>
                  <option value="newest">{t('storefrontW1.sortNewest')}</option>
                  <option value="fit-desc">{t('storefrontW1.sortFitDesc')}</option>
                  <option value="price-asc">{t('storefrontW1.sortPriceAsc')}</option>
                  <option value="price-desc">{t('storefrontW1.sortPriceDesc')}</option>
                </select>
              </div>
            </div>

            {/* 3-COLUMN HARMONIOUS PRODUCT GRID */}
            {filteredProducts.length === 0 ? (
              <div className="text-center py-20 bg-white rounded-2xl border border-slate-200 p-8 space-y-3">
                <SlidersHorizontal size={36} className="mx-auto text-slate-300" />
                <h3 className="text-base font-extrabold text-slate-900">
                  {t('storefrontW1.emptyTitle')}
                </h3>
                <p className="text-xs text-slate-600 max-w-sm mx-auto font-medium">
                  {t('storefrontW1.emptyDesc')}
                </p>
                <button
                  type="button"
                  onClick={handleResetAllFilters}
                  className="mt-2 px-4 py-2 rounded-xl bg-[#14171C] text-white text-xs font-bold hover:bg-black cursor-pointer"
                >
                  {t('storefrontW1.resetAllFilters')}
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-2 md:grid-cols-3 gap-5">
                {filteredProducts.map((product) => {
                  const fit = product.fitResult;
                  const isPerfect = fit.match_percentage >= 95;
                  const activeColorHex = previewColorMap[product.id]?.colorHex;

                  // Unique variants by size_label for always-visible Size Picker
                  const sizeVariants = product.variants.filter(
                    (v, idx, arr) => arr.findIndex((x) => x.size_label === v.size_label) === idx
                  );
                  // Unique color swatches
                  const colorSwatches = product.variants.filter(
                    (v, idx, arr) => arr.findIndex((x) => x.color_hex === v.color_hex) === idx
                  );

                  const activeSizeLabel =
                    selectedSizeByProduct[product.id] ||
                    (isAuthenticated && hasBodyProfile
                      ? product.recommendedVariant.size_label
                      : sizeVariants[0]?.size_label);

                  const cardActiveVariant =
                    (activeColorHex &&
                      product.variants.find(
                        (v) => v.color_hex === activeColorHex && v.size_label === activeSizeLabel
                      )) ||
                    product.variants.find((v) => v.size_label === activeSizeLabel) ||
                    product.recommendedVariant ||
                    product.variants[0];

                  return (
                    <div
                      key={product.id}
                      className="group bg-white rounded-2xl border border-slate-200/90 hover:border-slate-300 overflow-hidden shadow-2xs hover:shadow-lg transition-all duration-300 flex flex-col justify-between"
                    >
                      {/* Top: Product Media */}
                      <div className="relative aspect-[3/4] bg-slate-100 overflow-hidden">
                        <img
                          src={previewColorMap[product.id]?.imageUrl || product.image_url}
                          alt={getProductName(product)}
                          onClick={() => handleOpenAnalysis(product)}
                          className="w-full h-full object-cover object-top transition-transform duration-500 group-hover:scale-105 cursor-pointer"
                          loading="lazy"
                        />
                        {!previewColorMap[product.id]?.imageUrl && product.secondary_image_url && (
                          <img
                            src={product.secondary_image_url}
                            alt=""
                            onClick={() => handleOpenAnalysis(product)}
                            className="absolute inset-0 w-full h-full object-cover object-top opacity-0 group-hover:opacity-100 transition-opacity duration-500 cursor-pointer"
                            loading="lazy"
                          />
                        )}

                        {/* Brand & Official Mall Tag Top Left */}
                        <div className="absolute top-2.5 left-2.5 pointer-events-none flex items-center gap-1 flex-wrap">
                          {(product.is_mall || product.shop_tier === 'MALL') ? (
                            <span
                              title={locale === 'en' ? 'Verified FitVision Mall Official Store' : 'Gian hàng chính hãng đã xác thực FitVision Mall'}
                              className="px-1.5 py-0.5 rounded bg-rose-600 text-white text-[9px] font-black uppercase tracking-wider shadow-2xs"
                            >
                              MALL
                            </span>
                          ) : product.shop_tier === 'PREFERRED' ? (
                            <span
                              title={locale === 'en' ? 'Preferred Shop (High ratings & fast response)' : 'Shop Yêu Thích (Đánh giá cao & phản hồi nhanh)'}
                              className="px-1.5 py-0.5 rounded bg-amber-500 text-white text-[9px] font-black uppercase tracking-wider shadow-2xs"
                            >
                              ★ {locale === 'en' ? 'Preferred' : 'Yêu Thích'}
                            </span>
                          ) : null}
                          <Link
                            to={`/stores/${encodeURIComponent(product.brand_name)}`}
                            onClick={(e) => e.stopPropagation()}
                            title={t('storefrontW1.viewStoreTitle', { brand: product.brand_name })}
                            className="pointer-events-auto px-2 py-0.5 rounded text-[10px] font-black uppercase tracking-wider bg-white/95 hover:bg-blue-50 text-slate-900 hover:text-blue-700 shadow-2xs border border-slate-200/80 transition-colors"
                          >
                            {product.brand_name}
                          </Link>
                          {product.video_url && (
                            <span className="px-1.5 py-0.5 rounded bg-black/80 text-white text-[9px] font-bold shadow-2xs">
                              ▶ Video
                            </span>
                          )}
                        </div>

                        {/* Fit Score Top Right (Authenticated + Biometrics only; ISO 8559 badge for visitors) */}
                        <div className="absolute top-2.5 right-2.5 pointer-events-none">
                          {isAuthenticated && hasBodyProfile ? (
                            <div
                              className={`px-2.5 py-0.5 rounded-full text-[10px] font-mono font-black flex items-center gap-1 shadow-md ${
                                isPerfect ? 'bg-emerald-600 text-white' : 'bg-blue-600 text-white'
                              }`}
                            >
                              <Sparkles size={10} />
                              <span>{fit.match_percentage}% {t('storefrontW1.fitMatchWord')}</span>
                            </div>
                          ) : (
                            <div className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-[#14171C]/85 text-white backdrop-blur flex items-center gap-1 border border-white/15">
                              <Ruler size={10} className="text-blue-300" />
                              <span>ISO 8559</span>
                            </div>
                          )}
                        </div>
                      </div>

                      {/* Bottom: Clean Editorial Metadata, Swatches, 3D Fit & Add to Cart */}
                      <div className="p-3.5 sm:p-4 flex-1 flex flex-col justify-between space-y-3">
                        <div className="space-y-1.5">
                          <h4
                            onClick={() => handleOpenAnalysis(product)}
                            className="font-bold text-xs sm:text-sm text-slate-900 line-clamp-2 leading-snug group-hover:text-blue-600 transition-colors cursor-pointer"
                          >
                            {getProductName(product)}
                          </h4>

                          <button
                            type="button"
                            onClick={() => handleOpenAnalysis(product)}
                            className="inline-flex items-center gap-1 flex-wrap text-[11px] text-slate-600 hover:text-blue-600 bg-transparent border-0 p-0 cursor-pointer"
                          >
                            {(product.reviews_count || 0) > 0 ? (
                              <>
                                <Star size={11} className="fill-amber-400 text-amber-400" />
                                <span className="font-bold text-slate-800">{Number(product.rating || 0).toFixed(1)}</span>
                                <span className="text-slate-400">({t('storefrontW1.reviewsCount', { count: product.reviews_count })})</span>
                              </>
                            ) : (
                              <span className="text-slate-400">
                                {locale === 'en' ? 'No reviews yet' : 'Chưa có đánh giá'}
                              </span>
                            )}
                            {(product.sold_count || 0) > 0 && (
                              <span className="text-slate-500 font-medium">
                                · {t('storefrontW1.soldCountLabel', { count: product.sold_count })}
                              </span>
                            )}
                          </button>

                          {/* Price + Color Swatch Dots Row */}
                          <div className="flex items-center justify-between gap-2 pt-0.5">
                            <div className="flex items-baseline gap-1.5 flex-wrap">
                              {product.sale_price ? (
                                <>
                                  <span className="font-black text-slate-950 text-xs sm:text-sm">
                                    {product.sale_price.toLocaleString('vi-VN')} ₫
                                  </span>
                                  <span className="text-[11px] text-slate-400 line-through font-medium">
                                    {product.price.toLocaleString('vi-VN')} ₫
                                  </span>
                                </>
                              ) : (
                                <span className="font-black text-slate-950 text-xs sm:text-sm">
                                  {product.price.toLocaleString('vi-VN')} ₫
                                </span>
                              )}
                            </div>

                            <div className="flex items-center gap-1 flex-shrink-0" title={getProductFabric(product)}>
                              {colorSwatches.slice(0, 6).map((sw) => {
                                const isActiveSwatch = previewColorMap[product.id]?.colorHex === sw.color_hex;
                                return (
                                  <button
                                    key={sw.id}
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setPreviewColorMap((prev) => ({
                                        ...prev,
                                        [product.id]: {
                                          colorHex: sw.color_hex,
                                          imageUrl: sw.image_url || product.image_url,
                                        },
                                      }));
                                    }}
                                    className={`w-3.5 h-3.5 rounded-full border shadow-2xs cursor-pointer transition-transform hover:scale-125 ${
                                      isActiveSwatch ? 'ring-2 ring-blue-600 ring-offset-1 border-white' : 'border-slate-300'
                                    }`}
                                    style={{ backgroundColor: sw.color_hex }}
                                    title={sw.color_name}
                                  />
                                );
                              })}
                            </div>
                          </div>
                        </div>

                        {/* Compact 1-line AI Fit Insight + Free Size Picker */}
                        <div
                          onClick={() => handleOpenAnalysis(product)}
                          className="px-2.5 py-2 rounded-xl bg-slate-50 hover:bg-blue-50/70 border border-slate-200/80 hover:border-blue-200 text-[11px] transition-colors cursor-pointer flex items-center justify-between gap-2"
                          title={t('storefrontW1.viewAnalysisTitle')}
                        >
                          {isAuthenticated && hasBodyProfile ? (
                            <>
                              <span className="text-slate-700 font-medium truncate">
                                <strong className="text-blue-700 font-mono">
                                  {t('storefrontW1.bestSizeLabel', { size: fit.recommended_size })}
                                </strong>
                                {' · '}
                                {locale === 'en' && fit.advisor_advice_en ? fit.advisor_advice_en : fit.advisor_advice_vi}
                              </span>
                              <ChevronRight size={13} className="text-blue-600 flex-shrink-0" />
                            </>
                          ) : (
                            <>
                              <span className="text-slate-600 font-semibold truncate">
                                {!isAuthenticated
                                  ? t('storefrontW1.signInForAdvice')
                                  : t('storefrontW1.addProfileForAdvice')}
                              </span>
                              <ChevronRight size={13} className="text-slate-400 flex-shrink-0" />
                            </>
                          )}
                        </div>

                        {/* Always-visible Size Picker: Suggested vs Manual Choice */}
                        {sizeVariants.length > 0 && (
                          <div className="space-y-1">
                            <div className="flex items-center justify-between text-[10px]">
                              <span className="font-bold text-slate-500 uppercase tracking-wider">
                                {t('storefrontW1.pickSizeLabel')}
                              </span>
                              {isAuthenticated && hasBodyProfile && (
                                <span className="font-semibold text-emerald-700">
                                  ★ {t('storefrontW1.aiFitSizeLabel', { size: fit.recommended_size })}
                                </span>
                              )}
                            </div>
                            <div className="flex flex-wrap gap-1">
                              {sizeVariants.slice(0, 6).map((sv) => {
                                const isChosen = sv.size_label === activeSizeLabel;
                                const isRec = isAuthenticated && hasBodyProfile && sv.size_label === fit.recommended_size;
                                return (
                                  <button
                                    key={sv.id}
                                    type="button"
                                    onClick={() =>
                                      setSelectedSizeByProduct((prev) => ({
                                        ...prev,
                                        [product.id]: sv.size_label,
                                      }))
                                    }
                                    className={`px-2 py-1 rounded-lg text-[10px] font-mono font-bold border transition-all cursor-pointer ${
                                      isChosen
                                        ? 'bg-[#14171C] text-white border-[#14171C] shadow-2xs'
                                        : isRec
                                          ? 'bg-emerald-50 text-emerald-800 border-emerald-400 hover:border-emerald-600'
                                          : 'bg-white text-slate-700 border-slate-200 hover:border-slate-400'
                                    }`}
                                    title={
                                      isRec
                                        ? t('storefrontW1.recSizeTooltip', { size: sv.size_label })
                                        : t('storefrontW1.chooseSizeTooltip', { size: sv.size_label })
                                    }
                                  >
                                    {sv.size_label}{isRec ? '★' : ''}
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        )}

                        {/* Card Actions: Phân tích 3D + Thử 3D + Lưu giỏ hàng + Mua ngay 1 SP */}
                        <div className="pt-2 border-t border-slate-100 flex flex-wrap sm:flex-nowrap items-center justify-between gap-1.5">
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() => handleOpenAnalysis(product)}
                              className="p-1.5 sm:p-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 transition-colors cursor-pointer"
                              title={t('storefrontW1.viewAnalysisShortTitle')}
                            >
                              <Ruler size={14} className="text-blue-600" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleOpenVirtualStudio(product)}
                              className="p-1.5 sm:p-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 transition-colors cursor-pointer"
                              title={t('storefrontW1.tryInStudioTitle')}
                            >
                              <Sparkles size={14} className="text-purple-600" />
                            </button>
                          </div>

                          <div className="flex-1 flex items-center gap-1 sm:gap-1.5 min-w-[120px]">
                            <button
                              type="button"
                              onClick={(e) =>
                                handleAddToCart(product, cardActiveVariant, false, e.currentTarget)
                              }
                              className={`py-1.5 sm:py-2 px-2 sm:px-2.5 rounded-xl border text-[10px] sm:text-[11px] font-bold transition-all duration-200 flex items-center justify-center gap-1 cursor-pointer whitespace-nowrap active:scale-95 ${
                                justAddedKey === `${product.id}:${cardActiveVariant.id}`
                                  ? 'bg-emerald-50 border-emerald-400 text-emerald-700 scale-[1.03]'
                                  : 'bg-slate-100 hover:bg-slate-200 text-[#14171C] border-slate-300'
                              }`}
                              title={t('storefrontW1.saveSizeToCartTitle', { size: cardActiveVariant.size_label })}
                            >
                              {justAddedKey === `${product.id}:${cardActiveVariant.id}` ? (
                                <Check size={12} className="text-emerald-600" />
                              ) : (
                                <Plus size={12} />
                              )}
                              <span>{t('storefrontW1.cartBtnShort')}</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => handleQuickBuy(product, cardActiveVariant)}
                              className="flex-1 py-1.5 sm:py-2 px-2 sm:px-2.5 rounded-xl bg-[#14171C] hover:bg-blue-600 active:scale-95 text-white text-[10px] sm:text-[11px] font-bold transition-all duration-200 flex items-center justify-center gap-1 cursor-pointer whitespace-nowrap min-w-0"
                              title={t('storefrontW1.quickBuySizeTitle', { size: cardActiveVariant.size_label })}
                            >
                              <ShoppingBag size={12} className="text-white shrink-0" />
                              <span className="truncate">
                                {t('storefrontW1.buySizeShort', { size: cardActiveVariant.size_label })}
                              </span>
                            </button>
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
            <StoreLookbookComboSection
              locale={locale}
              combos={publicCombos}
              loading={combosLoading}
              onOpenVirtualStudio={() => handleOpenVirtualStudio()}
              onAddComboToCart={handleAddComboToCart}
            />
          </div>
        </div>
      </main>

      <StoreTechnologyAndFooter
        locale={locale}
        t={t}
        onOpenBiometrics={handleOpenBiometrics}
        onOpenOnboarding={openOnboarding}
      />
      </div> {/* End Right Main Content Area */}

      {/* ── MOBILE BOTTOM THUMB NAVIGATION BAR (UI/UX PRO MAX PRIORITY 2) ── */}
      <nav aria-label="Mobile Navigation" className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 backdrop-blur-md border-t border-stone-200 px-1.5 py-1.5 grid grid-cols-5 items-center shadow-lg">
        <button
          type="button"
          onClick={() => setActiveCategory('all')}
          className="flex flex-col items-center gap-1 text-[10px] font-medium text-stone-600 hover:text-blue-600 w-full min-w-0 px-0.5 min-h-[44px] justify-center bg-transparent border-0 cursor-pointer"
        >
          <Scissors size={18} />
          <span className="truncate max-w-full">{t('storefrontW1.mobileExplore')}</span>
        </button>

        <button
          type="button"
          onClick={handleOpenBiometrics}
          className="flex flex-col items-center gap-1 text-[10px] font-medium text-stone-600 hover:text-blue-600 w-full min-w-0 px-0.5 min-h-[44px] justify-center bg-transparent border-0 cursor-pointer"
        >
          <Ruler size={18} />
          <span className="truncate max-w-full">{t('storefrontW1.mobileMeasurements')}</span>
        </button>

        {/* Central Floating Action Button: 3D Camera Scan */}
        <a
          href="/dashboard"
          className="flex flex-col items-center -mt-5 group w-full min-w-0"
        >
          <div
            style={{ backgroundColor: '#2563EB', color: '#FFFFFF' }}
            className="w-12 h-12 rounded-full text-white flex items-center justify-center shadow-lg shadow-blue-600/30 group-hover:scale-105 active:scale-95 transition-all"
          >
            <Camera size={22} className="text-white" />
          </div>
          <span className="text-[9px] font-bold text-blue-700 mt-1 truncate max-w-full">
            {t('storefrontW1.mobileScan3d')}
          </span>
        </a>

        <button
          type="button"
          onClick={() => {
            if (!requireAuthenticatedAction('storefrontW1.signInRequiredCartOpen')) {
              return;
            }
            setIsCartOpen(true);
          }}
          className="relative flex flex-col items-center gap-1 text-[10px] font-medium text-stone-600 hover:text-blue-600 w-full min-w-0 px-0.5 min-h-[44px] justify-center bg-transparent border-0 cursor-pointer"
        >
          <ShoppingBag size={18} />
          <span className="truncate max-w-full">{t('storefrontW1.mobileCart')}</span>
          {totalCartCount > 0 && (
            <span className="absolute top-1 right-2 w-4 h-4 rounded-full bg-blue-600 text-white text-[9px] font-bold flex items-center justify-center">
              {totalCartCount}
            </span>
          )}
        </button>

        {isAuthenticated ? (
          <button
            type="button"
            onClick={() => {
              setProfileModalTab('profile');
              setIsProfileModalOpen(true);
            }}
            className="flex flex-col items-center gap-1 text-[10px] font-medium text-stone-600 hover:text-blue-600 w-full min-w-0 px-0.5 min-h-[44px] justify-center bg-transparent border-0 cursor-pointer"
          >
            <UserIcon size={18} />
            <span className="truncate max-w-full">{t('storefrontW1.mobileProfile')}</span>
          </button>
        ) : (
          <button
            type="button"
            onClick={openSignIn}
            className="flex flex-col items-center gap-1 text-[10px] font-medium text-stone-600 hover:text-blue-600 w-full min-w-0 px-0.5 min-h-[44px] justify-center bg-transparent border-0 cursor-pointer"
          >
            <LogIn size={18} />
            <span className="truncate max-w-full">{t('storefrontW1.mobileLogin')}</span>
          </button>
        )}
      </nav>

      {/* ── DRAWERS & MODALS ── */}
      <FitAnalysisDrawer
        isOpen={isAnalysisOpen}
        onClose={() => {
          setIsAnalysisOpen(false);
          if (searchParams.get('product')) {
            const nextParams = new URLSearchParams(searchParams);
            nextParams.delete('product');
            setSearchParams(nextParams, { replace: true });
          }
        }}
        product={analysisProduct}
        catalogProducts={dbProducts}
        selectedVariant={analysisVariant}
        userBody={userBody}
        hasBodyProfile={hasBodyProfile}
        fitResult={
          analysisProduct ? calculateProductFit(userBody, analysisProduct, easePref) : null
        }
        onSelectSize={(v) => setAnalysisVariant(v)}
        onAddToCart={() => {
          if (analysisProduct && analysisVariant) {
            handleAddToCart(analysisProduct, analysisVariant, false);
          }
        }}
        onQuickBuy={() => {
          if (analysisProduct && analysisVariant) {
            handleQuickBuy(analysisProduct, analysisVariant);
          }
        }}
        onAddSuggestedToCart={(comp, variant) => handleAddToCart(comp, variant, false)}
        onOpenVirtualStudio={() => {
          setIsAnalysisOpen(false);
          handleOpenVirtualStudio(analysisProduct || undefined);
        }}
      />

      <SmartCartDrawer
        isOpen={isCartOpen}
        onClose={() => setIsCartOpen(false)}
        items={cartItems}
        isAuthenticated={isAuthenticated}
        selectedIds={selectedCartIds}
        onToggleSelectItem={(id) =>
          setSelectedCartIds((prev) =>
            prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
          )
        }
        onToggleSelectAll={() =>
          setSelectedCartIds((prev) =>
            prev.length === cartItems.length ? [] : cartItems.map((ci) => ci.id)
          )
        }
        onRemoveItem={(id) => setCartItems((prev) => prev.filter((i) => i.id !== id))}
        onUpdateQuantity={(id, delta) => {
          setCartItems((prev) =>
            prev.map((i) => {
              if (i.id === id) {
                const maxStock = Math.max(1, Number(i.variant?.stock ?? 1) || 1);
                const nextQ = i.quantity + delta;
                if (delta > 0 && nextQ > maxStock) {
                  showGlobalToast({
                    type: 'info',
                    title: t('storefrontW1.stockLimitReachedTitle'),
                    message: t('storefrontW1.stockLimitReachedMsg', {
                      size: i.variant.size_label,
                      stock: maxStock,
                    }),
                  });
                  return { ...i, quantity: maxStock };
                }
                return nextQ > 0 ? { ...i, quantity: nextQ } : i;
              }
              return i;
            })
          );
        }}
        onChangeVariant={handleChangeCartVariant}
        onClearCart={() => {
          setCartItems([]);
          setSelectedCartIds([]);
        }}
        onCheckout={() => {
          setIsCartOpen(false);
          setQuickBuyItems(null);
          setIsCheckoutModalOpen(true);
        }}
      />

      {/* 3-Step E-Commerce Checkout Modal (Hỗ trợ cả Giỏ hàng lẫn Mua ngay 1 sản phẩm) */}
      <CheckoutModal
        isOpen={isCheckoutModalOpen}
        onClose={() => {
          setIsCheckoutModalOpen(false);
          setQuickBuyItems(null);
        }}
        items={
          quickBuyItems ??
          cartItems.filter((ci) => selectedCartIds.includes(ci.id))
        }
        onClearCart={() => {
          if (quickBuyItems) {
            setQuickBuyItems(null);
          } else {
            setCartItems((prev) => prev.filter((ci) => !selectedCartIds.includes(ci.id)));
            setSelectedCartIds([]);
          }
        }}
        userBody={userBody}
        hasBodyProfile={hasBodyProfile}
        onBackToCart={() => {
          if (!quickBuyItems) setIsCartOpen(true);
        }}
        onOpenMyOrders={() => {
          setIsCheckoutModalOpen(false);
          setProfileModalTab('orders');
          setIsProfileModalOpen(true);
        }}
      />

      <QuickBiometricModal
        isOpen={isBiometricModalOpen}
        onClose={() => setIsBiometricModalOpen(false)}
        currentBody={userBody}
        onSaveBody={handleSaveBody}
        onNavigateToCameraScan={() => {
          setIsBiometricModalOpen(false);
          navigate('/dashboard');
        }}
      />

      {/* Global Modals: Auth & B2B Merchant */}
      <AuthModal />
      <MerchantOnboardingModal />
      <StoreStatusModal />

      {/* VELL Virtual 3D Styling Studio (Auth Gated — Never Shows Mock Measurements to Guests) */}
      <VellVirtualStudioModal
        isOpen={isVellStudioOpen}
        onClose={handleCloseVirtualStudio}
        userBody={userBody}
        isAuthenticated={isAuthenticated}
        hasBodyProfile={hasBodyProfile}
        initialStageMode={studioInitialMode}
        products={visibleCatalogProducts}
        initialProduct={studioInitialProduct}
        onUpdateGender={(nextGender) => {
          handleSaveBody({ ...userBody, gender: nextGender });
        }}
        onOpenSignIn={openSignIn}
        onOpenBiometrics={handleOpenBiometrics}
        onAddToCart={(realProduct, size) => {
          const matchedVariant =
            realProduct.variants?.find((v) => v.size_label === size && Number(v.stock ?? 0) > 0) ||
            realProduct.variants?.find((v) => Number(v.stock ?? 0) > 0) ||
            realProduct.variants?.[0];
          if (!matchedVariant) {
            showGlobalToast({
              type: 'error',
              title: t('storefrontW1.cannotAddCartTitle'),
              message: t('storefrontW1.cannotAddCartNoVariant'),
            });
            return;
          }
          handleAddToCart(realProduct, matchedVariant);
          setIsVellStudioOpen(false);
          setIsCartOpen(true);
        }}
      />

      {/* Maison Vell Runway Depth Lookbook Modal (From UI/Maison Vell.docx) */}
      <MaisonVellRunwayModal
        isOpen={isMaisonRunwayOpen}
        onClose={() => setIsMaisonRunwayOpen(false)}
        userBody={userBody}
        onAddToCart={(piece) => {
          const fakeProd: FashionProduct = {
            id: piece.id,
            brand_name: 'Maison Vell Couture',
            name: piece.name,
            slug: `maison-vell-${piece.id}`,
            category: 'dress',
            gender_target: 'unisex',
            price: piece.price,
            fabric_material: 'Silk & Cashmere Couture',
            stretch_type: 'Co giãn nhẹ (2-3%)',
            image_url: 'https://images.unsplash.com/photo-1539109136881-3be0616acf4b?auto=format&fit=crop&w=800&q=80',
            description: t('storefrontW1.runwayPieceDesc'),
            rating: 5.0,
            reviews_count: 24,
            variants: [
              {
                id: `var-${piece.id}-${piece.size}`,
                size_label: (['XS', 'S', 'M', 'L', 'XL', 'XXL'].includes(piece.size) ? piece.size : 'M') as ProductVariant['size_label'],
                color_name: 'Catwalk Edition',
                color_hex: '#1E293B',
                sku: `${piece.id}-${piece.size}`,
                stock: 5,
                spec: {
                  chest_cm: userBody.chest_cm + 4,
                  waist_cm: userBody.waist_cm + 4,
                  shoulder_cm: 43,
                  length_cm: 80,
                  ease_min_cm: 3,
                  ease_max_cm: 6,
                },
              },
            ],
          };
          handleAddToCart(fakeProd, fakeProd.variants[0]);
          setIsCartOpen(true);
        }}
      />

      {/* Nowhere Thermal Receipt 3D Fit Slip Modal (From UI/HERO.docx) */}
      <NowhereThermalSlipModal
        isOpen={isThermalSlipOpen}
        onClose={() => setIsThermalSlipOpen(false)}
        userBody={userBody}
        userName={isAuthenticated ? (currentUser?.full_name || currentUser?.email || t('storefrontW1.guestFitVision')) : t('storefrontW1.guestTrial')}
      />

      {/* Customer Profile & Merchant Onboarding Modal (Hồ Sơ Khách Hàng Đầy Đủ) */}
      <CustomerProfileModal
        isOpen={isProfileModalOpen}
        onClose={() => setIsProfileModalOpen(false)}
        userBody={userBody}
        hasBodyProfile={hasBodyProfile}
        onOpenBiometrics={() => setIsBiometricModalOpen(true)}
        initialTab={profileModalTab}
      />

      {/* ── PROFESSIONAL VERTICAL SIDEBAR DRAWER (THANH DỌC) ── */}
      <FashionSidebarNav
        isOpen={isSidebarOpen}
        onClose={() => setIsSidebarOpen(false)}
        activeCategory={activeCategory}
        onSelectCategory={(cat) => {
          setActiveCategory(cat);
          const el = document.getElementById('catalog');
          if (el) el.scrollIntoView({ behavior: 'smooth' });
        }}
        categoryCounts={categoryCounts}
        userBody={userBody}
        hasBodyProfile={hasBodyProfile}
        userRole={userRole}
        userName={currentUser?.full_name || currentUser?.email || t('storefrontW1.guestFitVision')}
        avatarUrl={currentUser?.avatar_url || undefined}
        onOpenVellStudio={handleOpenVirtualStudio}
        onOpenMaisonRunway={handleOpenVirtualStudio}
        onOpenThermalSlip={() => setIsThermalSlipOpen(true)}
        onOpenBiometrics={handleOpenBiometrics}
        onOpenOnboarding={openOnboarding}
        onOpenProfileModal={() => setIsProfileModalOpen(true)}
        onOpenOrders={() => {
          setProfileModalTab('orders');
          setIsProfileModalOpen(true);
        }}
        isAuthenticated={isAuthenticated}
        onOpenSignIn={openSignIn}
        onSignOut={signOut}
      />

      {/* Floating FitVision 3D Customer Stylist Chatbot */}
      <GeminiAssistantWidget
        botId="customer"
        accountKey={currentUser?.id || null}
        isAuthenticated={isAuthenticated}
        hasBodyProfile={hasBodyProfile}
        onOpenSignIn={openSignIn}
        userBody={
          !isAuthenticated && hasBodyProfile
            ? {
                height_cm: userBody.height_cm,
                weight_kg: userBody.weight_kg,
                chest_cm: userBody.chest_cm,
                waist_cm: userBody.waist_cm,
                hip_cm: userBody.hip_cm,
              }
            : isAuthenticated && hasBodyProfile
              ? {
                  height_cm: userBody.height_cm,
                  weight_kg: userBody.weight_kg,
                  chest_cm: userBody.chest_cm,
                  waist_cm: userBody.waist_cm,
                  hip_cm: userBody.hip_cm,
                }
              : undefined
        }
      />

    </div>
  );
};

