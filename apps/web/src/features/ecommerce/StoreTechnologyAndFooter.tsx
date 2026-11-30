import React from 'react';
import {
  Camera,
  Layers,
  RotateCcw,
  Ruler,
  Scissors,
  ShieldCheck,
  Store,
  TrendingUp,
  Truck,
} from 'lucide-react';

interface StoreTechnologyAndFooterProps {
  locale: 'vi' | 'en';
  t: (key: string, fallback?: string) => string;
  onOpenBiometrics: () => void;
  onOpenOnboarding: () => void;
}

export const StoreTechnologyAndFooter: React.FC<StoreTechnologyAndFooterProps> = ({
  locale,
  t,
  onOpenBiometrics,
  onOpenOnboarding,
}) => (
  <>
    {/* ── BAND 6: MINIMALIST TECHNOLOGY TRUST STRIP ── */}
    <section className="bg-white border-t border-slate-200 py-12 md:py-16">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="text-center max-w-2xl mx-auto mb-10">
          <span className="text-[11px] font-bold uppercase tracking-[0.2em] text-blue-600">
            {t('ecommerce.tech.subtitle', 'Công Nghệ Đằng Sau Sự Vừa Vặn')}
          </span>
          <h2 className="font-display text-2xl sm:text-3xl font-bold text-[#14171C] tracking-tight mt-1.5">
            {t('ecommerce.tech.title', 'Tại Sao FitVision 3D Chuẩn Xác Hơn Bảng Size Thông Thường?')}
          </h2>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          <div className="p-6 rounded-2xl bg-[#FAFAFB] border border-slate-200/90 space-y-3">
            <div className="w-10 h-10 rounded-xl bg-blue-50 border border-blue-200/70 text-blue-600 flex items-center justify-center">
              <Ruler size={20} />
            </div>
            <h3 className="font-bold text-slate-900 text-sm">
              {t('ecommerce.tech.f1Title', 'Xấp Xỉ Elip Ramanujan 3D')}
            </h3>
            <p className="text-xs text-slate-600 leading-relaxed">
              {t(
                'ecommerce.tech.f1Desc',
                'Không dùng ước lượng thô sơ. Hệ thống cắt lớp mặt phẳng ngực, eo, hông và áp dụng tích phân chu vi elip bậc hai kết hợp mật độ mô sinh học Siri-Deurenberg để trích xuất số đo thực tế.'
              )}
            </p>
          </div>

          <div className="p-6 rounded-2xl bg-[#FAFAFB] border border-slate-200/90 space-y-3">
            <div className="w-10 h-10 rounded-xl bg-emerald-50 border border-emerald-200/70 text-emerald-600 flex items-center justify-center">
              <ShieldCheck size={20} />
            </div>
            <h3 className="font-bold text-slate-900 text-sm">
              {t('ecommerce.tech.f2Title', 'Bảo Mật Quyền Riêng Tư Tuyệt Đối')}
            </h3>
            <p className="text-xs text-slate-600 leading-relaxed">
              {t(
                'ecommerce.tech.f2Desc',
                'Ảnh chụp của khách hàng chỉ được xử lý tạm thời và tự động xóa vĩnh viễn ngay sau khi đo xong. Hoàn toàn không lưu trữ hình ảnh nhạy cảm trên máy chủ.'
              )}
            </p>
          </div>

          <div className="p-6 rounded-2xl bg-[#FAFAFB] border border-slate-200/90 space-y-3">
            <div className="w-10 h-10 rounded-xl bg-amber-50 border border-amber-200/70 text-amber-600 flex items-center justify-center">
              <TrendingUp size={20} />
            </div>
            <h3 className="font-bold text-slate-900 text-sm">
              {t('ecommerce.tech.f3Title', 'Độ Cử Động Chuẩn Phom (Ease Allowance)')}
            </h3>
            <p className="text-xs text-slate-600 leading-relaxed">
              {t(
                'ecommerce.tech.f3Desc',
                'Áo quần không bao giờ may bằng khít với da thịt. FitVision 3D tính toán chính xác độ chùng vải (ease: +3cm đến +6cm) để đảm bảo bạn mặc đẹp nhưng vẫn cử động thoải mái khi làm việc.'
              )}
            </p>
          </div>
        </div>
      </div>
    </section>

    {/* ── BAND 6B: 4-COLUMN COMMITMENT BAR (WARM CHAMPAGNE #F5EBD8) ── */}
    <section className="bg-[#F5EBD8] border-t border-amber-200/80 py-6">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 sm:gap-6">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-white border border-amber-200 flex items-center justify-center text-[#14171C] flex-shrink-0 shadow-2xs">
              <Truck size={18} />
            </div>
            <div>
              <h4 className="text-xs font-extrabold text-slate-950">
                {locale === 'en' ? 'Express Freeship' : 'Freeship Toàn Quốc'}
              </h4>
              <p className="text-[11px] text-slate-700">
                {locale === 'en' ? 'Orders from 1,000,000₫ & ISO VIP' : 'Giao hỏa tốc nội thành từ 1.000.000₫'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-white border border-amber-200 flex items-center justify-center text-[#14171C] flex-shrink-0 shadow-2xs">
              <RotateCcw size={18} />
            </div>
            <div>
              <h4 className="text-xs font-extrabold text-slate-950">
                {locale === 'en' ? '14-Day Fit Adjustment' : 'Đổi Sửa Size 14 Ngày'}
              </h4>
              <p className="text-[11px] text-slate-700">
                {locale === 'en' ? 'Complimentary size swap guaranteed' : 'Miễn phí đổi size tận nhà 100%'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-white border border-amber-200 flex items-center justify-center text-[#14171C] flex-shrink-0 shadow-2xs">
              <ShieldCheck size={18} />
            </div>
            <div>
              <h4 className="text-xs font-extrabold text-slate-950">
                {locale === 'en' ? '100% Zero-Save Privacy' : 'Không Lưu Ảnh Chụp 100%'}
              </h4>
              <p className="text-[11px] text-slate-700">
                {locale === 'en' ? 'Zero photo storage on servers' : 'Không lưu trữ ảnh chụp vóc dáng'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-white border border-amber-200 flex items-center justify-center text-[#14171C] flex-shrink-0 shadow-2xs">
              <Ruler size={18} />
            </div>
            <div>
              <h4 className="text-xs font-extrabold text-slate-950">
                {locale === 'en' ? 'ISO 8559-1 Standard' : 'Chuẩn Nhân Trắc ISO 8559'}
              </h4>
              <p className="text-[11px] text-slate-700">
                {locale === 'en' ? '13-point precision body mapping' : 'Hiệu chuẩn Ease Allowance từng cm'}
              </p>
            </div>
          </div>
        </div>
      </div>
    </section>

    {/* ── BAND 7: DEEP CHARCOAL EDITORIAL FOOTER ── */}
    <footer className="bg-[#14171C] text-slate-300 text-xs pt-14 pb-24 md:pb-12 border-t border-white/10">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-8">
        <div className="grid grid-cols-1 md:grid-cols-4 gap-8 pb-8 border-b border-white/10">
          <div className="md:col-span-2 space-y-3.5 text-left">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-lg bg-blue-600 text-white flex items-center justify-center shadow-md shadow-blue-600/30">
                <Scissors size={18} strokeWidth={2.2} />
              </div>
              <div className="flex items-center gap-2">
                <span className="font-extrabold text-lg text-white tracking-tight">
                  FitVision <span className="text-blue-400">3D</span>
                </span>
                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-white/10 text-slate-200 border border-white/15">
                  {t('ecommerce.footer.smartTailoring', 'Đo Size 3D Thông Minh')}
                </span>
              </div>
            </div>

            <p className="text-xs text-slate-400 font-normal leading-relaxed max-w-md">
              {t(
                'ecommerce.footer.desc',
                'Nền tảng thương mại điện tử thời trang ứng dụng công nghệ quét 3D và nhân trắc học ISO 8559-1. Đảm bảo chọn đúng size vừa vặn hoàn hảo từng centimet, xóa bỏ nỗi lo mua nhầm kích cỡ.'
              )}
            </p>

            <div className="flex flex-wrap items-center gap-2.5 pt-1">
              <div className="px-3 py-1.5 rounded-lg bg-white/5 border border-white/10 text-[11px] text-slate-200 flex items-center gap-2">
                <ShieldCheck size={14} className="text-emerald-400" />
                <span>{t('ecommerce.footer.guarantee', 'Cam kết vừa vặn 100% đổi trả miễn phí')}</span>
              </div>
            </div>

            <div className="flex items-center gap-2 pt-1 flex-wrap">
              {['PayPal Checkout', 'Escrow Bảo Chứng', 'USD / VND'].map((pm) => (
                <span
                  key={pm}
                  className="px-2.5 py-1 rounded bg-white/5 border border-white/10 text-[10px] font-mono font-bold text-slate-300"
                >
                  {pm}
                </span>
              ))}
            </div>
          </div>

          <div className="space-y-3 text-left">
            <h4 className="text-xs font-extrabold text-white uppercase tracking-wider">
              {t('ecommerce.footer.services', 'Dịch Vụ & Đo Đạc')}
            </h4>
            <ul className="space-y-2.5 text-slate-400">
              <li>
                <a href="/dashboard" className="hover:text-white transition-colors duration-200 flex items-center gap-2 font-medium">
                  <Camera size={13} className="text-blue-400" />
                  <span>{t('ecommerce.footer.booth', 'Buồng Quét 3D Online')}</span>
                </a>
              </li>
              <li>
                <button
                  type="button"
                  onClick={onOpenBiometrics}
                  className="hover:text-white transition-colors duration-200 flex items-center gap-2 bg-transparent border-0 cursor-pointer text-left p-0 text-xs text-slate-400 font-medium"
                >
                  <Ruler size={13} className="text-amber-400" />
                  <span>{t('ecommerce.footer.sizingGuide', 'Hướng Dẫn Lấy Số Đo')}</span>
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={onOpenOnboarding}
                  className="hover:text-white transition-colors duration-200 flex items-center gap-2 bg-transparent border-0 cursor-pointer text-left p-0 text-xs text-slate-400 font-medium"
                >
                  <Store size={13} className="text-emerald-400" />
                  <span>{t('ecommerce.footer.registerMerchant', 'Dành Cho Đối Tác & Thương Hiệu')}</span>
                </button>
              </li>
            </ul>
          </div>

          <div className="space-y-3 text-left">
            <h4 className="text-xs font-extrabold text-white uppercase tracking-wider">
              {t('ecommerce.footer.connect', 'Kết Nối & Hỗ Trợ')}
            </h4>
            <ul className="space-y-2.5 text-slate-400">
              <li>
                <a
                  href="https://github.com/le-van-thang/C1SE.12-FitVision3D"
                  target="_blank"
                  rel="noreferrer"
                  className="hover:text-white transition-colors duration-200 flex items-center gap-2 font-medium"
                >
                  <Layers size={13} className="text-purple-400" />
                  <span>{t('ecommerce.footer.github', 'GitHub Repository')}</span>
                </a>
              </li>
              <li className="text-[11px] text-slate-400 font-medium">
                {t('ecommerce.footer.supportEmail', 'Hỗ trợ: support@fitvision3d.com')}
              </li>
              <li className="text-[11px] text-slate-400 font-medium">
                {t('ecommerce.footer.hours', 'Hoạt động: 8:00 - 21:00 (T2 - CN)')}
              </li>
            </ul>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row items-center justify-between gap-4 text-[11px] text-slate-400">
          <div className="flex items-center gap-2 flex-wrap justify-center sm:justify-start">
            <span className="font-semibold text-white">© 2026 FitVision 3D Inc.</span>
            <span className="text-slate-600">•</span>
            <span className="px-2 py-0.5 rounded bg-white/5 border border-white/10 text-slate-300 font-mono text-[10px]">
              {t('ecommerce.footer.isoBadge', 'Chuẩn ISO 8559-1:2014')}
            </span>
            <span className="px-2 py-0.5 rounded bg-emerald-500/15 border border-emerald-400/30 text-emerald-300 font-mono text-[10px]">
              {t('ecommerce.footer.privacyBadge', 'Bảo Mật Ảnh 100%')}
            </span>
          </div>

          <p className="text-slate-400 text-center sm:text-right font-medium">
            {t('ecommerce.footer.tagline', 'Thời Trang Vừa Vặn Chuẩn Xác Cho Mọi Vóc Dáng')}
          </p>
        </div>
      </div>
    </footer>
  </>
);

