import React, { useState } from 'react';
import {
  X,
  Shield,
  Users,
  Store,
  CheckCircle2,
  XCircle,
  ExternalLink,
  Lock,
  Unlock,
  AlertCircle,
  Activity,
  Check,
  Search,
  UserCheck,
  ShoppingBag,
  Truck,
  RotateCcw,
} from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { useOrders } from '@/context/OrderContext';
import { useI18n } from '@/i18n';
import type { OrderStatus } from './types';

interface QuickAdminModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const QuickAdminModal: React.FC<QuickAdminModalProps> = ({ isOpen, onClose }) => {
  const { t } = useI18n();
  const { profiles, stores, approveStore, rejectStore, switchDemoRole } = useAuth();
  const { orders, updateOrderStatus, cancelOrder } = useOrders();
  const [activeTab, setActiveTab] = useState<'users' | 'stores' | 'orders' | 'system'>('users');
  const [searchTerm, setSearchTerm] = useState('');
  const [orderStatusFilter, setOrderStatusFilter] = useState<string>('all');
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);

  if (!isOpen) return null;

  const showNotification = (msg: string) => {
    setActionSuccess(msg);
    setTimeout(() => setActionSuccess(null), 3000);
  };

  const mockUsersList = [
    { id: 'u-1', name: 'Lê Văn Thắng', email: 'thang.le@fitvision3d.com', roleType: 'customer' as const, role: t('quickAdminW3.roleCustomer'), status: t('quickAdminW3.statusActive'), joinDate: '10/11/2026' },
    { id: 'u-2', name: 'Nguyễn Văn Long (Sartoria Shop)', email: 'long.owner@sartoria.vn', roleType: 'shop' as const, role: t('quickAdminW3.roleShopOwner'), status: t('quickAdminW3.statusActive'), joinDate: '08/11/2026' },
    { id: 'u-3', name: 'TS. Lê Minh Thái', email: 'admin@fitvision3d.com', roleType: 'admin' as const, role: t('quickAdminW3.roleAdmin'), status: t('quickAdminW3.statusActive'), joinDate: '01/10/2026' },
    { id: 'u-4', name: 'Trần Thị Mai', email: 'mai.tran@gmail.com', roleType: 'customer' as const, role: t('quickAdminW3.roleCustomer'), status: t('quickAdminW3.statusActive'), joinDate: '11/11/2026' },
    { id: 'u-5', name: 'Hoàng Minh Quân (Sartoria Hà Nội)', email: 'quan.hm@sartoriahanoi.vn', roleType: 'shop' as const, role: t('quickAdminW3.roleShopOwner'), status: t('quickAdminW3.statusPending'), joinDate: '12/11/2026' },
  ];

  const pendingStoresList = [
    {
      id: 'store-101',
      brandName: 'Sartoria Hà Nội',
      owner: 'Hoàng Minh Quân',
      phone: '0988 123 456',
      specialty: t('quickAdminW3.specialty1'),
      status: 'PENDING',
      date: t('quickAdminW3.dateToday'),
    },
    {
      id: 'store-102',
      brandName: 'Atelier Lụa Tự Nhiên Sài Gòn',
      owner: 'Nguyễn Bích Ngọc',
      phone: '0912 345 678',
      specialty: t('quickAdminW3.specialty2'),
      status: 'PENDING',
      date: t('quickAdminW3.dateYesterday'),
    },
  ];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      {/* Backdrop */}
      <div
        className="fixed inset-0 bg-stone-950/70 backdrop-blur-xs transition-opacity animate-in fade-in"
        onClick={onClose}
      />

      {/* Modal Dialog */}
      <div className="relative w-full max-w-3xl bg-white rounded-2xl shadow-2xl border-2 border-indigo-200 overflow-hidden z-10 animate-in zoom-in-95 duration-200 flex flex-col max-h-[90vh]">
        
        {/* Header */}
        <div className="p-5 bg-gradient-to-r from-indigo-900 via-indigo-800 to-slate-900 text-white flex items-center justify-between flex-shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-indigo-600/80 border border-indigo-400 flex items-center justify-center shadow-md">
              <Shield size={22} className="text-white" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-base font-extrabold tracking-tight">
                  {t('quickAdminW3.title')}
                </h2>
                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-400/40">
                  {t('quickAdminW3.adminBadge')}
                </span>
              </div>
              <p className="text-xs text-indigo-200">
                {t('quickAdminW3.subtitle')}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <a
              href="/admin"
              className="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-white text-xs font-bold flex items-center gap-1.5 border border-white/20 transition-colors"
              title={t('quickAdminW3.openFullPortalTitle')}
            >
              <span>{t('quickAdminW3.openFullPortal')}</span>
              <ExternalLink size={13} />
            </a>
            <button
              type="button"
              onClick={onClose}
              className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center cursor-pointer transition-colors"
            >
              <X size={18} />
            </button>
          </div>
        </div>

        {/* Action notification toast */}
        {actionSuccess && (
          <div className="bg-emerald-600 text-white px-4 py-2 text-xs font-bold flex items-center gap-2 animate-in slide-in-from-top">
            <CheckCircle2 size={16} />
            <span>{actionSuccess}</span>
          </div>
        )}

        {/* Tab switcher */}
        <div className="flex items-center gap-1 px-5 pt-3 border-b border-stone-200 bg-stone-50 flex-shrink-0">
          <button
            type="button"
            onClick={() => setActiveTab('users')}
            className={`px-4 py-2.5 text-xs font-extrabold flex items-center gap-2 border-b-2 transition-all cursor-pointer ${
              activeTab === 'users'
                ? 'border-indigo-600 text-indigo-700 bg-white rounded-t-lg'
                : 'border-transparent text-stone-600 hover:text-stone-900'
            }`}
          >
            <Users size={15} />
            <span>{t('quickAdminW3.tabUsers', { count: 5 })}</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('stores')}
            className={`px-4 py-2.5 text-xs font-extrabold flex items-center gap-2 border-b-2 transition-all cursor-pointer ${
              activeTab === 'stores'
                ? 'border-amber-600 text-amber-700 bg-white rounded-t-lg'
                : 'border-transparent text-stone-600 hover:text-stone-900'
            }`}
          >
            <Store size={15} />
            <span>{t('quickAdminW3.tabStores', { count: pendingStoresList.length })}</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('orders')}
            className={`px-4 py-2.5 text-xs font-extrabold flex items-center gap-2 border-b-2 transition-all cursor-pointer ${
              activeTab === 'orders'
                ? 'border-blue-600 text-blue-700 bg-white rounded-t-lg'
                : 'border-transparent text-stone-600 hover:text-stone-900'
            }`}
          >
            <ShoppingBag size={15} />
            <span>{t('quickAdminW3.tabOrders', { count: orders.length })}</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('system')}
            className={`px-4 py-2.5 text-xs font-extrabold flex items-center gap-2 border-b-2 transition-all cursor-pointer ${
              activeTab === 'system'
                ? 'border-blue-600 text-blue-700 bg-white rounded-t-lg'
                : 'border-transparent text-stone-600 hover:text-stone-900'
            }`}
          >
            <Activity size={15} />
            <span>{t('quickAdminW3.tabSystem')}</span>
          </button>
        </div>

        {/* Tab Body */}
        <div className="flex-1 overflow-y-auto p-5">
          
          {/* TAB 1: USERS MANAGEMENT */}
          {activeTab === 'users' && (
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-3">
                <div className="relative flex-1">
                  <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-stone-400" />
                  <input
                    type="text"
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                    placeholder={t('quickAdminW3.searchUsersPlaceholder')}
                    className="w-full pl-9 pr-3 py-2 text-xs rounded-xl border border-stone-300 focus:outline-none focus:border-indigo-600 bg-stone-50"
                  />
                </div>
                <div className="text-xs text-stone-500 font-medium">
                  {t('quickAdminW3.totalLabel')} <strong className="text-stone-800">{t('quickAdminW3.totalAccounts', { count: 5 })}</strong>
                </div>
              </div>

              <div className="border border-stone-200 rounded-xl overflow-hidden shadow-xs">
                <table className="w-full text-left text-xs">
                  <thead className="bg-stone-100 text-stone-700 font-extrabold border-b border-stone-200">
                    <tr>
                      <th className="py-2.5 px-3">{t('quickAdminW3.colUser')}</th>
                      <th className="py-2.5 px-3">Email</th>
                      <th className="py-2.5 px-3">{t('quickAdminW3.colRole')}</th>
                      <th className="py-2.5 px-3">{t('quickAdminW3.colStatus')}</th>
                      <th className="py-2.5 px-3 text-right">{t('quickAdminW3.colActions')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-stone-200">
                    {mockUsersList.map((u) => (
                      <tr key={u.id} className="hover:bg-stone-50/80 transition-colors">
                        <td className="py-2.5 px-3 font-bold text-stone-900">
                          {u.name}
                        </td>
                        <td className="py-2.5 px-3 font-mono text-stone-600">
                          {u.email}
                        </td>
                        <td className="py-2.5 px-3">
                          <span className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold ${
                            u.roleType === 'admin'
                              ? 'bg-indigo-100 text-indigo-900 border border-indigo-300'
                              : u.roleType === 'shop'
                              ? 'bg-amber-100 text-amber-900 border border-amber-300'
                              : 'bg-blue-100 text-blue-900 border border-blue-300'
                          }`}>
                            {u.role}
                          </span>
                        </td>
                        <td className="py-2.5 px-3">
                          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700">
                            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                            {u.status}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 text-right space-x-1.5">
                          <button
                            type="button"
                            onClick={() => showNotification(t('quickAdminW3.notifyRoleUpdated', { name: u.name }))}
                            className="px-2 py-1 rounded bg-stone-100 hover:bg-stone-200 text-stone-700 text-[11px] font-bold border border-stone-300 cursor-pointer"
                          >
                            {t('quickAdminW3.changeRoleBtn')}
                          </button>
                          <button
                            type="button"
                            onClick={() => showNotification(t('quickAdminW3.notifySecurityUpdated', { name: u.name }))}
                            className="px-2 py-1 rounded bg-stone-100 hover:bg-rose-50 text-stone-600 hover:text-rose-600 text-[11px] font-bold border border-stone-300 cursor-pointer"
                            title={t('quickAdminW3.lockTooltip')}
                          >
                            <Lock size={12} className="inline mr-0.5" />
                            {t('quickAdminW3.lockBtn')}
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* TAB 2: STORES APPROVAL */}
          {activeTab === 'stores' && (
            <div className="space-y-4">
              <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 flex items-center justify-between">
                <span>{t('quickAdminW3.pendingStoresBanner', { count: pendingStoresList.length })}</span>
                <span className="font-bold text-[11px] text-amber-700">{t('quickAdminW3.pendingStoresHint')}</span>
              </div>

              <div className="space-y-3">
                {pendingStoresList.map((st) => (
                  <div key={st.id} className="p-4 rounded-xl bg-stone-50 border-2 border-stone-200 space-y-3">
                    <div className="flex items-start justify-between">
                      <div>
                        <h4 className="font-extrabold text-stone-900 text-sm">
                          {st.brandName}
                        </h4>
                        <p className="text-xs text-stone-600 mt-0.5">
                          {t('quickAdminW3.repLabel')} <strong>{st.owner}</strong> • {t('quickAdminW3.phoneLabel')} <span className="font-mono">{st.phone}</span>
                        </p>
                        <p className="text-xs text-indigo-700 font-semibold mt-1">
                          {t('quickAdminW3.specialtyLabel')} {st.specialty}
                        </p>
                      </div>

                      <span className="px-2.5 py-1 rounded-full bg-amber-100 text-amber-900 border border-amber-300 text-[10px] font-extrabold">
                        {t('quickAdminW3.pendingApprovalBadge')}
                      </span>
                    </div>

                    <div className="flex items-center justify-end gap-2 pt-2 border-t border-stone-200">
                      <button
                        type="button"
                        onClick={() => showNotification(t('quickAdminW3.notifyRequestDocs', { brand: st.brandName }))}
                        className="px-3 py-1.5 rounded-lg bg-stone-200 hover:bg-stone-300 text-stone-800 font-bold text-xs cursor-pointer"
                      >
                        {t('quickAdminW3.requestDocsBtn')}
                      </button>
                      <button
                        type="button"
                        onClick={() => showNotification(t('quickAdminW3.notifyRejectedStore', { brand: st.brandName }))}
                        className="px-3 py-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 font-bold text-xs cursor-pointer"
                      >
                        {t('quickAdminW3.rejectBtn')}
                      </button>
                      <button
                        type="button"
                        onClick={() => showNotification(t('quickAdminW3.notifyApprovedStore', { brand: st.brandName }))}
                        className="px-4 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold text-xs shadow-sm flex items-center gap-1.5 cursor-pointer"
                      >
                        <Check size={14} strokeWidth={2.5} />
                        <span>{t('quickAdminW3.approveStoreBtn')}</span>
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* TAB 3: QUẢN LÝ ĐƠN HÀNG SÀN */}
          {activeTab === 'orders' && (
            <div className="space-y-4">
              {/* Stats Overview */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                <div className="p-3 rounded-xl bg-blue-50 border border-blue-200">
                  <span className="text-[10px] font-bold text-blue-700 uppercase block">{t('quickAdminW3.kpiTotalOrders')}</span>
                  <span className="text-xl font-black text-blue-950 mt-0.5 block">{t('quickAdminW3.ordersCountUnit', { count: orders.length })}</span>
                </div>
                <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200">
                  <span className="text-[10px] font-bold text-emerald-700 uppercase block">{t('quickAdminW3.kpiPlatformRevenue')}</span>
                  <span className="text-base font-black text-emerald-950 mt-0.5 block font-mono">
                    {orders.reduce((sum, o) => sum + o.total_amount, 0).toLocaleString('vi-VN')} ₫
                  </span>
                </div>
                <div className="p-3 rounded-xl bg-amber-50 border border-amber-200">
                  <span className="text-[10px] font-bold text-amber-700 uppercase block">{t('quickAdminW3.kpiPending')}</span>
                  <span className="text-xl font-black text-amber-950 mt-0.5 block">
                    {t('quickAdminW3.ordersCountUnit', { count: orders.filter((o) => o.status === 'pending').length })}
                  </span>
                </div>
                <div className="p-3 rounded-xl bg-indigo-50 border border-indigo-200">
                  <span className="text-[10px] font-bold text-indigo-700 uppercase block">{t('quickAdminW3.kpiShipping')}</span>
                  <span className="text-xl font-black text-indigo-950 mt-0.5 block">
                    {t('quickAdminW3.ordersCountUnit', { count: orders.filter((o) => o.status === 'shipping').length })}
                  </span>
                </div>
              </div>

              {/* Status Filters */}
              <div className="flex gap-1.5 overflow-x-auto scrollbar-none pb-1">
                {[
                  { id: 'all', label: t('quickAdminW3.filterAll') },
                  { id: 'pending', label: t('quickAdminW3.filterPending') },
                  { id: 'confirmed', label: t('quickAdminW3.filterConfirmed') },
                  { id: 'shipping', label: t('quickAdminW3.filterShipping') },
                  { id: 'completed', label: t('quickAdminW3.filterCompleted') },
                  { id: 'cancelled', label: t('quickAdminW3.filterCancelled') },
                ].map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setOrderStatusFilter(f.id)}
                    className={`px-3 py-1 rounded-full text-[11px] font-bold border transition-colors cursor-pointer whitespace-nowrap ${
                      orderStatusFilter === f.id
                        ? 'bg-blue-600 text-white border-blue-600 shadow-2xs'
                        : 'bg-white text-stone-600 border-stone-200 hover:bg-stone-100'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>

              {/* Orders List Table */}
              <div className="space-y-2.5">
                {orders
                  .filter((o) => orderStatusFilter === 'all' || o.status === orderStatusFilter)
                  .map((order) => {
                    const getBadge = () => {
                      switch (order.status) {
                        case 'pending':
                          return { label: t('quickAdminW3.badgePending'), cls: 'bg-amber-100 text-amber-900 border-amber-300' };
                        case 'confirmed':
                          return { label: t('quickAdminW3.badgeConfirmed'), cls: 'bg-blue-100 text-blue-900 border-blue-300' };
                        case 'shipping':
                          return { label: t('quickAdminW3.badgeShipping'), cls: 'bg-purple-100 text-purple-900 border-purple-300' };
                        case 'completed':
                          return { label: t('quickAdminW3.badgeCompleted'), cls: 'bg-emerald-100 text-emerald-900 border-emerald-300' };
                        case 'cancelled':
                          return { label: t('quickAdminW3.badgeCancelled'), cls: 'bg-rose-100 text-rose-900 border-rose-300' };
                        default:
                          return { label: order.status, cls: 'bg-stone-100 text-stone-800 border-stone-300' };
                      }
                    };
                    const badge = getBadge();

                    return (
                      <div
                        key={order.id}
                        className="p-3.5 rounded-2xl bg-stone-50 border-2 border-stone-200 space-y-2.5"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <span className="font-mono font-black text-xs text-blue-700">{order.id}</span>
                            <span className="text-[10px] text-stone-400">·</span>
                            <span className="text-xs font-bold text-stone-900">{order.recipient.full_name}</span>
                            <span className="text-[10px] text-stone-500 font-mono">({order.recipient.phone})</span>
                          </div>

                          <div className="flex items-center gap-2">
                            <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${badge.cls}`}>
                              {badge.label}
                            </span>
                            <span className="font-mono font-black text-xs text-slate-900">
                              {order.total_amount.toLocaleString('vi-VN')} ₫
                            </span>
                          </div>
                        </div>

                        {/* Order Items & Shop */}
                        <div className="text-[11px] text-stone-600 flex flex-wrap items-center justify-between gap-2 bg-white p-2 rounded-xl border border-stone-200">
                          <div>
                            <span className="text-stone-400">{t('quickAdminW3.storeLabel')}</span>{' '}
                            <strong className="text-amber-800">{order.store_name}</strong>
                            {' · '}
                            <span className="text-stone-400">{t('quickAdminW3.productsLabel')}</span>{' '}
                            <span className="font-semibold text-stone-800">
                              {order.items.map((i) => `${i.product.name} (${i.variant.size_label} x${i.quantity})`).join(', ')}
                            </span>
                          </div>
                          <span className="text-[10px] font-bold text-blue-700">
                            {order.payment_status === 'paid' ? t('quickAdminW3.paypalPaid') : t('quickAdminW3.paypalPending')}
                          </span>
                        </div>

                        {/* Admin Action Buttons */}
                        <div className="flex items-center justify-end gap-1.5 pt-1">
                          {order.status === 'pending' && (
                            <button
                              type="button"
                              onClick={() => {
                                updateOrderStatus(order.id, 'confirmed');
                                showNotification(t('quickAdminW3.notifyOrderApproved', { id: order.id }));
                              }}
                              className="px-2.5 py-1 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-bold text-[11px] cursor-pointer"
                            >
                              {t('quickAdminW3.approveOrderBtn')}
                            </button>
                          )}

                          {order.status === 'confirmed' && (
                            <button
                              type="button"
                              onClick={() => {
                                updateOrderStatus(order.id, 'shipping');
                                showNotification(t('quickAdminW3.notifyOrderShipped', { id: order.id }));
                              }}
                              className="px-2.5 py-1 rounded-lg bg-purple-600 hover:bg-purple-700 text-white font-bold text-[11px] cursor-pointer flex items-center gap-1"
                            >
                              <Truck size={12} />
                              <span>{t('quickAdminW3.shipOrderBtn')}</span>
                            </button>
                          )}

                          {order.status === 'shipping' && (
                            <button
                              type="button"
                              onClick={() => {
                                updateOrderStatus(order.id, 'completed');
                                showNotification(t('quickAdminW3.notifyOrderCompleted', { id: order.id }));
                              }}
                              className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-[11px] cursor-pointer"
                            >
                              {t('quickAdminW3.completeOrderBtn')}
                            </button>
                          )}

                          {order.status !== 'completed' && order.status !== 'cancelled' && (
                            <button
                              type="button"
                              onClick={() => {
                                if (confirm(t('quickAdminW3.confirmCancelOrder', { id: order.id }))) {
                                  cancelOrder(order.id);
                                  showNotification(t('quickAdminW3.notifyOrderCancelled', { id: order.id }));
                                }
                              }}
                              className="px-2 py-1 rounded-lg border border-rose-300 text-rose-600 hover:bg-rose-50 font-bold text-[11px] cursor-pointer"
                            >
                              {t('quickAdminW3.cancelBtn')}
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
              </div>
            </div>
          )}

          {/* TAB 4: SYSTEM METRICS */}
          {activeTab === 'system' && (
            <div className="space-y-4">
              <div className="grid grid-cols-3 gap-3">
                <div className="p-3.5 rounded-xl bg-blue-50 border border-blue-200">
                  <span className="text-[10px] font-bold text-blue-700 uppercase block">{t('quickAdminW3.sysScansTitle')}</span>
                  <span className="text-xl font-black text-blue-950 mt-1 block">4,890</span>
                  <span className="text-[10px] text-blue-600 mt-0.5 block">{t('quickAdminW3.sysScansSub')}</span>
                </div>

                <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200">
                  <span className="text-[10px] font-bold text-emerald-700 uppercase block">{t('quickAdminW3.sysPrivacyTitle')}</span>
                  <span className="text-xl font-black text-emerald-950 mt-1 block">Zero-Retention</span>
                  <span className="text-[10px] text-emerald-600 mt-0.5 block">{t('quickAdminW3.sysPrivacySub')}</span>
                </div>

                <div className="p-3.5 rounded-xl bg-purple-50 border border-purple-200">
                  <span className="text-[10px] font-bold text-purple-700 uppercase block">{t('quickAdminW3.sysOrders3dTitle')}</span>
                  <span className="text-xl font-black text-purple-950 mt-1 block">{t('quickAdminW3.ordersCountUnit', { count: 342 })}</span>
                  <span className="text-[10px] text-purple-600 mt-0.5 block">{t('quickAdminW3.sysOrders3dSub')}</span>
                </div>
              </div>

              <div className="p-4 rounded-xl bg-stone-50 border border-stone-200 space-y-2">
                <h4 className="font-extrabold text-xs text-stone-900">
                  {t('quickAdminW3.liveHealthTitle')}
                </h4>
                <div className="space-y-1.5 text-xs">
                  <div className="flex items-center justify-between p-2 rounded-lg bg-white border border-stone-200">
                    <span className="font-medium text-stone-700">PostgreSQL Database (Docker port 5432)</span>
                    <span className="font-bold text-emerald-600 flex items-center gap-1">
                      <span className="w-2 h-2 rounded-full bg-emerald-500" /> {t('quickAdminW3.healthReady')}
                    </span>
                  </div>
                  <div className="flex items-center justify-between p-2 rounded-lg bg-white border border-stone-200">
                    <span className="font-medium text-stone-700">FastAPI 3D Anthropometry Service (Port 5000)</span>
                    <span className="font-bold text-emerald-600 flex items-center gap-1">
                      <span className="w-2 h-2 rounded-full bg-emerald-500" /> {t('quickAdminW3.healthStable')}
                    </span>
                  </div>
                  <div className="flex items-center justify-between p-2 rounded-lg bg-white border border-stone-200">
                    <span className="font-medium text-stone-700">{t('quickAdminW3.healthGeminiName')}</span>
                    <span className="font-bold text-emerald-600 flex items-center gap-1">
                      <span className="w-2 h-2 rounded-full bg-emerald-500" /> {t('quickAdminW3.healthConnected')}
                    </span>
                  </div>
                </div>
              </div>
            </div>
          )}

        </div>

        {/* Footer */}
        <div className="p-4 bg-stone-100 border-t border-stone-200 flex items-center justify-between flex-shrink-0">
          <span className="text-xs text-stone-500 font-medium">
            {t('quickAdminW3.footerNote')}
          </span>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl bg-stone-900 hover:bg-black text-white text-xs font-extrabold transition-colors cursor-pointer"
          >
            {t('quickAdminW3.closeBtn')}
          </button>
        </div>

      </div>
    </div>
  );
};

