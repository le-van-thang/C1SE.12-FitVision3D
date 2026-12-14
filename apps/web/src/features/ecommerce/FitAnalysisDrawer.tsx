import React, { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import {
  X,
  CheckCircle2,
  Sparkles,
  ChevronRight,
  ChevronDown,
  Star,
  Copy,
  Check,
  ShieldCheck,
  RotateCcw,
  Plus,
  MessageSquare,
  Send,
  BadgeCheck,
  Video,
  Camera,
  Ruler,
  Share2,
} from 'lucide-react';
import type { FashionProduct, UserBodyProfile, FitMatchResult, ProductVariant } from './types';
import { useI18n } from '@/i18n';
import { useAuth } from '@/context/AuthContext';
import { useOrders } from '@/context/OrderContext';
import { commerceApi, type DbProductReview } from '@/services/commerceApi';
import { showGlobalToast } from '@/components/common/GlobalToastHost';
import { copyProductShareLink } from '@/utils/productShare';
import { getLocalizedProductName } from '@/utils/productLocalization';

interface FitAnalysisDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  product: FashionProduct | null;
  catalogProducts?: FashionProduct[];
  selectedVariant: ProductVariant | null;
  userBody: UserBodyProfile;
  hasBodyProfile?: boolean;
  fitResult: FitMatchResult | null;
  onSelectSize: (variant: ProductVariant) => void;
  onAddToCart: () => void;
  onQuickBuy?: () => void;
  onAddSuggestedToCart?: (product: FashionProduct, variant?: ProductVariant) => void;
  onOpenVirtualStudio?: () => void;
}

export const FitAnalysisDrawer: React.FC<FitAnalysisDrawerProps> = ({
  isOpen,
  onClose,
  product,
  catalogProducts = [],
  selectedVariant,
  userBody,
  hasBodyProfile = false,
  fitResult,
  onSelectSize,
  onAddToCart,
  onQuickBuy,
  onAddSuggestedToCart,
  onOpenVirtualStudio,
}) => {
  const { t, locale } = useI18n();
  const { isAuthenticated, currentUser, userRole, openSignIn } = useAuth();
  const { getUserOrders } = useOrders();
  const [activeImage, setActiveImage] = useState<string>('');
  const [isShowingVideo, setIsShowingVideo] = useState(false);
  const [copiedVoucher, setCopiedVoucher] = useState<string | null>(null);
  const [copiedProductLink, setCopiedProductLink] = useState(false);
  const [openFaqIndex, setOpenFaqIndex] = useState<number | null>(0);
  const [reviews, setReviews] = useState<DbProductReview[]>([]);
  const [liveRating, setLiveRating] = useState<number | null>(null);
  const [liveReviewsCount, setLiveReviewsCount] = useState<number | null>(null);
  const [reviewRating, setReviewRating] = useState<number>(5);
  const [reviewComment, setReviewComment] = useState<string>('');
  const [isSubmittingReview, setIsSubmittingReview] = useState(false);
  const [replyingId, setReplyingId] = useState<number | null>(null);
  const [replyDraft, setReplyDraft] = useState<string>('');

  useEffect(() => {
    if (!product) {
      setReviews([]);
      return;
    }
    let active = true;
    setActiveImage(product.image_url);
    setIsShowingVideo(false);
    setOpenFaqIndex(0);
    setReviews([]);
    setLiveRating(product.rating);
    setLiveReviewsCount(product.reviews_count);
    setReviewComment('');
    setReviewRating(5);
    commerceApi.getProductReviews(product.id).then((res) => {
      if (active && res.success && Array.isArray(res.data)) {
        setReviews(res.data);
      }
    });
    return () => {
      active = false;
    };
  }, [product?.id]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  const handleSubmitReview = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!product) return;
    if (!isAuthenticated) {
      openSignIn();
      return;
    }
    if (reviewComment.trim().length < 3) {
      showGlobalToast({
        type: 'warning',
        title: t('fitDrawerW1.toastReviewTooShortTitle'),
        message: t('fitDrawerW1.toastReviewTooShortMsg'),
      });
      return;
    }
    setIsSubmittingReview(true);
    const res = await commerceApi.createProductReview(product.id, {
      rating: reviewRating,
      comment: reviewComment.trim(),
      userName: currentUser?.full_name || currentUser?.email || t('fitDrawerW1.defaultReviewerName'),
    });
    setIsSubmittingReview(false);
    if (res.success && res.data) {
      setReviews((prev) => [res.data!.review, ...prev]);
      setLiveRating(res.data.rating);
      setLiveReviewsCount(res.data.reviews_count);
      setReviewComment('');
      showGlobalToast({
        type: 'success',
        title: t('fitDrawerW1.toastReviewSuccessTitle'),
        message: t('fitDrawerW1.toastReviewSuccessMsg'),
      });
    } else {
      showGlobalToast({
        type: 'error',
        title: t('fitDrawerW1.toastReviewErrorTitle'),
        message: res.error?.message || t('fitDrawerW1.toastTryAgain'),
      });
    }
  };

  const handleSendShopReply = async (reviewId: number) => {
    if (replyDraft.trim().length < 2) return;
    const res = await commerceApi.replyProductReview(reviewId, replyDraft.trim());
    if (res.success && res.data) {
      setReviews((prev) => prev.map((r) => (r.id === reviewId ? res.data! : r)));
      setReplyingId(null);
      setReplyDraft('');
      showGlobalToast({
        type: 'success',
        title: t('fitDrawerW1.toastShopReplyTitle'),
        message: t('fitDrawerW1.toastShopReplyMsg'),
      });
    }
  };

  if (!isOpen || !product || !selectedVariant || !fitResult) return null;

  const spec = selectedVariant.spec;
  const isPants = product.category === 'pants' || product.category === 'chinos';

  const verdictLabel = locale === 'en' && fitResult.verdict_label_en ? fitResult.verdict_label_en : fitResult.verdict_label_vi;
  const advisorAdvice = locale === 'en' && fitResult.advisor_advice_en ? fitResult.advisor_advice_en : fitResult.advisor_advice_vi;

  const galleryImages = Array.from(
    new Set([
      product.image_url,
      ...(product.secondary_image_url ? [product.secondary_image_url] : []),
      ...product.variants.map((v) => v.image_url).filter((u): u is string => Boolean(u)),
    ])
  );

  // Deduplicated Colors & Sizes for active color
  const colorOptions = product.variants.filter(
    (v, idx, arr) => arr.findIndex((x) => x.color_hex === v.color_hex && x.color_name === v.color_name) === idx
  );
  const sizesForActiveColor = product.variants
    .filter((v) => v.color_hex === selectedVariant.color_hex && v.color_name === selectedVariant.color_name)
    .filter((v, idx, arr) => arr.findIndex((x) => x.size_label === v.size_label) === idx);
  const sizeOptions =
    sizesForActiveColor.length > 0
      ? sizesForActiveColor
      : product.variants.filter((v, idx, arr) => arr.findIndex((x) => x.size_label === v.size_label) === idx);

  const SIZE_BODY_GUIDE: Record<string, { height: string; weight: string }> = {
    XS: { height: '1m55 - 1m63', weight: '45 - 53 kg' },
    S: { height: '1m62 - 1m69', weight: '53 - 60 kg' },
    M: { height: '1m68 - 1m75', weight: '60 - 68 kg' },
    L: { height: '1m74 - 1m80', weight: '68 - 76 kg' },
    XL: { height: '1m78 - 1m85', weight: '76 - 85 kg' },
    XXL: { height: '1m82 - 1m90', weight: '85 - 95 kg' },
  };

  // Pick 2 complementary items for Mix & Match cross-sell from live catalog
  const complementaryProducts = catalogProducts.filter((p) => {
    if (p.id === product.id) return false;
    if (product.category === 'pants' || product.category === 'chinos') return ['shirt', 'polo', 'blazer'].includes(p.category);
    if (['shirt', 'polo', 'blazer'].includes(product.category)) return p.category === 'pants' || p.category === 'chinos' || p.category === 'blazer';
    return true;
  }).slice(0, 2);

  const handleCopyVoucher = (code: string) => {
    navigator.clipboard?.writeText(code).catch(() => undefined);
    setCopiedVoucher(code);
    setTimeout(() => setCopiedVoucher(null), 1800);
  };

  const handleCopyProductLink = async () => {
    if (!product) return;
    await copyProductShareLink(product, locale === 'en' ? 'en' : 'vi');
    setCopiedProductLink(true);
    setTimeout(() => setCopiedProductLink(false), 1800);
  };

  const resolvedFabric = locale === 'en' && product.fabric_material_en ? product.fabric_material_en : product.fabric_material;

  const faqItems = [
    {
      q: t('fitDrawerW1.faq1Q'),
      a: t('fitDrawerW1.faq1A'),
    },
    {
      q: t('fitDrawerW1.faq2Q'),
      a: t('fitDrawerW1.faq2A'),
    },
    {
      q: t('fitDrawerW1.faq3Q'),
      a: t('fitDrawerW1.faq3A', { material: resolvedFabric }),
    },
  ];

  return (
    <div className="fixed inset-0 z-50 overflow-hidden">
      {/* Backdrop */}
      <div
        className="absolute inset-0 bg-black/55 backdrop-blur-xs transition-opacity"
        onClick={onClose}
      />

      <div className="fixed inset-y-0 right-0 max-w-full flex pl-6 sm:pl-10">
        <div className="w-screen max-w-xl bg-white border-l border-slate-200 shadow-2xl flex flex-col justify-between animate-in slide-in-from-right duration-300">
          
          {/* Editorial Dark Header */}
          <div className="px-6 py-4 border-b border-white/10 flex items-center justify-between bg-[#14171C] text-white">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-lg bg-blue-600 flex items-center justify-center text-white">
                <Sparkles size={16} />
              </div>
              <div>
                <h3 className="font-bold text-white text-sm sm:text-base">
                  {t('fitDrawerW1.title')}
                </h3>
                <p className="text-[11px] text-slate-300">
                  {t('fitDrawerW1.subtitle')}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center text-white transition-colors cursor-pointer"
              aria-label={t('fitDrawerW1.closeAria')}
            >
              <X size={17} />
            </button>
          </div>

          {/* Scrollable Body Content */}
          <div className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-5 bg-[#FAFAFB]">
            
            {/* 1. Product Gallery, Video & Editorial Header (PDP Style) */}
            <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-2xs">
              <div className="flex gap-4">
                {/* Thumbnail strip + Primary photo / Video preview */}
                <div className="flex gap-2 flex-shrink-0">
                  {(galleryImages.length > 1 || Boolean(product.video_url)) && (
                    <div className="flex flex-col gap-2">
                      {galleryImages.map((imgUrl, idx) => (
                        <button
                          key={idx}
                          type="button"
                          onClick={() => {
                            setIsShowingVideo(false);
                            setActiveImage(imgUrl);
                          }}
                          className={`w-11 h-14 rounded-lg overflow-hidden border-2 cursor-pointer transition-all ${
                            !isShowingVideo && activeImage === imgUrl
                              ? 'border-blue-600'
                              : 'border-slate-200 opacity-70 hover:opacity-100'
                          }`}
                        >
                          <img src={imgUrl} alt="" className="w-full h-full object-cover" />
                        </button>
                      ))}
                      {product.video_url && (
                        <button
                          type="button"
                          onClick={() => setIsShowingVideo(true)}
                          className={`w-11 h-14 rounded-lg border-2 cursor-pointer transition-all flex flex-col items-center justify-center gap-0.5 text-[9px] font-bold ${
                            isShowingVideo
                              ? 'border-blue-600 bg-blue-600 text-white'
                              : 'border-slate-200 bg-slate-900 text-white opacity-85 hover:opacity-100'
                          }`}
                          title={t('fitDrawerW1.watchVideoTitle')}
                        >
                          <Video size={14} />
                          <span>Video</span>
                        </button>
                      )}
                    </div>
                  )}
                  {isShowingVideo && product.video_url ? (
                    (() => {
                      const ytMatch = product.video_url.match(
                        /(?:youtu\.be\/|youtube\.com\/(?:watch\?v=|shorts\/|embed\/))([A-Za-z0-9_-]{6,})/
                      );
                      if (ytMatch?.[1]) {
                        return (
                          <iframe
                            src={`https://www.youtube.com/embed/${ytMatch[1]}?autoplay=1`}
                            title={product.name}
                            allow="autoplay; encrypted-media"
                            allowFullScreen
                            className="w-36 sm:w-44 h-36 sm:h-40 rounded-xl border border-slate-200 bg-black flex-shrink-0"
                          />
                        );
                      }
                      return (
                        <video
                          src={product.video_url}
                          controls
                          autoPlay
                          playsInline
                          className="w-36 sm:w-44 h-36 sm:h-40 object-cover rounded-xl border border-slate-200 bg-black flex-shrink-0"
                        />
                      );
                    })()
                  ) : (
                    <img
                      src={activeImage || product.image_url}
                      alt={product.name}
                      className="w-24 sm:w-28 h-32 sm:h-36 object-cover object-top rounded-xl border border-slate-200 flex-shrink-0"
                    />
                  )}
                </div>

                {/* Title, Rating, Price & Freeship */}
                <div className="min-w-0 flex-1 flex flex-col justify-between">
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        {product.is_mall && (
                          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-rose-600 text-white text-[9px] font-black uppercase tracking-wider">
                            <BadgeCheck size={10} />
                            <span>MALL</span>
                          </span>
                        )}
                        <Link
                          to={`/stores/${encodeURIComponent(product.brand_name)}`}
                          onClick={onClose}
                          className="text-[10px] font-bold uppercase tracking-wider text-blue-600 hover:underline inline-flex items-center gap-1"
                        >
                          {product.brand_name}
                        </Link>
                      </div>
                      <span className="inline-flex items-center gap-1 text-[11px] font-bold text-slate-700">
                        <Star size={11} className="fill-amber-400 text-amber-400" />
                        <span>{(liveRating ?? product.rating).toFixed(1)}</span>
                        <span className="text-slate-400 font-normal">({liveReviewsCount ?? product.reviews_count})</span>
                      </span>
                    </div>

                    <h4 className="font-display text-base sm:text-lg font-bold text-slate-950 leading-snug mt-0.5">
                      {getLocalizedProductName(product, locale)}
                    </h4>

                    <p className="text-[11px] text-slate-500 mt-1 line-clamp-1">
                      {resolvedFabric}
                    </p>
                  </div>

                  <div className="flex items-center gap-2 flex-wrap mt-2">
                    <span className="font-black text-base text-rose-600">
                      {(product.sale_price || product.price).toLocaleString('vi-VN')} ₫
                    </span>
                    {product.sale_price && (
                      <span className="text-xs text-slate-400 line-through">
                        {product.price.toLocaleString('vi-VN')} ₫
                      </span>
                    )}
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                      Freeship
                    </span>
                    <button
                      type="button"
                      onClick={() => void handleCopyProductLink()}
                      className={`ml-auto inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-[11px] font-bold transition-colors cursor-pointer ${
                        copiedProductLink
                          ? 'bg-emerald-50 border-emerald-300 text-emerald-700'
                          : 'bg-slate-50 hover:bg-slate-100 border-slate-200 text-slate-700'
                      }`}
                      title={locale === 'en' ? 'Copy product link' : 'Sao chép link sản phẩm'}
                    >
                      {copiedProductLink ? (
                        <>
                          <Check size={12} className="text-emerald-600" />
                          <span>{locale === 'en' ? 'Copied' : 'Đã chép'}</span>
                        </>
                      ) : (
                        <>
                          <Share2 size={12} />
                          <span>{locale === 'en' ? 'Share' : 'Chia sẻ'}</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>
              </div>

              {/* Description */}
              <p className="text-xs text-slate-600 leading-relaxed mt-3 pt-3 border-t border-slate-100">
                {locale === 'en' && product.description_en ? product.description_en : product.description}
              </p>

              {/* Copyable Voucher Chips */}
              <div className="flex items-center justify-between gap-2 flex-wrap mt-3 pt-3 border-t border-slate-100">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 mr-1">
                    {t('fitDrawerW1.vouchersLabel')}
                  </span>
                  {['FITVISION50', 'FREESHIP3D'].map((code) => (
                    <button
                      key={code}
                      type="button"
                      onClick={() => handleCopyVoucher(code)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#F5EBD8]/70 hover:bg-[#F5EBD8] border border-dashed border-[#C8963E] text-[10px] font-mono font-bold text-slate-900 cursor-pointer transition-colors"
                    >
                      <span>{code}</span>
                      {copiedVoucher === code ? <Check size={11} className="text-emerald-600" /> : <Copy size={10} className="text-slate-500" />}
                    </button>
                  ))}
                </div>

                {onOpenVirtualStudio && (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenVirtualStudio();
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-purple-50 hover:bg-purple-100 text-purple-700 border border-purple-200 text-[11px] font-bold cursor-pointer"
                  >
                    <Sparkles size={11} />
                    <span>{t('fitDrawerW1.tryIn3d')}</span>
                  </button>
                )}
              </div>
            </div>

            {/* 2. Match Score Card (strictly guarded by hasBodyProfile to avoid leaking mock 172/96/78 data) */}
            {hasBodyProfile ? (
              <div className="p-4 rounded-2xl bg-gradient-to-br from-emerald-500/10 via-emerald-500/5 to-white border border-emerald-500/25 shadow-2xs">
                <div className="flex items-center justify-between mb-1.5">
                  <div className="flex items-center gap-2">
                    <CheckCircle2 size={18} className="text-emerald-600" />
                    <span className="font-bold text-emerald-900 text-sm">
                      {verdictLabel}
                    </span>
                  </div>
                  <span className="font-mono text-xl font-black text-emerald-700">
                    {fitResult.match_percentage}%
                  </span>
                </div>
                <p className="text-xs text-slate-700 leading-relaxed font-medium">
                  {advisorAdvice}
                </p>
              </div>
            ) : (
              <div className="p-4 rounded-2xl bg-amber-50/90 border border-amber-300/80 space-y-2 shadow-2xs">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-amber-950 text-xs flex items-center gap-1.5">
                    <Sparkles size={15} className="text-amber-600" />
                    <span>{t('fitDrawerW1.noProfileTitle')}</span>
                  </span>
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-white text-amber-800 border border-amber-200">
                    {t('fitDrawerW1.needsScanBadge')}
                  </span>
                </div>
                <p className="text-[11px] text-amber-900/90 leading-relaxed">
                  {t('fitDrawerW1.noProfileDesc')}
                </p>
              </div>
            )}

            {/* 3. Multi-Color Selector + Size Selector + AI 3D Scan CTA */}
            <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3.5">
              {/* Color Picker */}
              {colorOptions.length > 0 && (
                <div className="space-y-2 pb-3 border-b border-slate-100">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-bold uppercase tracking-wider text-slate-700">
                      {t('fitDrawerW1.selectColor')}
                    </label>
                    <span className="text-xs font-bold text-slate-900">
                      {selectedVariant.color_name}
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {colorOptions.map((c) => {
                      const isActiveColor =
                        c.color_hex === selectedVariant.color_hex && c.color_name === selectedVariant.color_name;
                      return (
                        <button
                          key={c.id}
                          type="button"
                          onClick={() => {
                            const match =
                              product.variants.find(
                                (v) =>
                                  v.color_hex === c.color_hex &&
                                  v.color_name === c.color_name &&
                                  v.size_label === selectedVariant.size_label
                              ) || c;
                            onSelectSize(match);
                            if (match.image_url) {
                              setIsShowingVideo(false);
                              setActiveImage(match.image_url);
                            }
                          }}
                          className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-xl border text-xs font-bold cursor-pointer transition-all ${
                            isActiveColor
                              ? 'border-[#14171C] bg-slate-900 text-white shadow-2xs'
                              : 'border-slate-200 bg-white text-slate-700 hover:border-slate-400'
                          }`}
                        >
                          <span
                            className="w-3.5 h-3.5 rounded-full border border-white/60 shadow-2xs flex-shrink-0"
                            style={{ backgroundColor: c.color_hex }}
                          />
                          <span>{c.color_name}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Size Picker */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-bold uppercase tracking-wider text-slate-700">
                    {t('fitDrawerW1.selectSize')}
                  </label>
                  <span
                    className={`text-[11px] font-semibold ${
                      selectedVariant.stock > 0 ? 'text-emerald-700' : 'text-rose-600'
                    }`}
                  >
                    {selectedVariant.stock > 0
                      ? t('fitDrawerW1.inStockCount', { count: selectedVariant.stock })
                      : t('fitDrawerW1.outOfStock')}
                  </span>
                </div>
                <div className="grid grid-cols-4 sm:grid-cols-6 gap-2">
                  {sizeOptions.map((v) => {
                    const isSelected = v.size_label === selectedVariant.size_label;
                    const isRecommended = hasBodyProfile && v.size_label === fitResult.recommended_size;
                    const isOutOfStock = Number(v.stock ?? 0) <= 0;
                    return (
                      <button
                        key={v.id}
                        type="button"
                        disabled={isOutOfStock}
                        onClick={() => onSelectSize(v)}
                        className={`relative py-2.5 rounded-xl border text-xs font-bold transition-all ${
                          isOutOfStock
                            ? 'bg-slate-100 text-slate-400 border-slate-200 line-through cursor-not-allowed opacity-60'
                            : isSelected
                              ? 'bg-[#14171C] text-white border-[#14171C] shadow-sm cursor-pointer'
                              : 'bg-white text-slate-800 border-slate-200 hover:border-blue-400 hover:text-blue-700 cursor-pointer'
                        }`}
                      >
                        {v.size_label}
                        {isRecommended && !isOutOfStock && (
                          <span className="absolute -top-2 -right-1 px-1.5 py-0.5 bg-emerald-600 text-white text-[9px] font-extrabold rounded-full shadow-2xs">
                            AI
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* 1-Photo 3D Model AI Scan CTA Banner */}
              <div className="mt-2 p-3.5 rounded-2xl bg-gradient-to-r from-[#14171C] via-slate-900 to-blue-950 text-white flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="space-y-1">
                  <div className="flex items-center gap-1.5 text-[10px] font-extrabold uppercase tracking-wider text-amber-300">
                    <Sparkles size={12} />
                    <span>{t('fitDrawerW1.scanCtaEyebrow')}</span>
                  </div>
                  <p className="text-xs font-bold leading-snug">
                    {t('fitDrawerW1.scanCtaTitle')}
                  </p>
                  <p className="text-[10px] text-slate-300 leading-relaxed">
                    {t('fitDrawerW1.scanCtaDesc')}
                  </p>
                </div>
                <Link
                  to="/dashboard"
                  onClick={onClose}
                  className="px-3.5 py-2.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 text-[11px] font-black flex items-center justify-center gap-1.5 flex-shrink-0 transition-colors"
                >
                  <Camera size={14} /> {t('fitDrawerW1.scanCtaBtn')}
                </Link>
              </div>
            </div>

            {/* 4. Detailed Delta Metrics Breakdown */}
            <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-2.5">
              <h4 className="text-xs font-bold uppercase tracking-wider text-slate-700 flex items-center justify-between">
                <span>{t('fitDrawerW1.metricsTitle')}</span>
                <span className="text-[10px] text-slate-400 font-normal">
                  {t('fitDrawerW1.metricsSub')}
                </span>
              </h4>

              {!isPants && hasBodyProfile && (
                <>
                  <div className="p-3 rounded-xl border border-slate-100 bg-slate-50/80 flex items-center justify-between text-xs">
                    <div>
                      <span className="font-bold text-slate-900 block">
                        {t('fitDrawerW1.chest')}
                      </span>
                      <span className="text-[11px] text-slate-500">
                        {t('fitDrawerW1.bodyLabel')} <b className="font-mono text-slate-800">{userBody.chest_cm}cm</b> ➔ {t('fitDrawerW1.garmentLabel')}{' '}
                        <b className="font-mono text-slate-800">{spec.chest_cm}cm</b>
                      </span>
                    </div>
                    <div className="text-right">
                      <span className="inline-block px-2 py-0.5 rounded text-[11px] font-mono font-bold bg-emerald-100 text-emerald-800">
                        {spec.chest_cm - userBody.chest_cm >= 0 ? '+' : ''}{(spec.chest_cm - userBody.chest_cm).toFixed(1)} cm
                      </span>
                      <span className="block text-[10px] text-slate-400 mt-0.5">
                        {t('fitDrawerW1.easeSmooth')}
                      </span>
                    </div>
                  </div>

                  <div className="p-3 rounded-xl border border-slate-100 bg-slate-50/80 flex items-center justify-between text-xs">
                    <div>
                      <span className="font-bold text-slate-900 block">
                        {t('fitDrawerW1.shoulder')}
                      </span>
                      <span className="text-[11px] text-slate-500">
                        {t('fitDrawerW1.bodyLabel')} <b className="font-mono text-slate-800">{userBody.shoulder_cm}cm</b> ➔ {t('fitDrawerW1.garmentLabel')}{' '}
                        <b className="font-mono text-slate-800">{spec.shoulder_cm}cm</b>
                      </span>
                    </div>
                    <div className="text-right">
                      <span className="inline-block px-2 py-0.5 rounded text-[11px] font-mono font-bold bg-blue-100 text-blue-800">
                        {spec.shoulder_cm - userBody.shoulder_cm >= 0 ? '+' : ''}{(spec.shoulder_cm - userBody.shoulder_cm).toFixed(1)} cm
                      </span>
                      <span className="block text-[10px] text-slate-400 mt-0.5">
                        {t('fitDrawerW1.shoulderFit')}
                      </span>
                    </div>
                  </div>
                </>
              )}

              <div className="p-3 rounded-xl border border-slate-100 bg-slate-50/80 flex items-center justify-between text-xs">
                <div>
                  <span className="font-bold text-slate-900 block">
                    {t('fitDrawerW1.waist')}
                  </span>
                  <span className="text-[11px] text-slate-500">
                    {t('fitDrawerW1.bodyLabel')} <b className="font-mono text-slate-800">{userBody.waist_cm}cm</b> ➔ {t('fitDrawerW1.pantWaistLabel')}{' '}
                    <b className="font-mono text-slate-800">{spec.waist_cm}cm</b>
                  </span>
                </div>
                <div className="text-right">
                  <span className="inline-block px-2 py-0.5 rounded text-[11px] font-mono font-bold bg-emerald-100 text-emerald-800">
                    {spec.waist_cm - userBody.waist_cm >= 0 ? '+' : ''}{(spec.waist_cm - userBody.waist_cm).toFixed(1)} cm
                  </span>
                  <span className="block text-[10px] text-slate-400 mt-0.5">
                    {t('fitDrawerW1.waistComfort')}
                  </span>
                </div>
              </div>

              <div className="p-3 rounded-xl border border-slate-100 bg-slate-50/80 flex items-center justify-between text-xs">
                <div>
                  <span className="font-bold text-slate-900 block">
                    {t('fitDrawerW1.length')}
                  </span>
                  <span className="text-[11px] text-slate-500">
                    {t('fitDrawerW1.lengthSub')}
                  </span>
                </div>
                <span className="font-mono font-bold text-slate-800 text-xs">
                  {spec.length_cm} cm
                </span>
              </div>
            </div>

            {/* 4.5 Bảng Gợi Ý Kích Thước & Giới Thiệu Chọn Size */}
            <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h4 className="text-xs font-bold uppercase tracking-wider text-slate-800 flex items-center gap-1.5">
                  <Ruler size={14} className="text-blue-600" />
                  <span>{t('fitDrawerW1.sizeGuideTitle')}</span>
                </h4>
                <span className="text-[10px] font-semibold text-blue-700 bg-blue-50 border border-blue-200 px-2 py-0.5 rounded-full">
                  {locale === 'en'
                    ? `Published by ${product.brand_name}`
                    : `Công bố bởi ${product.brand_name}`}
                </span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-[11px]">
                  <thead>
                    <tr className="border-b border-slate-200 text-slate-500 font-bold">
                      <th className="py-1.5 px-2">{t('fitDrawerW1.tableSize')}</th>
                      <th className="py-1.5 px-2">{t('fitDrawerW1.tableHeight')}</th>
                      <th className="py-1.5 px-2">{t('fitDrawerW1.tableWeight')}</th>
                      {!isPants && <th className="py-1.5 px-2">{t('fitDrawerW1.tableChestShoulder')}</th>}
                      <th className="py-1.5 px-2">{t('fitDrawerW1.tableWaist')}</th>
                      <th className="py-1.5 px-2">{t('fitDrawerW1.tableLength')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {sizeOptions.map((sv) => {
                      const guide = SIZE_BODY_GUIDE[sv.size_label] || { height: '1m65 - 1m78', weight: '55 - 75 kg' };
                      const isRec = hasBodyProfile && sv.size_label === fitResult.recommended_size;
                      const isSelectedRow = sv.size_label === selectedVariant.size_label;
                      return (
                        <tr
                          key={sv.id}
                          onClick={() => onSelectSize(sv)}
                          title={locale === 'en' ? `Click to select size ${sv.size_label}` : `Bấm để chọn size ${sv.size_label}`}
                          className={`cursor-pointer transition-colors ${
                            isSelectedRow
                              ? 'bg-blue-50/85 font-bold text-blue-950'
                              : isRec
                                ? 'bg-emerald-50/70 font-bold text-emerald-950 hover:bg-emerald-100/70'
                                : 'text-slate-700 hover:bg-slate-50'
                          }`}
                        >
                          <td className="py-1.5 px-2 font-mono font-black whitespace-nowrap">
                            <span>{sv.size_label}</span>
                            {isRec && (
                              <span
                                className="ml-1 text-[9px] font-bold text-emerald-700"
                                title={locale === 'en' ? 'AI 3D recommended size' : 'Cỡ AI 3D khuyên dùng'}
                              >
                                ★ AI
                              </span>
                            )}
                            {isSelectedRow && (
                              <span className="ml-1 text-[9px] font-bold text-blue-700">
                                ({locale === 'en' ? 'Selected' : 'Đang chọn'})
                              </span>
                            )}
                          </td>
                          <td className="py-1.5 px-2">{guide.height}</td>
                          <td className="py-1.5 px-2">{guide.weight}</td>
                          {!isPants && (
                            <td className="py-1.5 px-2 font-mono">
                              {sv.spec.chest_cm} / {sv.spec.shoulder_cm}
                            </td>
                          )}
                          <td className="py-1.5 px-2 font-mono">{sv.spec.waist_cm}</td>
                          <td className="py-1.5 px-2 font-mono">{sv.spec.length_cm}cm</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <p className="text-[11px] text-slate-500 leading-relaxed">
                {t('fitDrawerW1.sizeGuideHintPrefix')}{' '}
                <b>{t('fitDrawerW1.scanCtaBtn')}</b>{' '}
                {t('fitDrawerW1.sizeGuideHintSuffix')}
              </p>
            </div>

            {/* 5. Mix & Match Cross-Sell Suggestions (Torano-style Cross-Sell) */}
            {onAddSuggestedToCart && complementaryProducts.length > 0 && (
              <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-extrabold uppercase tracking-wider text-slate-900">
                    {t('fitDrawerW1.completeLookTitle')}
                  </span>
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-100 text-amber-900">
                    {t('fitDrawerW1.comboBadge')}
                  </span>
                </div>
                <div className="space-y-2">
                  {complementaryProducts.map((comp) => (
                    <div
                      key={comp.id}
                      className="flex items-center justify-between gap-3 p-2.5 rounded-xl bg-slate-50 border border-slate-200/80"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <img
                          src={comp.image_url}
                          alt={comp.name}
                          className="w-11 h-14 object-cover rounded-lg border border-slate-200 flex-shrink-0"
                        />
                        <div className="min-w-0">
                          <h5 className="text-xs font-bold text-slate-900 truncate">
                            {locale === 'en' && comp.name_en ? comp.name_en : comp.name}
                          </h5>
                          <p className="text-[11px] font-bold text-rose-600 mt-0.5">
                            {(comp.sale_price || comp.price).toLocaleString('vi-VN')} ₫
                          </p>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => onAddSuggestedToCart(comp, comp.variants[1] || comp.variants[0])}
                        className="px-2.5 py-1.5 rounded-lg bg-[#14171C] hover:bg-blue-600 text-white text-[11px] font-bold flex items-center gap-1 cursor-pointer flex-shrink-0 transition-colors"
                      >
                        <Plus size={12} />
                        <span>{t('fitDrawerW1.addBtn')}</span>
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* 6. FAQ Accordion */}
            <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden divide-y divide-slate-100">
              {faqItems.map((faq, idx) => {
                const isOpenItem = openFaqIndex === idx;
                return (
                  <div key={idx}>
                    <button
                      type="button"
                      onClick={() => setOpenFaqIndex(isOpenItem ? null : idx)}
                      className="w-full px-4 py-3 text-left flex items-center justify-between gap-2 text-xs font-bold text-slate-900 hover:bg-slate-50 cursor-pointer"
                    >
                      <span>{faq.q}</span>
                      <ChevronDown
                        size={14}
                        className={`text-slate-400 transition-transform flex-shrink-0 ${isOpenItem ? 'rotate-180' : ''}`}
                      />
                    </button>
                    {isOpenItem && (
                      <div className="px-4 pb-3 text-[11px] text-slate-600 leading-relaxed">
                        {faq.a}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {/* 7. Customer Star Ratings & Product Comments (PostgreSQL) */}
            <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3.5">
              <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-2.5">
                <div className="flex items-center gap-2">
                  <MessageSquare size={15} className="text-blue-600" />
                  <span className="text-xs font-extrabold uppercase tracking-wider text-slate-900">
                    {t('fitDrawerW1.reviewsTitle')}
                  </span>
                </div>
                <div className="flex items-center gap-1 text-xs font-bold text-slate-800">
                  <Star size={12} className="fill-amber-400 text-amber-400" />
                  <span>{(liveRating ?? product.rating).toFixed(1)}</span>
                  <span className="text-[11px] text-slate-400 font-normal">
                    ({t('fitDrawerW1.commentsCount', { count: reviews.length })})
                  </span>
                </div>
              </div>

              {/* Submit Review Form — Only verified buyers who confirmed delivery */}
              {(() => {
                const userOrders = isAuthenticated && currentUser?.id ? getUserOrders(currentUser.id) : [];
                const hasVerifiedDelivery = userOrders.some(
                  (ord) =>
                    ord.status !== 'cancelled' &&
                    (ord.status === 'completed' || Boolean(ord.buyer_confirmed_at)) &&
                    !['REQUESTED', 'SHOP_APPROVED', 'REFUNDED'].includes(ord.return_status || 'NONE') &&
                    Array.isArray(ord.items) &&
                    ord.items.some((it) => it?.product?.id === product.id)
                );
                const hasAlreadyReviewed = Boolean(
                  isAuthenticated && currentUser?.id && reviews.some((rev) => rev.user_id === currentUser.id)
                );

                if (!isAuthenticated) {
                  return (
                    <div className="p-3 rounded-xl bg-slate-50 border border-slate-200/80 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600">
                      <span>
                        {locale === 'en'
                          ? 'Only verified buyers who have confirmed delivery can write a review.'
                          : 'Chỉ khách hàng đã mua và xác nhận nhận hàng mới có thể gửi đánh giá & bình luận.'}
                      </span>
                      <button
                        type="button"
                        onClick={() => openSignIn()}
                        className="px-3 py-1.5 rounded-lg bg-[#14171C] hover:bg-blue-600 text-white text-[11px] font-bold cursor-pointer transition shrink-0"
                      >
                        {t('fitDrawerW1.signInBtn')}
                      </button>
                    </div>
                  );
                }

                if (hasAlreadyReviewed) {
                  return (
                    <div className="p-3 rounded-xl bg-emerald-50/70 border border-emerald-200 text-[11px] font-semibold text-emerald-800">
                      {locale === 'en'
                        ? '✓ You have already reviewed this product.'
                        : '✓ Bạn đã gửi đánh giá cho sản phẩm này.'}
                    </div>
                  );
                }

                if (!hasVerifiedDelivery) {
                  return (
                    <div className="p-3 rounded-xl bg-amber-50/70 border border-amber-200 text-[11px] text-amber-900">
                      {locale === 'en'
                        ? 'Only customers who purchased this product and confirmed receipt can submit a rating & comment (anti-spam policy).'
                        : 'Chỉ khách hàng đã mua sản phẩm này và bấm xác nhận nhận hàng mới có thể đánh giá & bình luận (chống spam).'}
                    </div>
                  );
                }

                return (
                  <form onSubmit={handleSubmitReview} className="p-3 rounded-xl bg-slate-50 border border-slate-200/80 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-bold text-slate-700">
                        {t('fitDrawerW1.yourRatingLabel')}
                      </span>
                      <div className="flex items-center gap-1">
                        {[1, 2, 3, 4, 5].map((star) => (
                          <button
                            key={star}
                            type="button"
                            onClick={() => setReviewRating(star)}
                            className="p-0.5 bg-transparent border-0 cursor-pointer"
                            aria-label={t('fitDrawerW1.starAria', { star })}
                          >
                            <Star
                              size={15}
                              className={star <= reviewRating ? 'fill-amber-400 text-amber-400' : 'text-slate-300'}
                            />
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={reviewComment}
                        onChange={(e) => setReviewComment(e.target.value)}
                        placeholder={t('fitDrawerW1.reviewPlaceholderAuth')}
                        className="flex-1 h-9 px-3 rounded-lg bg-white border border-slate-200 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none"
                      />
                      <button
                        type="submit"
                        disabled={isSubmittingReview}
                        className="px-3.5 h-9 rounded-lg bg-[#14171C] hover:bg-blue-600 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer shrink-0 transition disabled:opacity-50"
                      >
                        <Send size={12} />
                        <span>{t('fitDrawerW1.postBtn')}</span>
                      </button>
                    </div>
                  </form>
                );
              })()}

              {/* Review List */}
              <div className="space-y-2.5 max-h-60 overflow-y-auto pr-1">
                {reviews.length === 0 ? (
                  <p className="text-[11px] text-slate-500 text-center py-3">
                    {t('fitDrawerW1.noReviewsYet')}
                  </p>
                ) : (
                  reviews.map((rev) => (
                    <div key={rev.id} className="p-3 rounded-xl bg-[#F7F7F5] border border-slate-200/70 space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="text-xs font-bold text-slate-900">{rev.user_name}</span>
                          {rev.is_verified_purchase && (
                            <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-emerald-700 text-[9.5px] font-bold">
                              <CheckCircle2 size={10} />
                              <span>{t('fitDrawerW1.verifiedPurchase')}</span>
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-0.5">
                          {[1, 2, 3, 4, 5].map((s) => (
                            <Star
                              key={s}
                              size={10}
                              className={s <= rev.rating ? 'fill-amber-400 text-amber-400' : 'text-slate-300'}
                            />
                          ))}
                        </div>
                      </div>
                      <p className="text-xs text-slate-700 leading-relaxed">{rev.comment}</p>
                      <div className="flex items-center justify-between text-[10px] text-slate-400">
                        <span>{new Date(rev.created_at).toLocaleDateString('vi-VN')}</span>
                        {(userRole === 'store' || userRole === 'admin') && !rev.shop_reply && (
                          <button
                            type="button"
                            onClick={() => {
                              setReplyingId(rev.id);
                              setReplyDraft('');
                            }}
                            className="text-blue-600 font-bold hover:underline cursor-pointer bg-transparent border-0"
                          >
                            {t('fitDrawerW1.shopReplyBtn')}
                          </button>
                        )}
                      </div>

                      {rev.shop_reply && (
                        <div className="mt-1.5 p-2 rounded-lg bg-white border border-slate-200 text-[11px] text-slate-700">
                          <span className="font-bold text-blue-700">{t('fitDrawerW1.shopReplyPrefix')} </span>
                          <span>{rev.shop_reply}</span>
                        </div>
                      )}

                      {replyingId === rev.id && (
                        <div className="flex gap-1.5 pt-1">
                          <input
                            type="text"
                            value={replyDraft}
                            onChange={(e) => setReplyDraft(e.target.value)}
                            placeholder={t('fitDrawerW1.shopReplyPlaceholder')}
                            className="flex-1 h-7 px-2 rounded bg-white border border-slate-300 text-[11px]"
                          />
                          <button
                            type="button"
                            onClick={() => handleSendShopReply(rev.id)}
                            className="px-2.5 h-7 rounded bg-blue-600 text-white text-[11px] font-bold cursor-pointer"
                          >
                            {t('fitDrawerW1.sendBtn')}
                          </button>
                        </div>
                      )}
                    </div>
                  ))
                )}
              </div>
            </div>

          </div>

          {/* Footer Actions + Compact Trust Strip */}
          <div className="p-5 border-t border-slate-200 bg-white space-y-2.5">
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                disabled={Number(selectedVariant.stock ?? 0) <= 0}
                onClick={() => {
                  onAddToCart();
                  onClose();
                }}
                className="py-3 px-3.5 rounded-xl bg-slate-100 hover:bg-slate-200 disabled:opacity-50 disabled:cursor-not-allowed border border-slate-300 text-[#14171C] font-bold text-xs sm:text-sm flex items-center justify-center gap-1.5 transition-all cursor-pointer"
              >
                <Plus size={15} />
                <span>
                  {Number(selectedVariant.stock ?? 0) <= 0
                    ? t('fitDrawerW1.outOfStockShort')
                    : t('fitDrawerW1.addToCartSize', { size: selectedVariant.size_label })}
                </span>
              </button>
              <button
                type="button"
                disabled={Number(selectedVariant.stock ?? 0) <= 0}
                onClick={() => {
                  if (onQuickBuy) {
                    onQuickBuy();
                  } else {
                    onAddToCart();
                  }
                  onClose();
                }}
                className="py-3 px-3.5 rounded-xl bg-[#14171C] hover:bg-blue-600 disabled:opacity-50 disabled:bg-slate-300 disabled:cursor-not-allowed active:scale-[0.98] text-white font-bold text-xs sm:text-sm shadow-md flex items-center justify-center gap-1.5 transition-all cursor-pointer"
              >
                <span>
                  {Number(selectedVariant.stock ?? 0) <= 0
                    ? t('fitDrawerW1.soldOut')
                    : t('fitDrawerW1.buyNowSize', { size: selectedVariant.size_label })}
                </span>
                <ChevronRight size={16} />
              </button>
            </div>
            <div className="flex items-center justify-center gap-4 text-[11px] text-slate-500">
              <span className="flex items-center gap-1">
                <ShieldCheck size={13} className="text-emerald-600" />
                <span>{t('fitDrawerW1.isoCalibrated')}</span>
              </span>
              <span className="flex items-center gap-1">
                <RotateCcw size={12} className="text-blue-600" />
                <span>{t('fitDrawerW1.freeFitSwap14d')}</span>
              </span>
            </div>
          </div>

        </div>
      </div>
    </div>
  );
};

