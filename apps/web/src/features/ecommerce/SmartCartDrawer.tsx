import React, { useEffect, useMemo, useRef, useState } from 'react';
import { X, Trash2, ShoppingBag, ArrowRight, ShieldCheck, Sparkles, Truck, RotateCcw, Tag, AlertCircle } from 'lucide-react';
import type { CartItem } from './types';
import { useI18n } from '@/i18n';
import { getLocalizedProductName } from '@/utils/productLocalization';
import { commerceApi, type CheckoutPreviewPricing } from '@/services/commerceApi';

interface SmartCartDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  items: CartItem[];
  isAuthenticated?: boolean;
  selectedIds?: string[];
  onToggleSelectItem?: (id: string) => void;
  onToggleSelectAll?: () => void;
  onRemoveItem: (id: string) => void;
  onUpdateQuantity: (id: string, delta: number) => void;
  onChangeVariant?: (id: string, variantId: string) => void;
  onClearCart?: () => void;
  onCheckout: () => void;
}

const FREESHIP_THRESHOLD = 1000000;

export const SmartCartDrawer: React.FC<SmartCartDrawerProps> = ({
  isOpen,
  onClose,
  items,
  isAuthenticated = false,
  selectedIds,
  onToggleSelectItem,
  onToggleSelectAll,
  onRemoveItem,
  onUpdateQuantity,
  onChangeVariant,
  onClearCart,
  onCheckout,
}) => {
  const { t, locale } = useI18n();
  const [preview, setPreview] = useState<CheckoutPreviewPricing | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const previewSeqRef = useRef(0);

  const selectedIdSet = useMemo(
    () => new Set(selectedIds ?? items.map((i) => i.id)),
    [items, selectedIds]
  );
  const selectedItems = useMemo(
    () => items.filter((i) => selectedIdSet.has(i.id)),
    [items, selectedIdSet]
  );
  const selectedItemsRef = useRef(selectedItems);
  selectedItemsRef.current = selectedItems;

  const selectedPayloadKey = useMemo(
    () =>
      selectedItems
        .map((i) => `${i.id}:${i.product.id}:${i.variant?.id || ''}:${i.variant?.size_label || ''}:${i.quantity}`)
        .join('|'),
    [selectedItems]
  );

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  useEffect(() => {
    const currentSelected = selectedItemsRef.current;
    if (!isOpen || !isAuthenticated || currentSelected.length === 0) {
      previewSeqRef.current += 1;
      setPreview(null);
      setPreviewLoading(false);
      setPreviewError(null);
      return;
    }

    const seq = ++previewSeqRef.current;
    setPreviewLoading(true);
    setPreviewError(null);

    void commerceApi
      .previewCheckout({
        items: currentSelected.map((item) => ({
          id: item.id,
          product_id: item.product.id,
          variant_id: item.variant.id,
          sku: item.variant.sku,
          color_name: item.variant.color_name,
          size_label: item.variant.size_label,
          quantity: item.quantity,
        })),
      })
      .then((res) => {
        if (seq !== previewSeqRef.current) return; // Discard stale late response
        if (res.success && res.data) {
          setPreview(res.data);
          setPreviewError(null);
        } else {
          setPreview(null);
          setPreviewError(res.error?.message || t('cartW1.pricingError'));
        }
      })
      .catch(() => {
        if (seq !== previewSeqRef.current) return;
        setPreview(null);
        setPreviewError(t('cartW1.pricingError'));
      })
      .finally(() => {
        if (seq === previewSeqRef.current) {
          setPreviewLoading(false);
        }
      });
  }, [isOpen, isAuthenticated, selectedPayloadKey, t]);

  if (!isOpen) return null;

  const allSelected = items.length > 0 && selectedItems.length === items.length;
  const totalQty = selectedItems.reduce((sum, item) => sum + item.quantity, 0);
  const serverSubtotal = preview?.subtotalVnd ?? 0;
  const freeshipThreshold = preview?.freeshipThresholdVnd ?? FREESHIP_THRESHOLD;
  const remainingForFreeship = preview
    ? preview.shippingFeeVnd === 0
      ? 0
      : Math.max(0, freeshipThreshold - serverSubtotal)
    : freeshipThreshold;
  const freeshipProgress = preview
    ? preview.shippingFeeVnd === 0 || freeshipThreshold <= 0
      ? 100
      : Math.min(100, Math.round((serverSubtotal / freeshipThreshold) * 100))
    : 0;
  const canProceedCheckout =
    selectedItems.length > 0 &&
    (!isAuthenticated || (Boolean(preview) && !previewLoading && !previewError));

  return (
    <div className="fixed inset-0 z-50 overflow-hidden">
      {/* Backdrop */}
      <div
        className="absolute inset-0 bg-black/55 backdrop-blur-xs transition-opacity"
        onClick={onClose}
      />

      <div className="fixed inset-y-0 right-0 max-w-full flex pl-10">
        <div className="w-screen max-w-md bg-white border-l border-slate-200 shadow-2xl flex flex-col justify-between animate-in slide-in-from-right duration-300">
          
          {/* Editorial Dark Header */}
          <div className="px-6 py-4 border-b border-white/10 flex items-center justify-between bg-[#14171C] text-white">
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-xl bg-blue-600 text-white flex items-center justify-center shadow-sm">
                <ShoppingBag size={17} />
              </div>
              <div>
                <h3 className="font-bold text-white text-sm sm:text-base">
                  {t('cartW1.title')}
                </h3>
                <p className="text-[11px] text-slate-300">
                  {t('cartW1.itemsCount', { count: totalQty })}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center text-white transition-colors cursor-pointer"
              aria-label={t('cartW1.closeAria')}
            >
              <X size={17} />
            </button>
          </div>

          {/* Freeship Milestone Progress Bar */}
          {items.length > 0 && (
            <div className="px-5 py-3 bg-[#FBF5E9] border-b border-amber-200/70 space-y-2">
              <div className="flex items-center justify-between gap-2 text-[11px]">
                <div className="flex items-center gap-1.5 font-bold text-slate-900">
                  <Truck size={14} className={remainingForFreeship === 0 ? 'text-emerald-600' : 'text-amber-600'} />
                  <span>
                    {remainingForFreeship === 0
                      ? t('cartW1.freeshipUnlocked')
                      : t('cartW1.freeshipRemaining', { amount: remainingForFreeship.toLocaleString('vi-VN') })}
                  </span>
                </div>
                <span className="font-mono font-bold text-amber-800">{freeshipProgress}%</span>
              </div>
              <div className="h-1.5 w-full rounded-full bg-amber-200/70 overflow-hidden">
                <div
                  className={`h-full rounded-full transition-all duration-500 ${
                    remainingForFreeship === 0 ? 'bg-emerald-500' : 'bg-[#C8963E]'
                  }`}
                  style={{ width: `${freeshipProgress}%` }}
                />
              </div>

              <div className="flex items-center justify-between pt-0.5 text-[11px]">
                <label className="inline-flex items-center gap-2 font-bold text-slate-800 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={allSelected}
                    onChange={() => onToggleSelectAll?.()}
                    className="w-3.5 h-3.5 rounded border-slate-300 text-blue-600 focus:ring-blue-500 cursor-pointer"
                  />
                  <span>
                    {t('cartW1.selectAll', { selected: selectedItems.length, total: items.length })}
                  </span>
                </label>
                {onClearCart && (
                  <button
                    type="button"
                    onClick={onClearCart}
                    className="text-rose-600 hover:underline font-bold cursor-pointer"
                  >
                    {t('cartW1.clearAll')}
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Items List */}
          <div className="flex-1 overflow-y-auto p-5 space-y-3.5 bg-[#FAFAFB]">
            {items.length === 0 ? (
              <div className="text-center py-16 space-y-3 bg-white rounded-2xl border border-slate-200 p-6">
                <div className="w-14 h-14 rounded-full bg-slate-100 flex items-center justify-center mx-auto text-slate-400">
                  <ShoppingBag size={26} />
                </div>
                <h4 className="font-bold text-slate-900 text-sm">
                  {t('cartW1.emptyTitle')}
                </h4>
                <p className="text-xs text-slate-500 max-w-xs mx-auto">
                  {t('cartW1.emptyDesc')}
                </p>
                <button
                  type="button"
                  onClick={onClose}
                  className="mt-2 inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#14171C] text-white text-xs font-bold hover:bg-blue-600 transition-colors cursor-pointer"
                >
                  <span>{t('cartW1.exploreNow')}</span>
                  <ArrowRight size={14} />
                </button>
              </div>
            ) : (
              items.map((item) => {
                const isSelected = selectedIdSet.has(item.id);
                return (
                <div
                  key={item.id}
                  className={`p-3.5 rounded-2xl border bg-white shadow-2xs flex gap-3 transition-opacity ${
                    isSelected ? 'border-slate-200' : 'border-slate-200/60 opacity-70'
                  }`}
                >
                  <div className="flex items-center pt-1">
                    <input
                      type="checkbox"
                      checked={isSelected}
                      onChange={() => onToggleSelectItem?.(item.id)}
                      aria-label={`Select ${item.product.name}`}
                      className="w-4 h-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500 cursor-pointer"
                    />
                  </div>
                  <img
                    src={item.product.image_url}
                    alt={item.product.name}
                    className="w-20 h-24 object-cover object-top rounded-xl border border-slate-200/80 flex-shrink-0"
                  />
                  <div className="flex-1 min-w-0 flex flex-col justify-between">
                    <div>
                      <div className="flex items-start justify-between gap-1">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-blue-600">
                          {item.product.brand_name}
                        </span>
                        <button
                          type="button"
                          onClick={() => onRemoveItem(item.id)}
                          className="text-slate-400 hover:text-rose-600 transition-colors p-0.5 cursor-pointer"
                          title={t('cartW1.removeItem')}
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                      <h5 className="text-xs font-bold text-slate-900 line-clamp-1 mt-0.5">
                        {getLocalizedProductName(item.product, locale)}
                      </h5>

                      {/* Inline Variant / Size Switcher + AI Badge */}
                      <div className="flex items-center gap-2 mt-2 flex-wrap">
                        {onChangeVariant && item.product.variants.length > 1 ? (
                          <select
                            value={item.variant.id}
                            onChange={(e) => onChangeVariant(item.id, e.target.value)}
                            aria-label={t('cartW1.selectSizeAria')}
                            className="px-2 py-1 rounded-lg text-[11px] font-bold bg-slate-100 hover:bg-slate-200/70 text-slate-900 border border-slate-200 focus:outline-none focus:border-blue-600 cursor-pointer"
                          >
                            {item.product.variants.map((v) => (
                              <option key={v.id} value={v.id}>
                                {`${t('cartW1.sizePrefix')} ${v.size_label} · ${v.color_name.split('(')[0].trim()}`}
                              </option>
                            ))}
                          </select>
                        ) : (
                          <span className="px-2 py-0.5 rounded-lg text-[11px] font-bold bg-slate-100 text-slate-800 border border-slate-200">
                            {t('cartW1.sizePrefix')}: {item.variant.size_label}
                          </span>
                        )}

                        {item.is_ai_recommended && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                            <Sparkles size={10} />
                            <span>
                              {t('cartW1.fitMatchBadge', { score: item.fit_score })}
                            </span>
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center justify-between mt-2.5 pt-2 border-t border-slate-100">
                      <div className="flex items-center border border-slate-200 rounded-lg overflow-hidden bg-slate-50">
                        <button
                          type="button"
                          disabled={item.quantity <= 1}
                          onClick={() => onUpdateQuantity(item.id, -1)}
                          className="w-6 h-6 flex items-center justify-center text-xs font-bold text-slate-700 hover:bg-slate-200 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                        >
                          -
                        </button>
                        <span className="w-7 text-center text-xs font-mono font-bold text-slate-900">
                          {item.quantity}
                        </span>
                        <button
                          type="button"
                          disabled={item.quantity >= Math.max(1, item.variant.stock || 1)}
                          onClick={() => onUpdateQuantity(item.id, 1)}
                          title={
                            item.quantity >= Math.max(1, item.variant.stock || 1)
                              ? t('cartW1.maxStockReached')
                              : undefined
                          }
                          className="w-6 h-6 flex items-center justify-center text-xs font-bold text-slate-700 hover:bg-slate-200 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                        >
                          +
                        </button>
                      </div>

                      <div className="text-right">
                        <span className="font-black text-sm text-slate-950 whitespace-nowrap">
                          {((item.product.sale_price || item.product.price) * item.quantity).toLocaleString('vi-VN')}&nbsp;₫
                        </span>
                        {item.product.sale_price && (
                          <span className="block text-[10px] text-slate-400 line-through whitespace-nowrap">
                            {(item.product.price * item.quantity).toLocaleString('vi-VN')}&nbsp;₫
                          </span>
                        )}
                      </div>
                    </div>

                  </div>
                </div>
                );
              })
            )}
          </div>

          {/* Sticky Footer Checkout */}
          {items.length > 0 && (
            <div className="p-5 border-t border-slate-200 bg-white space-y-3 shadow-[0_-8px_24px_rgba(0,0,0,0.04)]">
              {!isAuthenticated ? (
                <p className="text-xs font-medium text-slate-600 bg-slate-50 border border-slate-200 rounded-xl p-3">
                  {t('cartW1.pricingSignInHint')}
                </p>
              ) : selectedItems.length === 0 ? null : previewLoading ? (
                <div className="text-xs font-medium text-blue-700 bg-blue-50 border border-blue-200 rounded-xl p-3">
                  {t('cartW1.pricingLoading')}
                </div>
              ) : previewError ? (
                <div className="flex items-start gap-2 text-xs font-semibold text-rose-700 bg-rose-50 border border-rose-200 rounded-xl p-3">
                  <AlertCircle size={15} className="shrink-0 mt-0.5" />
                  <span>{previewError}</span>
                </div>
              ) : preview ? (
                <div className="space-y-1.5 text-xs">
                  <div className="flex justify-between gap-2 text-slate-500">
                    <span>{t('cartW1.subtotal', { count: totalQty })}</span>
                    <span className="font-semibold text-slate-800 whitespace-nowrap">
                      {preview.subtotalVnd.toLocaleString('vi-VN')}&nbsp;₫
                    </span>
                  </div>
                  {preview.comboDiscountVnd > 0 && (
                    <div className="flex justify-between gap-2 text-emerald-700 font-bold">
                      <span className="inline-flex items-center gap-1">
                        <Tag size={12} className="shrink-0" />
                        <span>{t('cartW1.comboDiscountLabel')}</span>
                      </span>
                      <span className="whitespace-nowrap">
                        -{preview.comboDiscountVnd.toLocaleString('vi-VN')}&nbsp;₫
                      </span>
                    </div>
                  )}
                  <div className="flex justify-between gap-2 text-slate-500">
                    <span>{t('cartW1.shippingLabel')}</span>
                    <span
                      className={`whitespace-nowrap ${
                        preview.shippingFeeVnd === 0 ? 'text-emerald-700 font-bold' : 'font-semibold text-slate-800'
                      }`}
                    >
                      {preview.shippingFeeVnd === 0
                        ? t('cartW1.shippingFree')
                        : `${preview.shippingFeeVnd.toLocaleString('vi-VN')}\u00A0₫`}
                    </span>
                  </div>
                  <div className="flex justify-between gap-2 text-sm font-black text-slate-950 pt-2 border-t border-slate-200">
                    <span>{t('cartW1.totalAmountLabel')}</span>
                    <span className="text-base text-rose-600 whitespace-nowrap">
                      {preview.totalAmountVnd.toLocaleString('vi-VN')}&nbsp;₫
                    </span>
                  </div>
                </div>
              ) : null}

              <button
                type="button"
                disabled={!canProceedCheckout}
                onClick={onCheckout}
                className={`w-full py-3.5 px-4 rounded-xl font-bold text-sm shadow-md flex items-center justify-center gap-2 transition-all ${
                  canProceedCheckout
                    ? 'bg-[#14171C] hover:bg-blue-600 active:scale-[0.98] text-white cursor-pointer'
                    : 'bg-slate-200 text-slate-400 cursor-not-allowed'
                }`}
              >
                <span className="whitespace-nowrap">
                  {selectedItems.length > 0
                    ? t('cartW1.checkoutBtnCount', { count: selectedItems.length })
                    : t('cartW1.selectAtLeastOne')}
                </span>
                <ArrowRight size={16} className="shrink-0" />
              </button>

              <div className="flex items-center justify-center gap-3 text-[11px] text-slate-500">
                <span className="flex items-center gap-1">
                  <ShieldCheck size={13} className="text-emerald-600" />
                  <span>{t('cartW1.fitProtected')}</span>
                </span>
                <span>•</span>
                <span className="flex items-center gap-1">
                  <RotateCcw size={12} className="text-blue-600" />
                  <span>{t('cartW1.swap14Days')}</span>
                </span>
              </div>
            </div>
          )}

        </div>
      </div>
    </div>
  );
};

