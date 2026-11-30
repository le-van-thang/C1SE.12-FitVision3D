import React from 'react';
import { ShoppingBag } from 'lucide-react';
import { MOCK_PRODUCTS } from './mockProducts';

interface StoreLookbookComboSectionProps {
  locale: 'vi' | 'en';
  onOpenVirtualStudio: () => void;
  onAddComboToCart: (productIds: string[]) => void;
}

const COMBO_LOOKS = [
  {
    id: 'combo-milan',
    titleVi: 'Set Công Sở Milan Chuẩn Phom Ý',
    titleEn: 'Milan Office Signature Set',
    subVi: 'Sơ Mi Oxford Ai Cập + Quần Tây Xếp Ly Đôi Úc',
    subEn: 'Egyptian Oxford Shirt + Australian Wool Trousers',
    productIds: ['prod-01', 'prod-03'],
    savings: 175000,
    imgLeft: MOCK_PRODUCTS[0].image_url,
    imgRight: MOCK_PRODUCTS[2].image_url,
  },
  {
    id: 'combo-riviera',
    titleVi: 'Set Smart-Casual Linen Cuối Tuần',
    titleEn: 'Riviera Smart-Casual Linen Set',
    subVi: 'Blazer Linen Pháp + Quần Chino Co Giãn 4 Chiều',
    subEn: 'French Linen Blazer + 4-Way Stretch Chinos',
    productIds: ['prod-05', 'prod-06'],
    savings: 200000,
    imgLeft: MOCK_PRODUCTS[4].image_url,
    imgRight: MOCK_PRODUCTS[5].image_url,
  },
];

export const StoreLookbookComboSection: React.FC<StoreLookbookComboSectionProps> = ({
  locale,
  onOpenVirtualStudio,
  onAddComboToCart,
}) => (
  <section id="lookbook-combo" className="pt-8 mt-4 border-t border-slate-200 space-y-5">
    <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2">
      <div>
        <span className="text-[11px] font-bold uppercase tracking-[0.2em] text-blue-600">
          {locale === 'en' ? '3D Coordinated Looks' : 'Phối Đồ Chuẩn Phom 3D'}
        </span>
        <h3 className="font-display text-xl sm:text-2xl font-bold text-[#14171C] mt-0.5">
          {locale === 'en'
            ? 'Mix & Match Bundles — Better Together'
            : 'Combo Phối Đồ Chuẩn Phom — Mua Cả Bộ Tiết Kiệm Hơn'}
        </h3>
      </div>
      <button
        type="button"
        onClick={onOpenVirtualStudio}
        className="self-start sm:self-auto text-xs font-bold text-blue-600 hover:underline flex items-center gap-1 cursor-pointer"
      >
        <span>{locale === 'en' ? 'Preview in 3D Fitting Room »' : 'Thử phối đồ trong Phòng 3D »'}</span>
      </button>
    </div>

    <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
      {COMBO_LOOKS.map((combo) => {
        const bundleProducts = MOCK_PRODUCTS.filter((p) => combo.productIds.includes(p.id));
        const totalBundlePrice = bundleProducts.reduce((sum, p) => sum + (p.sale_price || p.price), 0);
        return (
          <div
            key={combo.id}
            className="rounded-2xl bg-[#F4F5F7] border border-slate-200 p-4 flex flex-col sm:flex-row gap-4 items-stretch"
          >
            <div className="grid grid-cols-2 gap-2 sm:w-44 flex-shrink-0">
              <img
                src={combo.imgLeft}
                alt=""
                className="w-full h-36 sm:h-40 object-cover object-top rounded-xl border border-white shadow-xs"
                loading="lazy"
              />
              <img
                src={combo.imgRight}
                alt=""
                className="w-full h-36 sm:h-40 object-cover object-top rounded-xl border border-white shadow-xs"
                loading="lazy"
              />
            </div>

            <div className="flex-1 flex flex-col justify-between space-y-3">
              <div>
                <span className="inline-block px-2 py-0.5 rounded bg-rose-600 text-white text-[10px] font-bold">
                  {locale === 'en'
                    ? `Save ${combo.savings.toLocaleString('vi-VN')}₫`
                    : `Tiết kiệm ${combo.savings.toLocaleString('vi-VN')}₫`}
                </span>
                <h4 className="font-display text-base font-bold text-slate-950 mt-1.5">
                  {locale === 'en' ? combo.titleEn : combo.titleVi}
                </h4>
                <p className="text-xs text-slate-600 mt-0.5">
                  {locale === 'en' ? combo.subEn : combo.subVi}
                </p>
              </div>

              <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-200/80">
                <div>
                  <span className="text-[10px] text-slate-500 block">
                    {locale === 'en' ? 'Bundle Total' : 'Trọn bộ 2 món'}
                  </span>
                  <span className="font-black text-sm text-slate-950">
                    {totalBundlePrice.toLocaleString('vi-VN')} ₫
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => onAddComboToCart(combo.productIds)}
                  className="px-3.5 py-2 rounded-xl bg-[#14171C] hover:bg-blue-600 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer transition-colors"
                >
                  <ShoppingBag size={13} />
                  <span>{locale === 'en' ? 'Add Full Look' : 'Mua Trọn Bộ'}</span>
                </button>
              </div>
            </div>
          </div>
        );
      })}
    </div>
  </section>
);

