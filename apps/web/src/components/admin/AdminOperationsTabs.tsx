import React, { useEffect, useMemo, useState } from 'react';
import {
  TrendingUp,
  ShoppingBag,
  Store as StoreIcon,
  Users,
  Eye,
  EyeOff,
  Search,
  Tag,
  Megaphone,
  Plus,
  Trash2,
  RotateCcw,
  Save,
  ArrowRight,
  CreditCard,
} from 'lucide-react';
import type { Order, OrderStatus } from '@/features/ecommerce/types';
import { OrderRefundBankModal } from '@/components/commerce/OrderRefundBankModal';
import { VoucherMetaSummary } from '@/components/commerce/VoucherMetaSummary';
import { getVoucherRuntimeMeta } from '@/utils/voucherDisplay';
import { MOCK_PRODUCTS } from '@/features/ecommerce/mockProducts';
import type { AdminStats, AdminStoreItem } from '@/services/adminApi';
import { commerceApi } from '@/services/commerceApi';
import {
  type PlatformConfig,
  type PlatformVoucher,
  resetPlatformConfig,
} from '@/services/platformConfig';
import { useI18n } from '@/i18n';

interface OverviewProps {
  stats: AdminStats;
  stores: AdminStoreItem[];
  orders: Order[];
  config: PlatformConfig;
  payoutSummary?: {
    totalPlatformCommissionVnd?: number;
    totalPayPalFeeVnd?: number;
    totalPaidOutVnd?: number;
    totalReadyDisburseVnd?: number;
    totalProcessingVnd?: number;
    totalEscrowHoldVnd?: number;
  } | null;
  onNavigateTab: (tab: 'OVERVIEW' | 'STORES' | 'USERS' | 'ORDERS' | 'CATALOG' | 'CMS' | 'AUDIT') => void;
}

const ORDER_STATUS_META: Record<OrderStatus, { labelKey: string; badgeCls: string; barCls: string }> = {
  pending: {
    labelKey: 'adminOpsW3.statusPending',
    badgeCls: 'bg-amber-50 text-amber-800 border-amber-200',
    barCls: 'bg-amber-500',
  },
  confirmed: {
    labelKey: 'adminOpsW3.statusConfirmed',
    badgeCls: 'bg-sky-50 text-sky-700 border-sky-200',
    barCls: 'bg-sky-500',
  },
  shipping: {
    labelKey: 'adminOpsW3.statusShipping',
    badgeCls: 'bg-blue-50 text-blue-700 border-blue-200',
    barCls: 'bg-blue-600',
  },
  completed: {
    labelKey: 'adminOpsW3.statusCompleted',
    badgeCls: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    barCls: 'bg-emerald-500',
  },
  cancelled: {
    labelKey: 'adminOpsW3.statusCancelled',
    badgeCls: 'bg-rose-50 text-rose-700 border-rose-200',
    barCls: 'bg-rose-500',
  },
};

export const AdminOverviewSection: React.FC<OverviewProps> = ({
  stats,
  stores,
  orders,
  config,
  payoutSummary,
  onNavigateTab,
}) => {
  const { t, locale } = useI18n();
  const validOrders = orders.filter(
    (o) =>
      o.status !== 'cancelled' &&
      o.payment_status !== 'refunded' &&
      o.payment_status !== 'refund_pending' &&
      String(o.return_status || '').toUpperCase() !== 'REFUNDED' &&
      (o.payment_status === 'paid' || o.status === 'completed')
  );
  const totalGmv = validOrders.reduce((s, o) => s + (o.total_amount || 0), 0);
  const platformFeePct = Math.round((config.paypalPlatformFeeRate ?? 0.05) * 100);
  const platformCommissionVnd =
    payoutSummary?.totalPlatformCommissionVnd !== undefined
      ? Math.round(payoutSummary.totalPlatformCommissionVnd)
      : Math.round(totalGmv * (config.paypalPlatformFeeRate ?? 0.05));
  const paypalFeeVnd = Math.round(payoutSummary?.totalPayPalFeeVnd || 0);
  const shopNetTotalVnd =
    payoutSummary !== undefined && payoutSummary !== null
      ? Math.round(
          (payoutSummary.totalPaidOutVnd || 0) +
            (payoutSummary.totalReadyDisburseVnd || 0) +
            (payoutSummary.totalProcessingVnd || 0) +
            (payoutSummary.totalEscrowHoldVnd || 0)
        )
      : Math.max(0, totalGmv - platformCommissionVnd - paypalFeeVnd);
  const completedCount = orders.filter((o) => o.status === 'completed').length;
  const pendingOrders = orders.filter((o) => o.status === 'pending' || o.status === 'confirmed');
  const pendingStores = stores.filter((s) => s.status === 'PENDING');

  const storeRevenueMap = useMemo(() => {
    const map = new Map<string, { name: string; revenue: number; count: number }>();
    validOrders.forEach((o) => {
      const name = o.store_name || 'FitVision Atelier';
      const cur = map.get(name) || { name, revenue: 0, count: 0 };
      cur.revenue += o.total_amount || 0;
      cur.count += 1;
      map.set(name, cur);
    });
    return Array.from(map.values()).sort((a, b) => b.revenue - a.revenue);
  }, [validOrders]);

  const activeVouchersCount = config.vouchers.filter((v) => v.active).length;
  const [liveProductCount, setLiveProductCount] = useState<number | null>(null);

  useEffect(() => {
    let active = true;
    commerceApi.getBootstrap(true).then((res) => {
      if (active && res.success && Array.isArray(res.data?.products)) {
        setLiveProductCount(res.data.products.length);
      }
    });
    return () => {
      active = false;
    };
  }, []);

  const totalCatalogProducts = liveProductCount ?? 0;
  const visibleCatalogCount = Math.max(0, totalCatalogProducts - config.hiddenProductIds.length);

  return (
    <div className="space-y-6">
      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="rounded-2xl bg-white border border-slate-200/90 p-5 shadow-xs hover:shadow-md transition">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
              {t('adminOpsW3.kpiGmv')}
            </span>
            <div className="p-2 rounded-xl bg-emerald-50 border border-emerald-200/80 text-emerald-700">
              <TrendingUp size={18} />
            </div>
          </div>
          <div className="mt-2.5 text-2xl font-black font-mono text-[#14161A] tabular-nums">
            {totalGmv.toLocaleString('vi-VN')} ₫
          </div>
          <p className="text-[11px] text-emerald-700 font-semibold mt-1">
            {t('adminOpsW3.kpiGmvSub', { valid: validOrders.length, completed: completedCount })}
          </p>
          <div className="mt-2 pt-2 border-t border-slate-100 space-y-0.5 text-[10.5px] font-mono tabular-nums text-slate-600">
            <div className="flex justify-between gap-2">
              <span>{locale === 'en' ? `Platform Fee (${platformFeePct}%):` : `Hoa hồng sàn (${platformFeePct}%):`}</span>
              <strong className="text-blue-700">{platformCommissionVnd.toLocaleString('vi-VN')} ₫</strong>
            </div>
            <div className="flex justify-between gap-2">
              <span>{locale === 'en' ? 'PayPal Gateway Fee:' : 'Phí cổng PayPal:'}</span>
              <strong className="text-rose-600">-{paypalFeeVnd.toLocaleString('vi-VN')} ₫</strong>
            </div>
            <div className="flex justify-between gap-2">
              <span>{locale === 'en' ? 'Shops Net Payout:' : 'Thực nhận Gian hàng:'}</span>
              <strong className="text-emerald-700">{shopNetTotalVnd.toLocaleString('vi-VN')} ₫</strong>
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={() => onNavigateTab('STORES')}
          className="text-left rounded-2xl bg-white border border-slate-200/90 hover:border-[#C8963E] p-5 shadow-xs hover:shadow-md transition cursor-pointer"
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-[#9A6E24]">
              {t('adminOpsW3.kpiPendingStores')}
            </span>
            <div className="p-2 rounded-xl bg-amber-50 border border-amber-200 text-[#C8963E]">
              <StoreIcon size={18} />
            </div>
          </div>
          <div className="mt-2.5 text-2xl font-black font-mono text-[#14161A]">
            {stats.pendingStores} <span className="text-base font-bold text-slate-400">/ {stats.totalStores}</span>
          </div>
          <p className="text-[11px] text-slate-600 mt-1 flex items-center gap-1 font-medium">
            <span>{t('adminOpsW3.kpiActiveStores', { count: stats.approvedStores })}</span>
            <ArrowRight size={11} className="text-[#C8963E]" />
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigateTab('USERS')}
          className="text-left rounded-2xl bg-white border border-slate-200/90 hover:border-blue-400 p-5 shadow-xs hover:shadow-md transition cursor-pointer"
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
              {t('adminOpsW3.kpiUsers')}
            </span>
            <div className="p-2 rounded-xl bg-blue-50 border border-blue-200/80 text-blue-600">
              <Users size={18} />
            </div>
          </div>
          <div className="mt-2.5 text-2xl font-black font-mono text-[#14161A]">
            {stats.totalUsers}
          </div>
          <p className="text-[11px] text-slate-600 mt-1 flex items-center gap-1 font-medium">
            <span>{t('adminOpsW3.kpiScansCount', { count: stats.totalMeasurements })}</span>
            <ArrowRight size={11} className="text-blue-600" />
          </p>
        </button>

        <div className="text-left rounded-2xl bg-white border border-slate-200/90 hover:border-slate-400 p-5 shadow-xs hover:shadow-md transition">
          <button
            type="button"
            onClick={() => onNavigateTab('CATALOG')}
            className="w-full text-left group cursor-pointer bg-transparent border-0 p-0"
          >
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 group-hover:text-[#14171C] transition">
                {t('adminOpsW3.kpiCatalogPromo')}
              </span>
              <div className="p-2 rounded-xl bg-slate-100 border border-slate-200 text-[#14171C] group-hover:bg-[#14171C] group-hover:text-white transition">
                <Tag size={18} />
              </div>
            </div>
            <div className="mt-2.5 text-2xl font-black font-mono text-[#14161A] flex items-center gap-2 group-hover:text-blue-700 transition">
              <span>{t('adminOpsW3.kpiCatalogRatio', { visible: visibleCatalogCount, total: totalCatalogProducts })}</span>
              <ArrowRight size={15} className="text-slate-400 group-hover:text-blue-600 group-hover:translate-x-0.5 transition" />
            </div>
          </button>
          <button
            type="button"
            onClick={() => onNavigateTab('CMS')}
            className="text-[11px] text-slate-600 hover:text-blue-600 mt-1.5 flex items-center gap-1 font-medium cursor-pointer bg-transparent border-0 p-0 transition"
          >
            <span>{t('adminOpsW3.kpiActiveVouchers', { count: activeVouchersCount })}</span>
            <ArrowRight size={11} />
          </button>
        </div>
      </div>

      {/* Middle Analytics Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Order Status Breakdown */}
        <div className="lg:col-span-6 rounded-2xl bg-white border border-slate-200/90 p-6 shadow-xs space-y-4">
          <div className="flex items-center justify-between border-b border-slate-100 pb-3">
            <h3 className="text-sm font-extrabold text-[#14161A] flex items-center gap-2">
              <ShoppingBag size={16} className="text-blue-600" />
              <span>{t('adminOpsW3.orderBreakdownTitle')}</span>
            </h3>
            <button
              type="button"
              onClick={() => onNavigateTab('ORDERS')}
              className="text-xs font-bold text-blue-600 hover:text-blue-700 cursor-pointer bg-transparent border-0"
            >
              {t('adminOpsW3.manageOrdersLink')}
            </button>
          </div>

          <div className="space-y-3.5">
            {(['pending', 'confirmed', 'shipping', 'completed', 'cancelled'] as OrderStatus[]).map((st) => {
              const count = orders.filter((o) => o.status === st).length;
              const pct = orders.length > 0 ? Math.round((count / orders.length) * 100) : 0;
              const meta = ORDER_STATUS_META[st];
              return (
                <div key={st} className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-slate-700 font-semibold">{t(meta.labelKey)}</span>
                    <span className="font-mono font-bold text-slate-600">
                      {t('adminOpsW3.orderCountPct', { count, pct })}
                    </span>
                  </div>
                  <div className="h-2 rounded-full bg-slate-100 overflow-hidden">
                    <div
                      className={`h-full rounded-full ${meta.barCls} transition-all duration-500`}
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Store Revenue & Action Queue */}
        <div className="lg:col-span-6 rounded-2xl bg-white border border-slate-200/90 p-6 shadow-xs space-y-4">
          <h3 className="text-sm font-extrabold text-[#14161A] flex items-center gap-2 border-b border-slate-100 pb-3">
            <StoreIcon size={16} className="text-[#C8963E]" />
            <span>{t('adminOpsW3.storeRevenueTitle')}</span>
          </h3>

          <div className="space-y-2.5">
            {storeRevenueMap.length === 0 ? (
              <p className="text-xs text-slate-500 py-4 text-center">{t('adminOpsW3.noOrdersYet')}</p>
            ) : (
              storeRevenueMap.map((s) => (
                <div
                  key={s.name}
                  className="flex items-center justify-between px-4 py-3 rounded-xl bg-[#F7F7F5] border border-slate-200/80"
                >
                  <div>
                    <span className="text-xs font-bold text-[#14161A] block">{s.name}</span>
                    <span className="text-[11px] text-slate-500">{t('adminOpsW3.tailorOrdersCount', { count: s.count })}</span>
                  </div>
                  <span className="font-mono text-sm font-black text-emerald-700">
                    {s.revenue.toLocaleString('vi-VN')} ₫
                  </span>
                </div>
              ))
            )}
          </div>

          <div className="pt-3 border-t border-slate-100 space-y-2.5">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 block">
              {t('adminOpsW3.priorityQueueTitle')}
            </span>
            <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => onNavigateTab('STORES')}
                className="p-3.5 rounded-xl bg-amber-50 hover:bg-amber-100/80 border border-amber-200 text-left cursor-pointer transition"
              >
                <span className="text-xl font-black font-mono text-[#9A6E24] block">{pendingStores.length}</span>
                <span className="text-[11px] font-semibold text-slate-700">{t('adminOpsW3.queuePendingStores')}</span>
              </button>
              <button
                type="button"
                onClick={() => onNavigateTab('ORDERS')}
                className="p-3.5 rounded-xl bg-blue-50 hover:bg-blue-100/80 border border-blue-200 text-left cursor-pointer transition"
              >
                <span className="text-xl font-black font-mono text-blue-700 block">{pendingOrders.length}</span>
                <span className="text-[11px] font-semibold text-slate-700">{t('adminOpsW3.queuePendingOrders')}</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

interface OrdersProps {
  orders: Order[];
  onUpdateStatus: (orderId: string, status: OrderStatus) => Promise<{ success: boolean; error?: string }> | void;
  onAdminRefund?: (orderId: string) => Promise<{ success: boolean; error?: string; pending?: boolean }>;
  onAdminRetryAutoRefund?: (orderId: string) => Promise<{ success: boolean; error?: string; pending?: boolean }>;
  onToast: (type: 'success' | 'error', text: string) => void;
}

export const AdminOrdersSection: React.FC<OrdersProps> = ({
  orders,
  onUpdateStatus,
  onAdminRefund,
  onAdminRetryAutoRefund,
  onToast,
}) => {
  const { t } = useI18n();
  const [statusFilter, setStatusFilter] = useState<'all' | OrderStatus>('all');
  const [retryingRefundId, setRetryingRefundId] = useState<string | null>(null);
  const [processingSubRefundId, setProcessingSubRefundId] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [refundBankOrderId, setRefundBankOrderId] = useState<string | null>(null);

  const filtered = useMemo(() => {
    return orders.filter((o) => {
      if (statusFilter !== 'all' && o.status !== statusFilter) return false;
      if (!search.trim()) return true;
      const q = search.toLowerCase();
      return (
        o.id.toLowerCase().includes(q) ||
        (o.customer_name || '').toLowerCase().includes(q) ||
        (o.store_name || '').toLowerCase().includes(q) ||
        (o.recipient?.phone || '').toLowerCase().includes(q)
      );
    });
  }, [orders, statusFilter, search]);

  return (
    <div className="space-y-4">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 p-4 rounded-2xl bg-white border border-slate-200/90 shadow-xs">
        <div className="flex flex-wrap gap-1.5">
          {(
            [
              { id: 'all', label: t('adminOpsW3.filterAll') },
              { id: 'pending', label: t('adminOpsW3.statusPending') },
              { id: 'confirmed', label: t('adminOpsW3.statusConfirmed') },
              { id: 'shipping', label: t('adminOpsW3.statusShipping') },
              { id: 'completed', label: t('adminOpsW3.statusCompleted') },
              { id: 'cancelled', label: t('adminOpsW3.statusCancelled') },
            ] as const
          ).map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setStatusFilter(f.id)}
              className={`px-3.5 py-1.5 rounded-xl text-xs font-bold border transition cursor-pointer ${
                statusFilter === f.id
                  ? 'bg-[#14171C] text-white border-[#14171C] shadow-xs'
                  : 'bg-[#F7F7F5] text-slate-700 border-slate-200 hover:bg-slate-100'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>

        <div className="relative w-full md:w-72">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t('adminOpsW3.searchOrdersPlaceholder')}
            className="w-full h-9 pl-9 pr-3 rounded-xl bg-[#F7F7F5] border border-slate-200 text-xs text-slate-900 placeholder:text-slate-400 focus:bg-white focus:border-blue-500 focus:outline-none"
          />
        </div>
      </div>

      <div className="rounded-2xl bg-white border border-slate-200/90 shadow-xs overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 text-[11px] uppercase tracking-wider text-slate-500 bg-slate-50">
                <th className="py-3.5 px-4 font-bold">{t('adminOpsW3.colOrderIdDate')}</th>
                <th className="py-3.5 px-4 font-bold">{t('adminOpsW3.colCustomerDelivery')}</th>
                <th className="py-3.5 px-4 font-bold">{t('adminOpsW3.colStore')}</th>
                <th className="py-3.5 px-4 font-bold">{t('adminOpsW3.colProducts')}</th>
                <th className="py-3.5 px-4 font-bold">{t('adminOpsW3.colTotal')}</th>
                <th className="py-3.5 px-4 font-bold">{t('adminOpsW3.colStatusControl')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-12 text-center text-slate-500">
                    {t('adminOpsW3.noMatchingOrders')}
                  </td>
                </tr>
              ) : (
                filtered.map((order) => {
                  const meta = ORDER_STATUS_META[order.status];
                  return (
                    <tr key={order.id} className="hover:bg-slate-50/70 transition">
                      <td className="py-3.5 px-4 align-top">
                        <span className="font-mono font-bold text-blue-700 block">{order.id}</span>
                        <span className="text-[11px] text-slate-500">
                          {new Date(order.created_at).toLocaleDateString('vi-VN')}
                        </span>
                      </td>
                      <td className="py-3.5 px-4 align-top">
                        <span className="font-bold text-[#14161A] block">{order.customer_name}</span>
                        <span className="text-[11px] text-slate-600 font-mono block">{order.recipient.phone}</span>
                        <span className="text-[11px] text-slate-500 truncate max-w-[200px] block">
                          {order.recipient.city}
                        </span>
                      </td>
                      <td className="py-3.5 px-4 align-top text-[#9A6E24] font-bold">
                        {order.store_name || 'FitVision Atelier'}
                      </td>
                      <td className="py-3.5 px-4 align-top">
                        <div className="space-y-1.5">
                          {order.items.map((it, idx) => (
                            <div key={it.id || `${order.id}-it-${idx}`} className="flex items-center gap-2 text-slate-800 font-medium">
                              {it.product?.image_url ? (
                                <img
                                  src={it.product.image_url}
                                  alt={it.product.name}
                                  className="w-9 h-9 rounded-lg object-cover border border-slate-200 shrink-0 bg-slate-100"
                                />
                              ) : null}
                              <div className="min-w-0">
                                <p className="text-xs font-semibold text-slate-900 truncate max-w-[220px]">{it.product.name}</p>
                                <p className="text-[11px] text-slate-500 font-normal">
                                  x{it.quantity} · Size {it.variant.size_label}
                                  {it.variant.color_name ? ` · ${it.variant.color_name}` : ''}
                                </p>
                              </div>
                            </div>
                          ))}
                        </div>
                      </td>
                      <td className="py-3.5 px-4 align-top font-mono">
                        <span className="font-black text-emerald-700 block">
                          {order.total_amount.toLocaleString('vi-VN')} ₫
                        </span>
                        <span className={`text-[10px] font-semibold uppercase ${
                          order.payment_status === 'refunded' || order.return_status === 'REFUNDED'
                            ? 'text-teal-700'
                            : 'text-slate-500'
                        }`}>
                          {order.payment_status === 'refunded' || order.return_status === 'REFUNDED'
                            ? t('adminOpsW3.paymentRefunded')
                            : order.payment_status === 'paid'
                              ? t('adminOpsW3.paymentPaid')
                              : t('adminOpsW3.paymentCodUnpaid')}
                        </span>
                      </td>
                      <td className="py-3.5 px-4 align-top">
                        {(() => {
                          const hasTracking = Boolean(String(order.tracking_code || '').trim());
                          const hasBuyerConfirm = Boolean(order.buyer_confirmed_at);
                          const isReturnPending = order.return_status === 'REQUESTED';
                          const isReturnApproved = order.return_status === 'SHOP_APPROVED';
                          const isRefunded = order.payment_status === 'refunded' || order.return_status === 'REFUNDED';
                          const canAdminConfirmCompletion =
                            order.status === 'shipping' &&
                            hasTracking &&
                            hasBuyerConfirm &&
                            !isReturnPending &&
                            !isReturnApproved;
                          const showRefundBank =
                            !isRefunded &&
                            (isReturnApproved ||
                              order.payment_status === 'refund_pending' ||
                              order.payment_status === 'refund_failed' ||
                              (order.status === 'cancelled' && order.payment_status === 'paid'));
                          const isPendingOrFailedSubRefund =
                            order.status !== 'cancelled' &&
                            (order.payment_status === 'refund_pending' || order.payment_status === 'refund_failed');
                          const canAdminMarkRefunded =
                            Boolean(onAdminRefund) &&
                            !isRefunded &&
                            !['PAID_OUT', 'PROCESSING'].includes(String((order as any).payout_status || '')) &&
                            (isReturnApproved ||
                              isPendingOrFailedSubRefund ||
                              (order.status === 'cancelled' && order.payment_status === 'paid'));
                          const canAdminRetryAutoRefund =
                            Boolean(onAdminRetryAutoRefund) &&
                            !isRefunded &&
                            !isReturnApproved &&
                            order.status === 'cancelled' &&
                            Boolean((order as any).paypal_capture_id) &&
                            (order.payment_status === 'refund_failed' || order.payment_status === 'refund_pending');

                          return (
                            <div className="flex flex-col gap-1.5">
                              <span className={`inline-flex w-fit px-2.5 py-0.5 rounded-full border text-[10px] font-bold whitespace-nowrap ${meta.badgeCls}`}>
                                {t(meta.labelKey)}
                              </span>
                              {order.tracking_code && (
                                <span className="text-[10px] font-mono text-indigo-700 font-semibold">
                                  ✓ {order.shipping_carrier ? `${order.shipping_carrier}: ` : ''}
                                  {order.tracking_code}
                                </span>
                              )}

                              {order.status === 'shipping' ? (
                                <div className="flex flex-col gap-1">
                                  <span className={`text-[10px] font-semibold ${hasBuyerConfirm ? 'text-emerald-700' : 'text-amber-700'}`}>
                                    {hasBuyerConfirm ? '✓ Khách đã bấm nhận hàng' : '⏳ Chờ khách bấm nhận hàng'}
                                  </span>

                                  {isReturnPending && (
                                    <span className="text-[10px] font-bold text-amber-800 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded">
                                      ⏳ Khách yêu cầu hoàn hàng (Chờ Shop duyệt)
                                    </span>
                                  )}

                                  {isReturnApproved ? (
                                    <span className="text-[10px] font-bold text-blue-800 bg-blue-50 border border-blue-200 px-2 py-0.5 rounded">
                                      ✓ Shop đã đồng ý hoàn hàng
                                    </span>
                                  ) : (
                                    <button
                                      type="button"
                                      disabled={!canAdminConfirmCompletion}
                                      title={
                                        canAdminConfirmCompletion
                                          ? 'Đủ 2 bằng chứng (Mã vận đơn + Khách đã nhận hàng) — bấm để hoàn tất & mở khóa giải ngân'
                                          : 'Bị khóa: Chỉ bật khi Shop có mã vận đơn VÀ Khách hàng đã bấm "Đã nhận được hàng"'
                                      }
                                      onClick={async () => {
                                        if (!canAdminConfirmCompletion) return;
                                        const res = await onUpdateStatus(order.id, 'completed');
                                        if (!res || res.success) {
                                          onToast('success', t('adminOpsW3.toastOrderUpdated', { id: order.id, status: t(ORDER_STATUS_META.completed.labelKey) }));
                                        }
                                      }}
                                      className="h-7 px-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-200 disabled:text-slate-400 disabled:cursor-not-allowed text-white text-[11px] font-bold transition cursor-pointer whitespace-nowrap"
                                    >
                                      ✓ Xác nhận hoàn thành
                                    </button>
                                  )}
                                </div>
                              ) : order.status === 'pending' || order.status === 'confirmed' ? (
                                <span className="text-[10.5px] text-slate-500 font-medium">
                                  {order.status === 'pending' ? 'Chờ Shop xác nhận đơn' : 'Chờ Shop gửi vận đơn'}
                                </span>
                              ) : isRefunded ? (
                                <span className="inline-flex w-fit items-center gap-1 px-2 py-0.5 rounded bg-teal-50 border border-teal-200 text-[10px] font-bold text-teal-800">
                                  ✓ Đã hoàn tiền cho khách
                                </span>
                              ) : (
                                <span className="text-[10px] text-slate-400 font-medium">
                                  {order.status === 'completed' ? 'Đơn đã hoàn tất' : 'Đơn đã kết thúc'}
                                </span>
                              )}

                              {showRefundBank && (
                                <button
                                  type="button"
                                  onClick={() => setRefundBankOrderId(order.id)}
                                  className="inline-flex items-center justify-center gap-1 h-7 px-2 rounded-lg bg-blue-50 hover:bg-blue-100 border border-blue-200 text-[11px] font-bold text-blue-800 transition cursor-pointer"
                                >
                                  <CreditCard size={12} />
                                  <span>STK hoàn tiền</span>
                                </button>
                              )}

                              {canAdminRetryAutoRefund && (
                                <button
                                  type="button"
                                  disabled={retryingRefundId === order.id}
                                  onClick={async () => {
                                    setRetryingRefundId(order.id);
                                    try {
                                      const res = await onAdminRetryAutoRefund!(order.id);
                                      if (res.success) {
                                        onToast(
                                          'success',
                                          res.pending
                                            ? t('adminOpsW3.toastRetryAutoRefundPending', { id: order.id })
                                            : t('adminOpsW3.toastRetryAutoRefundSuccess', { id: order.id })
                                        );
                                      } else {
                                        onToast(
                                          'error',
                                          res.error || t('adminOpsW3.toastRetryAutoRefundFailed', { id: order.id })
                                        );
                                      }
                                    } finally {
                                      setRetryingRefundId(null);
                                    }
                                  }}
                                  className="h-7 px-2.5 rounded-lg bg-amber-600 hover:bg-amber-700 disabled:opacity-50 text-white text-[10.5px] font-bold transition cursor-pointer whitespace-nowrap"
                                >
                                  {retryingRefundId === order.id
                                    ? t('adminOpsW3.retryingAutoRefundBtn')
                                    : t('adminOpsW3.retryAutoRefundBtn')}
                                </button>
                              )}

                              {canAdminMarkRefunded && (
                                <button
                                  type="button"
                                  disabled={processingSubRefundId === order.id}
                                  onClick={async () => {
                                    setProcessingSubRefundId(order.id);
                                    try {
                                      const res = await onAdminRefund!(order.id);
                                      if (res.success) {
                                        onToast(
                                          'success',
                                          res.pending
                                            ? t('adminOpsW3.toastRetryAutoRefundPending', { id: order.id })
                                            : t('adminOpsW3.toastAdminRefundSuccess', { id: order.id })
                                        );
                                      } else if (res.error) {
                                        onToast('error', res.error);
                                      }
                                    } finally {
                                      setProcessingSubRefundId(null);
                                    }
                                  }}
                                  className="h-7 px-2.5 rounded-lg bg-rose-600 hover:bg-rose-700 disabled:opacity-60 text-white text-[10.5px] font-bold transition cursor-pointer whitespace-nowrap"
                                >
                                  {(isReturnApproved || isPendingOrFailedSubRefund) && (order as any).paypal_refund_id
                                    ? t('adminOpsW3.checkSubRefundBtn')
                                    : (isReturnApproved || isPendingOrFailedSubRefund) &&
                                        (order.payment_status === 'refund_failed' || order.payment_status === 'refund_pending')
                                      ? t('adminOpsW3.retrySubRefundBtn')
                                      : t('adminOpsW3.confirmSubRefundBtn')}
                                </button>
                              )}
                            </div>
                          );
                        })()}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
      <OrderRefundBankModal
        orderId={refundBankOrderId}
        onClose={() => setRefundBankOrderId(null)}
      />
    </div>
  );
};

interface CatalogProps {
  config: PlatformConfig;
  onSaveConfig: (next: PlatformConfig) => void;
  onToast: (type: 'success' | 'error', text: string) => void;
}

export const AdminCatalogSection: React.FC<CatalogProps> = ({
  config,
  onSaveConfig,
  onToast,
}) => {
  const { t } = useI18n();
  const [search, setSearch] = useState('');
  const [catFilter, setCatFilter] = useState<string>('all');
  const [catalogProducts, setCatalogProducts] = useState<typeof MOCK_PRODUCTS>([]);

  useEffect(() => {
    let active = true;
    commerceApi.getBootstrap(true).then((res) => {
      if (active && res.success && Array.isArray(res.data?.products)) {
        const normalized = res.data.products.map((p) => ({
          ...p,
          variants: Array.isArray(p.variants) ? p.variants : [],
        })) as typeof MOCK_PRODUCTS;
        setCatalogProducts(normalized);
      }
    });
    return () => {
      active = false;
    };
  }, []);

  const filteredProducts = useMemo(() => {
    return catalogProducts.filter((p) => {
      if (catFilter !== 'all' && p.category !== catFilter) return false;
      if (!search.trim()) return true;
      const q = search.toLowerCase();
      return p.name.toLowerCase().includes(q) || p.brand_name.toLowerCase().includes(q);
    });
  }, [catalogProducts, search, catFilter]);

  const toggleProductVisibility = async (prodId: string, prodName: string) => {
    const isHidden = config.hiddenProductIds.includes(prodId);
    const nextIsHidden = !isHidden;
    const nextHidden = isHidden
      ? config.hiddenProductIds.filter((id) => id !== prodId)
      : [...config.hiddenProductIds, prodId];

    onSaveConfig({ ...config, hiddenProductIds: nextHidden });
    await commerceApi.moderateProduct(prodId, { isHidden: nextIsHidden });
    onToast(
      'success',
      isHidden
        ? t('adminOpsW3.toastProductShown', { name: prodName })
        : t('adminOpsW3.toastProductHidden', { name: prodName })
    );
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 rounded-2xl bg-white border border-slate-200/90 shadow-xs">
        <div className="flex flex-wrap gap-1.5">
          {[
            { id: 'all', label: t('adminOpsW3.filterAll') },
            { id: 'shirt', label: t('adminOpsW3.catShirt') },
            { id: 'polo', label: t('adminOpsW3.catPolo') },
            { id: 'pants', label: t('adminOpsW3.catPants') },
            { id: 'chinos', label: t('adminOpsW3.catChinos') },
            { id: 'dress', label: t('adminOpsW3.catDress') },
            { id: 'blazer', label: t('adminOpsW3.catBlazer') },
          ].map((c) => (
            <button
              key={c.id}
              type="button"
              onClick={() => setCatFilter(c.id)}
              className={`px-3.5 py-1.5 rounded-xl text-xs font-bold border cursor-pointer transition ${
                catFilter === c.id
                  ? 'bg-[#14171C] text-white border-[#14171C] shadow-xs'
                  : 'bg-[#F7F7F5] text-slate-700 border-slate-200 hover:bg-slate-100'
              }`}
            >
              {c.label}
            </button>
          ))}
        </div>

        <div className="relative w-full sm:w-64">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t('adminOpsW3.searchProductsPlaceholder')}
            className="w-full h-9 pl-9 pr-3 rounded-xl bg-[#F7F7F5] border border-slate-200 text-xs text-slate-900 placeholder:text-slate-400 focus:bg-white focus:border-blue-500 focus:outline-none"
          />
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {filteredProducts.map((prod) => {
          const isHidden = config.hiddenProductIds.includes(prod.id);
          const currentPrice = prod.sale_price ?? prod.price;
          const totalStock = prod.variants.reduce((sum, v) => sum + v.stock, 0);

          return (
            <div
              key={prod.id}
              className={`rounded-2xl p-4 border shadow-xs transition flex gap-4 bg-white ${
                isHidden ? 'border-rose-200 bg-rose-50/30 opacity-85' : 'border-slate-200/90 hover:border-slate-300'
              }`}
            >
              <img
                src={prod.image_url}
                alt={prod.name}
                className="w-20 h-24 rounded-xl object-cover border border-slate-200 shrink-0"
              />
              <div className="flex-1 min-w-0 flex flex-col justify-between gap-2">
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[10px] font-mono uppercase tracking-wider text-[#9A6E24] font-bold">
                      {prod.brand_name}
                    </span>
                    <span
                      className={`text-[10px] px-2 py-0.5 rounded-full font-bold border whitespace-nowrap ${
                        isHidden
                          ? 'bg-rose-50 text-rose-700 border-rose-200'
                          : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                      }`}
                    >
                      {isHidden ? t('adminOpsW3.statusHidden') : t('adminOpsW3.statusSelling')}
                    </span>
                  </div>
                  <h4 className="text-sm font-bold text-[#14161A] truncate mt-0.5">{prod.name}</h4>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    {t('adminOpsW3.variantsStock', { variants: prod.variants.length })} <strong className="text-slate-800">{totalStock}</strong>
                  </p>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100">
                  <span className="font-mono text-sm font-black text-[#14161A]">
                    {currentPrice.toLocaleString('vi-VN')} ₫
                  </span>

                  <button
                    type="button"
                    onClick={() => toggleProductVisibility(prod.id, prod.name)}
                    className={`px-3 py-1.5 rounded-lg text-[11px] font-bold flex items-center gap-1.5 border cursor-pointer transition whitespace-nowrap ${
                      isHidden
                        ? 'bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border-emerald-200'
                        : 'bg-rose-50 hover:bg-rose-100 text-rose-700 border-rose-200'
                    }`}
                  >
                    {isHidden ? <Eye size={13} /> : <EyeOff size={13} />}
                    <span>{isHidden ? t('adminOpsW3.showAgainBtn') : t('adminOpsW3.hideProductBtn')}</span>
                  </button>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};

interface CmsProps {
  config: PlatformConfig;
  onSaveConfig: (next: PlatformConfig) => void;
  onToast: (type: 'success' | 'error', text: string) => void;
}

export const AdminCmsSection: React.FC<CmsProps> = ({
  config,
  onSaveConfig,
  onToast,
}) => {
  const { t, locale } = useI18n();
  const [heroBadge, setHeroBadge] = useState(config.heroBadgeVi);
  const [heroTitle, setHeroTitle] = useState(config.heroTitleVi);
  const [heroHighlight, setHeroHighlight] = useState(config.heroHighlightVi);
  const [marqueeText, setMarqueeText] = useState(config.marqueeItemsVi.join('\n'));
  const [marqueeOn, setMarqueeOn] = useState(config.marqueeEnabled);

  useEffect(() => {
    setHeroBadge(config.heroBadgeVi);
    setHeroTitle(config.heroTitleVi);
    setHeroHighlight(config.heroHighlightVi);
    setMarqueeText(config.marqueeItemsVi.join('\n'));
    setMarqueeOn(config.marqueeEnabled);
  }, [config.heroBadgeVi, config.heroTitleVi, config.heroHighlightVi, config.marqueeItemsVi, config.marqueeEnabled]);

  // Add Voucher state
  const [newCode, setNewCode] = useState('');
  const [newType, setNewType] = useState<'fixed' | 'percent'>('fixed');
  const [newValue, setNewValue] = useState('50000');
  const [newTitle, setNewTitle] = useState('');
  const [newMinOrder, setNewMinOrder] = useState('');
  const [newMaxDiscount, setNewMaxDiscount] = useState('');
  const [newUsageLimit, setNewUsageLimit] = useState('');
  const [newExpiresAt, setNewExpiresAt] = useState('');

  const handleSaveBanner = async (e: React.FormEvent) => {
    e.preventDefault();
    const lines = marqueeText
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean);
    const nextConfig: PlatformConfig = {
      ...config,
      marqueeEnabled: marqueeOn,
      marqueeItemsVi: lines.length > 0 ? lines : config.marqueeItemsVi,
      heroBadgeVi: heroBadge.trim() || config.heroBadgeVi,
      heroTitleVi: heroTitle.trim() || config.heroTitleVi,
      heroHighlightVi: heroHighlight.trim() || config.heroHighlightVi,
    };
    onSaveConfig(nextConfig);
    await commerceApi.saveSettings({
      marqueeEnabled: nextConfig.marqueeEnabled,
      marqueeItemsVi: nextConfig.marqueeItemsVi,
      marqueeItemsEn: nextConfig.marqueeItemsEn,
      heroBadgeVi: nextConfig.heroBadgeVi,
      heroTitleVi: nextConfig.heroTitleVi,
      heroHighlightVi: nextConfig.heroHighlightVi,
    });
    onToast('success', t('adminOpsW3.toastBannerSaved'));
  };

  const handleAddVoucher = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanCode = newCode.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
    const val = Number(newValue);
    if (cleanCode.length < 3 || !Number.isFinite(val) || val <= 0) {
      onToast('error', t('adminOpsW3.voucherInvalidError'));
      return;
    }
    if (newType === 'percent' && val > 100) {
      onToast('error', t('adminOpsW3.voucherPercentMaxError'));
      return;
    }
    if (config.vouchers.some((v) => v.code === cleanCode)) {
      onToast('error', t('adminOpsW3.voucherDuplicateError', { code: cleanCode }));
      return;
    }
    const minOrderAmount = newMinOrder.trim() ? Math.max(0, Math.round(Number(newMinOrder))) : 0;
    const maxDiscountAmount =
      newType === 'percent' && newMaxDiscount.trim() && Number(newMaxDiscount) > 0
        ? Math.round(Number(newMaxDiscount))
        : null;
    const usageLimit =
      newUsageLimit.trim() && Number(newUsageLimit) > 0 ? Math.round(Number(newUsageLimit)) : null;
    const expiresAtIso = newExpiresAt.trim() ? new Date(newExpiresAt).toISOString() : null;

    if (expiresAtIso && new Date(expiresAtIso).getTime() <= Date.now()) {
      onToast('error', t('adminOpsW3.voucherExpiryPastError'));
      return;
    }

    const created: PlatformVoucher = {
      code: cleanCode,
      discountType: newType,
      discountValue: val,
      titleVi:
        newTitle.trim() ||
        (newType === 'percent'
          ? `Giảm ${val}% đơn hàng FitVision`
          : `Giảm ${val.toLocaleString('vi-VN')}₫ đơn hàng`),
      titleEn:
        newType === 'percent'
          ? `${val}% Off FitVision Orders`
          : `${val.toLocaleString('vi-VN')}₫ Off Orders`,
      subVi: 'Mã chiến dịch quản trị viên phát hành toàn sàn',
      subEn: 'Platform-wide Admin campaign voucher',
      active: true,
      showOnStorefront: true,
      expiresAt: expiresAtIso,
      minOrderAmount,
      maxDiscountAmount,
      usageLimit,
      usedCount: 0,
    };
    const res = await commerceApi.createVoucher(created);
    if (!res.success) {
      onToast('error', res.error?.message || t('adminOpsW3.voucherInvalidError'));
      return;
    }
    onSaveConfig({ ...config, vouchers: [created, ...config.vouchers] });
    setNewCode('');
    setNewTitle('');
    setNewMinOrder('');
    setNewMaxDiscount('');
    setNewUsageLimit('');
    setNewExpiresAt('');
    onToast('success', t('adminOpsW3.toastVoucherCreated', { code: cleanCode }));
  };

  const toggleVoucherField = async (code: string, field: 'active' | 'showOnStorefront') => {
    const target = config.vouchers.find((v) => v.code === code);
    if (!target) return;
    const nextVal = !target[field];
    const next = config.vouchers.map((v) =>
      v.code === code ? { ...v, [field]: nextVal } : v
    );
    onSaveConfig({ ...config, vouchers: next });
    await commerceApi.updateVoucher(code, { [field]: nextVal });
  };

  const deleteVoucher = async (code: string) => {
    onSaveConfig({ ...config, vouchers: config.vouchers.filter((v) => v.code !== code) });
    await commerceApi.deleteVoucher(code);
    onToast('success', t('adminOpsW3.toastVoucherDeleted', { code }));
  };

  const handleApproveVoucher = async (code: string) => {
    const res = await commerceApi.approveVoucher(code);
    if (!res.success || !res.data) {
      onToast('error', res.error?.message || (locale === 'en' ? 'Failed to approve voucher.' : 'Không thể duyệt voucher.'));
      return;
    }
    const next = config.vouchers.map((v) =>
      v.code === code
        ? { ...v, approvalStatus: 'APPROVED' as const, active: true, showOnStorefront: true, rejectionReason: null }
        : v
    );
    onSaveConfig({ ...config, vouchers: next });
    onToast('success', locale === 'en' ? `Approved shop voucher ${code}.` : `Đã duyệt & kích hoạt mã ${code} của gian hàng.`);
  };

  const handleRejectVoucher = async (code: string) => {
    const reason = window.prompt(
      locale === 'en'
        ? `Enter rejection reason for shop voucher "${code}":`
        : `Nhập lý do từ chối mã giảm giá "${code}" của gian hàng:`
    );
    if (!reason || !reason.trim()) return;
    const res = await commerceApi.rejectVoucher(code, reason.trim());
    if (!res.success || !res.data) {
      onToast('error', res.error?.message || (locale === 'en' ? 'Failed to reject voucher.' : 'Không thể từ chối voucher.'));
      return;
    }
    const next = config.vouchers.map((v) =>
      v.code === code
        ? { ...v, approvalStatus: 'REJECTED' as const, active: false, showOnStorefront: false, rejectionReason: reason.trim() }
        : v
    );
    onSaveConfig({ ...config, vouchers: next });
    onToast('success', locale === 'en' ? `Rejected voucher ${code}.` : `Đã từ chối mã ${code}.`);
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
      {/* Left: Hero & Marquee Editor */}
      <form
        onSubmit={handleSaveBanner}
        className="lg:col-span-5 rounded-2xl bg-white border border-slate-200/90 p-5 shadow-xs space-y-4 h-fit"
      >
        <div className="flex items-center justify-between border-b border-slate-100 pb-3">
          <h3 className="text-sm font-extrabold text-[#14161A] flex items-center gap-2">
            <Megaphone size={16} className="text-[#C8963E]" />
            <span>{t('adminOpsW3.bannerEditorTitle')}</span>
          </h3>
          <button
            type="button"
            onClick={() => {
              const reset = resetPlatformConfig();
              setHeroBadge(reset.heroBadgeVi);
              setHeroTitle(reset.heroTitleVi);
              setHeroHighlight(reset.heroHighlightVi);
              setMarqueeText(reset.marqueeItemsVi.join('\n'));
              setMarqueeOn(reset.marqueeEnabled);
              onSaveConfig(reset);
              onToast('success', t('adminOpsW3.toastConfigReset'));
            }}
            className="text-[11px] font-semibold text-slate-500 hover:text-slate-900 flex items-center gap-1 cursor-pointer bg-transparent border-0"
          >
            <RotateCcw size={12} />
            <span>{t('adminOpsW3.resetDefaultBtn')}</span>
          </button>
        </div>

        <label className="flex items-center justify-between p-3 rounded-xl bg-[#F7F7F5] border border-slate-200 cursor-pointer">
          <span className="text-xs font-bold text-slate-800">{t('adminOpsW3.enableMarqueeLabel')}</span>
          <input
            type="checkbox"
            checked={marqueeOn}
            onChange={(e) => setMarqueeOn(e.target.checked)}
            className="w-4 h-4 accent-blue-600 cursor-pointer"
          />
        </label>

        <div>
          <label className="text-[11px] font-bold uppercase tracking-wider text-slate-500 block mb-1.5">
            {t('adminOpsW3.marqueeContentLabel')}
          </label>
          <textarea
            rows={4}
            value={marqueeText}
            onChange={(e) => setMarqueeText(e.target.value)}
            className="w-full p-3 rounded-xl bg-[#F7F7F5] border border-slate-200 text-xs text-slate-900 focus:bg-white focus:border-blue-500 focus:outline-none"
          />
        </div>

        <div>
          <label className="text-[11px] font-bold uppercase tracking-wider text-slate-500 block mb-1.5">
            {t('adminOpsW3.heroBadgeLabel')}
          </label>
          <input
            type="text"
            value={heroBadge}
            onChange={(e) => setHeroBadge(e.target.value)}
            className="w-full h-9 px-3 rounded-xl bg-[#F7F7F5] border border-slate-200 text-xs text-slate-900 focus:bg-white focus:border-blue-500 focus:outline-none"
          />
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          <div>
            <label className="text-[11px] font-bold uppercase tracking-wider text-slate-500 block mb-1.5">
              {t('adminOpsW3.heroTitleLabel')}
            </label>
            <input
              type="text"
              value={heroTitle}
              onChange={(e) => setHeroTitle(e.target.value)}
              className="w-full h-9 px-3 rounded-xl bg-[#F7F7F5] border border-slate-200 text-xs text-slate-900 focus:bg-white focus:border-blue-500 focus:outline-none"
            />
          </div>
          <div>
            <label className="text-[11px] font-bold uppercase tracking-wider text-slate-500 block mb-1.5">
              {t('adminOpsW3.heroHighlightLabel')}
            </label>
            <input
              type="text"
              value={heroHighlight}
              onChange={(e) => setHeroHighlight(e.target.value)}
              className="w-full h-9 px-3 rounded-xl bg-[#F7F7F5] border border-slate-200 text-xs font-bold text-[#9A6E24] focus:bg-white focus:border-blue-500 focus:outline-none"
            />
          </div>
        </div>

        <button
          type="submit"
          className="w-full h-10 rounded-xl bg-[#14171C] hover:bg-blue-600 text-white font-bold text-xs flex items-center justify-center gap-2 cursor-pointer border-0 transition"
        >
          <Save size={14} />
          <span>{t('adminOpsW3.saveApplyBannerBtn')}</span>
        </button>
      </form>

      {/* Right: Voucher Campaign Manager */}
      <div className="lg:col-span-7 rounded-2xl bg-white border border-slate-200/90 p-5 shadow-xs space-y-4">
        <div className="flex items-center justify-between border-b border-slate-100 pb-3">
          <h3 className="text-sm font-extrabold text-[#14161A] flex items-center gap-2">
            <Tag size={16} className="text-emerald-600" />
            <span>{t('adminOpsW3.voucherManagerTitle', { count: config.vouchers.length })}</span>
          </h3>
        </div>

        <form onSubmit={handleAddVoucher} className="p-4 rounded-xl bg-[#F7F7F5] border border-slate-200 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-700">
              {t('adminOpsW3.issueNewVoucherLabel')}
            </span>
            <span className="text-[10.5px] text-slate-500">
              {t('adminOpsW3.voucherOptionalHint')}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <div>
              <label className="block text-[10.5px] font-bold text-slate-600 mb-1">
                {t('adminOpsW3.voucherCodeFieldLabel')} <span className="text-rose-500">*</span>
              </label>
              <input
                type="text"
                value={newCode}
                onChange={(e) => setNewCode(e.target.value)}
                placeholder={t('adminOpsW3.voucherCodePlaceholder')}
                className="w-full h-9 px-3 rounded-lg bg-white border border-slate-200 text-xs font-mono uppercase text-slate-900 focus:border-blue-500 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-[10.5px] font-bold text-slate-600 mb-1">
                {t('adminOpsW3.voucherTypeFieldLabel')}
              </label>
              <select
                value={newType}
                onChange={(e) => {
                  const nextType = e.target.value as 'fixed' | 'percent';
                  setNewType(nextType);
                  if (nextType === 'percent' && Number(newValue) > 100) {
                    setNewValue('10');
                  } else if (nextType === 'fixed' && Number(newValue) <= 100) {
                    setNewValue('50000');
                  }
                }}
                className="w-full h-9 px-2 rounded-lg bg-white border border-slate-200 text-xs text-slate-900 focus:border-blue-500 focus:outline-none"
              >
                <option value="fixed">{t('adminOpsW3.discountFixedOpt')}</option>
                <option value="percent">{t('adminOpsW3.discountPercentOpt')}</option>
              </select>
            </div>

            <div>
              <label className="block text-[10.5px] font-bold text-slate-600 mb-1">
                {newType === 'percent'
                  ? t('adminOpsW3.voucherPercentValueLabel')
                  : t('adminOpsW3.voucherFixedValueLabel')}{' '}
                <span className="text-rose-500">*</span>
              </label>
              <div className="relative">
                <input
                  type="number"
                  min={1}
                  max={newType === 'percent' ? 100 : undefined}
                  value={newValue}
                  onChange={(e) => setNewValue(e.target.value)}
                  placeholder={newType === 'percent' ? '10' : '50000'}
                  className="w-full h-9 pl-3 pr-8 rounded-lg bg-white border border-slate-200 text-xs font-mono text-slate-900 focus:border-blue-500 focus:outline-none"
                />
                <span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[11px] font-bold text-slate-400 pointer-events-none">
                  {newType === 'percent' ? '%' : '₫'}
                </span>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div>
              <label className="block text-[10.5px] font-bold text-slate-600 mb-1">
                {t('adminOpsW3.voucherMinOrderFieldLabel')}
              </label>
              <div className="relative">
                <input
                  type="number"
                  min={0}
                  value={newMinOrder}
                  onChange={(e) => setNewMinOrder(e.target.value)}
                  placeholder={t('adminOpsW3.voucherMinOrderPlaceholder')}
                  className="w-full h-9 pl-3 pr-7 rounded-lg bg-white border border-slate-200 text-xs font-mono text-slate-900 focus:border-blue-500 focus:outline-none"
                />
                <span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[11px] font-bold text-slate-400 pointer-events-none">
                  ₫
                </span>
              </div>
            </div>

            {newType === 'percent' && (
              <div>
                <label className="block text-[10.5px] font-bold text-slate-600 mb-1">
                  {t('adminOpsW3.voucherMaxDiscountFieldLabel')}
                </label>
                <div className="relative">
                  <input
                    type="number"
                    min={0}
                    value={newMaxDiscount}
                    onChange={(e) => setNewMaxDiscount(e.target.value)}
                    placeholder={t('adminOpsW3.voucherMaxDiscountPlaceholder')}
                    className="w-full h-9 pl-3 pr-7 rounded-lg bg-white border border-slate-200 text-xs font-mono text-slate-900 focus:border-blue-500 focus:outline-none"
                  />
                  <span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[11px] font-bold text-slate-400 pointer-events-none">
                    ₫
                  </span>
                </div>
              </div>
            )}

            <div>
              <label className="block text-[10.5px] font-bold text-slate-600 mb-1">
                {t('adminOpsW3.voucherUsageLimitFieldLabel')}
              </label>
              <input
                type="number"
                min={1}
                value={newUsageLimit}
                onChange={(e) => setNewUsageLimit(e.target.value)}
                placeholder={t('adminOpsW3.voucherUsageLimitPlaceholder')}
                className="w-full h-9 px-3 rounded-lg bg-white border border-slate-200 text-xs font-mono text-slate-900 focus:border-blue-500 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-[10.5px] font-bold text-slate-600 mb-1">
                {t('adminOpsW3.voucherExpiresAtLabel')}
              </label>
              <input
                type="datetime-local"
                value={newExpiresAt}
                onChange={(e) => setNewExpiresAt(e.target.value)}
                className="w-full h-9 px-2.5 rounded-lg bg-white border border-slate-200 text-xs text-slate-900 focus:border-blue-500 focus:outline-none"
              />
            </div>
          </div>

          <div className="rounded-lg bg-blue-50/70 border border-blue-200/80 px-3 py-2 text-[11px] text-blue-900 leading-relaxed">
            <strong className="font-bold">{t('adminOpsW3.voucherPreviewPrefix')} </strong>
            <span className="font-mono font-bold">{newCode.trim().toUpperCase() || 'SALE20'}</span>
            {' — '}
            {newType === 'percent'
              ? t('adminOpsW3.voucherPreviewPercent', {
                  val: Number(newValue) > 0 ? Number(newValue) : 0,
                })
              : t('adminOpsW3.voucherPreviewFixed', {
                  val: (Number(newValue) > 0 ? Number(newValue) : 0).toLocaleString('vi-VN'),
                })}
            {newType === 'percent' && Number(newMaxDiscount) > 0
              ? ` (${t('adminOpsW3.voucherMaxDiscountTag', { amount: Number(newMaxDiscount).toLocaleString('vi-VN') })})`
              : ''}
            {Number(newMinOrder) > 0
              ? ` · ${t('adminOpsW3.voucherMinOrderTag', { amount: Number(newMinOrder).toLocaleString('vi-VN') })}`
              : ''}
            {Number(newUsageLimit) > 0
              ? ` · ${t('adminOpsW3.voucherPreviewLimit', { limit: Number(newUsageLimit) })}`
              : ''}
            {newExpiresAt
              ? ` · ${t('adminOpsW3.voucherExpiresTag', { date: new Date(newExpiresAt).toLocaleString(locale === 'en' ? 'en-US' : 'vi-VN') })}`
              : ''}
          </div>

          <div className="flex gap-2">
            <input
              type="text"
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
              placeholder={t('adminOpsW3.voucherDescPlaceholder')}
              className="flex-1 h-9 px-3 rounded-lg bg-white border border-slate-200 text-xs text-slate-900 focus:border-blue-500 focus:outline-none"
            />
            <button
              type="submit"
              className="px-4 h-9 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs flex items-center gap-1.5 cursor-pointer border-0 shrink-0 transition"
            >
              <Plus size={14} />
              <span>{t('adminOpsW3.createVoucherBtn')}</span>
            </button>
          </div>
        </form>

        <div className="space-y-2 max-h-[380px] overflow-y-auto pr-1">
          {config.vouchers.map((v) => {
            const meta = getVoucherRuntimeMeta(v, locale);
            return (
              <div
                key={v.code}
                className={`p-3 rounded-xl border flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 ${
                  meta.isUsableNow
                    ? 'bg-[#F7F7F5] border-slate-200'
                    : meta.approvalStatus === 'PENDING'
                      ? 'bg-amber-50/40 border-amber-200'
                      : 'bg-rose-50/40 border-rose-200 opacity-75'
                }`}
              >
                <VoucherMetaSummary
                  voucher={v}
                  title={locale === 'en' ? v.titleEn : v.titleVi}
                  locale={locale}
                  showScopeBadge
                />

              <div className="flex items-center gap-2 shrink-0 flex-wrap">
                {v.approvalStatus === 'PENDING' ? (
                  <>
                    <button
                      type="button"
                      onClick={() => handleApproveVoucher(v.code)}
                      className="px-2.5 py-1 rounded-lg text-[10.5px] font-bold bg-emerald-600 hover:bg-emerald-700 text-white border-0 cursor-pointer whitespace-nowrap"
                    >
                      {locale === 'en' ? 'Approve' : 'Duyệt mã'}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleRejectVoucher(v.code)}
                      className="px-2.5 py-1 rounded-lg text-[10.5px] font-bold bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 cursor-pointer whitespace-nowrap"
                    >
                      {locale === 'en' ? 'Reject' : 'Từ chối'}
                    </button>
                  </>
                ) : v.approvalStatus === 'REJECTED' ? (
                  <button
                    type="button"
                    onClick={() => handleApproveVoucher(v.code)}
                    className="px-2.5 py-1 rounded-lg text-[10.5px] font-bold bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 cursor-pointer whitespace-nowrap"
                  >
                    {locale === 'en' ? 'Re-approve' : 'Duyệt lại'}
                  </button>
                ) : meta.isExpired || meta.isDepleted ? (
                  <span className="px-2.5 py-1 rounded-lg text-[10.5px] font-bold bg-slate-100 text-slate-500 border border-slate-200 whitespace-nowrap">
                    {locale === 'en' ? 'Ended' : 'Đã kết thúc'}
                  </span>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={() => toggleVoucherField(v.code, 'showOnStorefront')}
                      className={`px-2.5 py-1 rounded-lg text-[10.5px] font-bold border cursor-pointer whitespace-nowrap ${
                        v.showOnStorefront
                          ? 'bg-blue-50 text-blue-700 border-blue-200'
                          : 'bg-white text-slate-600 border-slate-200'
                      }`}
                    >
                      {v.showOnStorefront ? t('adminOpsW3.showOnStorefront') : t('adminOpsW3.codeOnly')}
                    </button>
                    <button
                      type="button"
                      onClick={() => toggleVoucherField(v.code, 'active')}
                      className={`px-2.5 py-1 rounded-lg text-[10.5px] font-bold border cursor-pointer whitespace-nowrap ${
                        v.active
                          ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                          : 'bg-rose-50 text-rose-700 border-rose-200'
                      }`}
                    >
                      {v.active ? t('adminOpsW3.voucherActive') : t('adminOpsW3.voucherPaused')}
                    </button>
                  </>
                )}
                <button
                  type="button"
                  onClick={() => deleteVoucher(v.code)}
                  className="p-1.5 rounded-lg bg-white hover:bg-rose-50 text-slate-500 hover:text-rose-600 border border-slate-200 cursor-pointer"
                  title={t('adminOpsW3.deleteVoucherTooltip')}
                >
                  <Trash2 size={13} />
                </button>
              </div>
            </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};
