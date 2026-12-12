import React from 'react';
import { ShoppingBag, Store } from 'lucide-react';
import type { DbPublicCombo } from '@/services/commerceApi';
import { useI18n } from '@/i18n';

interface StoreLookbookComboSectionProps {
  locale: 'vi' | 'en';
  combos: DbPublicCombo[];
  loading?: boolean;
  onOpenVirtualStudio: () => void;
  onAddComboToCart: (combo: DbPublicCombo) => void;
}

export const StoreLookbookComboSection: React.FC<StoreLookbookComboSectionProps> = ({
  locale,
  combos,
  loading = false,
  onOpenVirtualStudio,
  onAddComboToCart,
}) => {
  const { t } = useI18n();

  if (!loading && combos.length === 0) {
    return null;
  }

  return (
    <section id="lookbook-combo" className="pt-8 mt-4 border-t border-slate-200 space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2">
        <div>
          <span className="text-[11px] font-bold uppercase tracking-[0.2em] text-blue-600">
            {t('storefrontW1.comboEyebrow')}
          </span>
          <h3 className="font-display text-xl sm:text-2xl font-bold text-[#14171C] mt-0.5">
            {t('storefrontW1.comboHeading')}
          </h3>
        </div>
        <button
          type="button"
          onClick={onOpenVirtualStudio}
          className="self-start sm:self-auto text-xs font-bold text-blue-600 hover:underline flex items-center gap-1 cursor-pointer whitespace-nowrap"
        >
          <span>{t('storefrontW1.comboPreviewStudio')}</span>
        </button>
      </div>

      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          {[0, 1].map((idx) => (
            <div
              key={idx}
              className="rounded-2xl bg-[#F4F5F7] border border-slate-200 p-4 h-44 animate-pulse"
            />
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          {combos.map((combo) => {
            const leftItem = combo.items[0];
            const rightItem = combo.items[1];
            const totalItemQty = combo.items.reduce((s, it) => s + it.requiredQuantity, 0);
            const title = locale === 'en' ? combo.titleEn || combo.titleVi : combo.titleVi;
            const subtitle = locale === 'en' ? combo.subtitleEn || combo.subtitleVi : combo.subtitleVi;

            return (
              <div
                key={combo.id}
                className="rounded-2xl bg-[#F4F5F7] border border-slate-200 p-4 flex flex-col sm:flex-row gap-4 items-stretch"
              >
                <div className="grid grid-cols-2 gap-2 sm:w-44 flex-shrink-0">
                  {leftItem?.imageUrl && (
                    <img
                      src={leftItem.imageUrl}
                      alt={locale === 'en' && leftItem.nameEn ? leftItem.nameEn : leftItem.name}
                      className="w-full h-36 sm:h-40 object-cover object-top rounded-xl border border-white shadow-xs"
                      loading="lazy"
                    />
                  )}
                  {rightItem?.imageUrl && (
                    <img
                      src={rightItem.imageUrl}
                      alt={locale === 'en' && rightItem.nameEn ? rightItem.nameEn : rightItem.name}
                      className="w-full h-36 sm:h-40 object-cover object-top rounded-xl border border-white shadow-xs"
                      loading="lazy"
                    />
                  )}
                </div>

                <div className="flex-1 min-w-0 flex flex-col justify-between space-y-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {combo.effectiveDiscountVnd > 0 && (
                        <span className="inline-block px-2 py-0.5 rounded bg-rose-600 text-white text-[10px] font-bold whitespace-nowrap">
                          {t('storefrontW1.comboSaveBadge', {
                            amount: combo.effectiveDiscountVnd.toLocaleString('vi-VN'),
                          })}
                        </span>
                      )}
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-white border border-slate-200 text-[10px] font-bold text-slate-700 whitespace-nowrap">
                        <Store size={10} className="text-blue-600 shrink-0" />
                        <span>{combo.shopName}</span>
                      </span>
                      {!combo.isAvailable && (
                        <span className="inline-block px-2 py-0.5 rounded bg-slate-200 text-slate-700 text-[10px] font-bold whitespace-nowrap">
                          {t('storefrontW1.comboOutOfStockBadge')}
                        </span>
                      )}
                    </div>
                    <h4 className="font-display text-base font-bold text-slate-950 mt-1.5">
                      {title}
                    </h4>
                    {subtitle && (
                      <p className="text-xs text-slate-600 mt-0.5">
                        {subtitle}
                      </p>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200/80">
                    <div className="min-w-0">
                      <span className="text-[10px] text-slate-500 block whitespace-nowrap">
                        {t('storefrontW1.comboBundleTotal', { count: totalItemQty })}
                      </span>
                      <div className="flex items-baseline gap-2 flex-wrap">
                        <span className="font-black text-sm text-rose-600 whitespace-nowrap">
                          {combo.comboPriceVnd.toLocaleString('vi-VN')}&nbsp;₫
                        </span>
                        {combo.effectiveDiscountVnd > 0 && (
                          <span className="text-[11px] text-slate-400 line-through whitespace-nowrap">
                            {combo.originalTotalVnd.toLocaleString('vi-VN')}&nbsp;₫
                          </span>
                        )}
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={!combo.isAvailable}
                      onClick={() => onAddComboToCart(combo)}
                      className={`px-3.5 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${
                        combo.isAvailable
                          ? 'bg-[#14171C] hover:bg-blue-600 text-white cursor-pointer'
                          : 'bg-slate-200 text-slate-500 cursor-not-allowed'
                      }`}
                    >
                      <ShoppingBag size={13} className="shrink-0" />
                      <span>{t('storefrontW1.comboAddFullLook')}</span>
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
};
