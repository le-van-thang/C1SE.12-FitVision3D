import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Shield,
  Search,
  CheckCircle2,
  XCircle,
  Clock,
  Store as StoreIcon,
  Phone,
  MapPin,
  FileCheck2,
  AlertTriangle,
  Users,
  Check,
  X,
  RefreshCw,
  Lock,
  Unlock,
  ShieldCheck,
  Activity,
  UserCheck,
  Layers,
  Database,
  Calendar,
  LayoutDashboard,
  ShoppingBag,
  Tag,
  Megaphone,
  LogOut,
  LogIn,
  Menu,
  Scissors,
  ArrowLeft,
  KeyRound,
  Copy,
  Wallet,
  Send,
  Settings,
  Trash2,
} from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { AuthModal } from '@/components/auth/AuthModal';
import { GeminiAssistantWidget } from '@/components/ai/GeminiAssistantWidget';
import { useOrders } from '@/context/OrderContext';
import { LanguageSwitcher } from '@/components/common/LanguageSwitcher';
import { useI18n } from '@/i18n';
import {
  loadPlatformConfig,
  savePlatformConfig,
  syncPlatformConfigFromBackend,
  type PlatformConfig,
} from '@/services/platformConfig';
import {
  AdminOverviewSection,
  AdminOrdersSection,
  AdminCatalogSection,
  AdminCmsSection,
} from '@/components/admin/AdminOperationsTabs';
import { AdminSettingsTab } from '@/components/admin/AdminSettingsTab';
import {
  adminApi,
  AdminStoreItem,
  AdminUserItem,
  AdminStats,
  AdminAuditLogItem,
} from '@/services/adminApi';
import {
  commerceApi,
  type AdminPayoutOverviewResponse,
  type AdminMallApplicationItem,
} from '@/services/commerceApi';

export type AdminMainTab =
  | 'OVERVIEW'
  | 'ORDERS'
  | 'PAYOUTS'
  | 'CATALOG'
  | 'CMS'
  | 'SETTINGS'
  | 'STORES'
  | 'USERS'
  | 'AUDIT';
type StoreFilterTab = 'ALL' | 'PENDING' | 'APPROVED' | 'REJECTED';
type UserFilterRole = 'ALL' | 'ADMIN' | 'SHOP_OWNER' | 'USER';

export const AdminPortal: React.FC = () => {
  const navigate = useNavigate();
  const { t, locale } = useI18n();
  const { currentUser, isAuthenticated, userRole, signOut, openSignIn } = useAuth();
  const { orders, updateOrderStatus, adminCompleteRefund, refreshOrders } = useOrders();

  // Navigation tabs & Responsive Sidebar Drawer
  const [mainTab, setMainTab] = useState<AdminMainTab>('OVERVIEW');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [platformConfig, setPlatformConfig] = useState<PlatformConfig>(() => loadPlatformConfig());
  const [storeFilterTab, setStoreFilterTab] = useState<StoreFilterTab>('ALL');
  const [userFilterRole, setUserFilterRole] = useState<UserFilterRole>('ALL');

  const handleSavePlatformConfig = (next: PlatformConfig) => {
    setPlatformConfig(next);
    savePlatformConfig(next);
    setPayoutOverview((prev) =>
      prev
        ? {
            ...prev,
            policy: {
              ...prev.policy,
              vndRate: next.paypalVndRate,
              platformFeeRate: next.paypalPlatformFeeRate,
              holdDays: next.paypalHoldDays,
            },
          }
        : prev
    );
    void commerceApi.getAdminPayouts().then((res) => {
      if (res.success && res.data) {
        setPayoutOverview(res.data);
      }
    });
  };

  const handleAdminSignOut = async () => {
    await signOut();
    navigate('/', { replace: true });
  };

  // Search queries
  const [storeSearch, setStoreSearch] = useState('');
  const [userSearch, setUserSearch] = useState('');

  // Live PostgreSQL Data States
  const [stats, setStats] = useState<AdminStats>({
    totalUsers: 0,
    totalStores: 0,
    pendingStores: 0,
    approvedStores: 0,
    rejectedStores: 0,
    totalMeasurements: 0,
  });
  const [stores, setStores] = useState<AdminStoreItem[]>([]);
  const [mallApplications, setMallApplications] = useState<AdminMallApplicationItem[]>([]);
  const [mallActionShopId, setMallActionShopId] = useState<string | null>(null);
  const [users, setUsers] = useState<AdminUserItem[]>([]);

  // Admin Provision Shop Modal (Cách A tách tài khoản Shop riêng + hiển thị mật khẩu / Cách B nâng cấp trực tiếp)
  const [provisioningUser, setProvisioningUser] = useState<AdminUserItem | null>(null);
  const [provMode, setProvMode] = useState<'SEPARATE_ACCOUNT' | 'PROMOTE_CURRENT'>('SEPARATE_ACCOUNT');
  const [provEmail, setProvEmail] = useState('');
  const [provPassword, setProvPassword] = useState('');
  const [provShopName, setProvShopName] = useState('');
  const [provPhone, setProvPhone] = useState('0909123456');
  const [provAddress, setProvAddress] = useState('TP. Hồ Chí Minh, Việt Nam');
  const [provPaypalEmail, setProvPaypalEmail] = useState('');
  const [provSubmitting, setProvSubmitting] = useState(false);
  const [payoutOverview, setPayoutOverview] = useState<AdminPayoutOverviewResponse | null>(null);
  const [disbursingPayouts, setDisbursingPayouts] = useState(false);
  const [syncingBatchId, setSyncingBatchId] = useState<string | null>(null);
  const [payoutBannerError, setPayoutBannerError] = useState<string | null>(null);
  const [provisionedCreds, setProvisionedCreds] = useState<{
    loginUrl: string;
    shopEmail: string;
    temporaryPassword: string;
    originalUserEmail: string;
    mode: string;
    brandSlug: string;
    shopName: string;
  } | null>(null);
  const [auditLogs, setAuditLogs] = useState<AdminAuditLogItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);

  // Modals & Action States
  const [rejectingStore, setRejectingStore] = useState<AdminStoreItem | null>(null);
  const [rejectionReason, setRejectionReason] = useState('');
  const [actionMessage, setActionMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [actionLoadingId, setActionLoadingId] = useState<string | null>(null);

  const isAdmin = userRole === 'admin' || currentUser?.email === 'levanthang0166@gmail.com';

  const showToast = (type: 'success' | 'error', text: string) => {
    setActionMessage({ type, text });
    setTimeout(() => setActionMessage(null), 2400);
  };

  // Fetch all live data from PostgreSQL via backend API
  const fetchLiveData = useCallback(async (quiet = false) => {
    if (!isAuthenticated || !isAdmin) {
      setIsLoading(false);
      setIsRefreshing(false);
      return;
    }
    if (!quiet) setIsLoading(true);
    setIsRefreshing(true);
    try {
      const [statsRes, storesRes, usersRes, logsRes, commerceRes, payoutsRes, mallRes] = await Promise.all([
        adminApi.getStats(),
        adminApi.getStores(),
        adminApi.getUsers(),
        adminApi.getAuditLogs(30),
        syncPlatformConfigFromBackend(true),
        commerceApi.getAdminPayouts(),
        commerceApi.getAdminMallApplications(),
      ]);

      if (commerceRes?.config) {
        setPlatformConfig(commerceRes.config);
      }

      if (statsRes.success && statsRes.data) {
        setStats(statsRes.data);
      }
      if (storesRes.success && Array.isArray(storesRes.data)) {
        setStores(storesRes.data);
      }
      if (usersRes.success && Array.isArray(usersRes.data)) {
        setUsers(usersRes.data);
      }
      if (logsRes.success && Array.isArray(logsRes.data)) {
        setAuditLogs(logsRes.data);
      }
      if (payoutsRes.success && payoutsRes.data) {
        setPayoutOverview(payoutsRes.data);
      }
      if (mallRes.success && Array.isArray(mallRes.data)) {
        setMallApplications(mallRes.data);
      }
    } catch (err: any) {
      showToast('error', t('adminPortalW3.toastDbError'));
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  }, [isAuthenticated, isAdmin, t]);

  useEffect(() => {
    fetchLiveData();
  }, [fetchLiveData]);

  // Handle Approve Store
  const handleApproveStore = async (store: AdminStoreItem) => {
    setActionLoadingId(store.id);
    try {
      const res = await adminApi.approveStore(store.id);
      if (res.success) {
        showToast('success', t('adminPortalW3.toastApproveSuccess', { name: store.shop_name }));
        fetchLiveData(true);
      } else {
        showToast('error', res.error?.message || t('adminPortalW3.toastApproveError'));
      }
    } catch {
      showToast('error', t('adminPortalW3.toastApproveSysError'));
    } finally {
      setActionLoadingId(null);
    }
  };

  // Handle Toggle Official Mall Badge
  const handleToggleMall = async (store: AdminStoreItem) => {
    setActionLoadingId(store.id);
    try {
      const nextMall = !store.is_mall;
      const res = await adminApi.toggleStoreMall(store.id, nextMall);
      if (res.success) {
        showToast(
          'success',
          nextMall
            ? t('adminPortalW3.toastMallGranted', { name: store.shop_name })
            : t('adminPortalW3.toastMallRevoked', { name: store.shop_name })
        );
        fetchLiveData(true);
      } else {
        showToast('error', res.error?.message || t('adminPortalW3.toastMallError'));
      }
    } catch {
      showToast('error', t('adminPortalW3.toastMallSysError'));
    } finally {
      setActionLoadingId(null);
    }
  };

  // Handle Reject Store
  const handleConfirmReject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rejectingStore) return;
    if (!rejectionReason.trim()) {
      showToast('error', t('adminPortalW3.toastRejectReasonRequired'));
      return;
    }

    setActionLoadingId(rejectingStore.id);
    try {
      const res = await adminApi.rejectStore(rejectingStore.id, rejectionReason.trim());
      if (res.success) {
        showToast('success', t('adminPortalW3.toastRejectSuccess', { name: rejectingStore.shop_name }));
        setRejectingStore(null);
        setRejectionReason('');
        fetchLiveData(true);
      } else {
        showToast('error', res.error?.message || t('adminPortalW3.toastRejectError'));
      }
    } catch {
      showToast('error', t('adminPortalW3.toastRejectSysError'));
    } finally {
      setActionLoadingId(null);
    }
  };

  // Accessible Reason Prompt Modal (replaces browser window.prompt for suspend / Mall reject / Mall revoke)
  const [reasonModal, setReasonModal] = useState<{
    title: string;
    description: string;
    defaultValue: string;
    minLength: number;
    confirmLabel: string;
    onConfirm: (reason: string) => Promise<void>;
  } | null>(null);
  const [reasonModalValue, setReasonModalValue] = useState('');
  const [reasonModalSubmitting, setReasonModalSubmitting] = useState(false);

  // In-page Base64 / Image Preview Modal for Mall GPKD License (Chrome/Edge blocks data: in target="_blank")
  const [previewLicenseModal, setPreviewLicenseModal] = useState<{
    shopName: string;
    url: string;
  } | null>(null);

  // Handle Suspend Store
  const handleSuspendStore = (store: AdminStoreItem) => {
    const defReason = t('adminPortalW3.suspendDefaultReason');
    setReasonModalValue(defReason);
    setReasonModal({
      title: t('adminPortalW3.suspendPrompt', { name: store.shop_name }),
      description:
        locale === 'en'
          ? 'Please enter the reason for suspending this store.'
          : 'Vui lòng nhập lý do tạm ngưng hoạt động gian hàng này.',
      defaultValue: defReason,
      minLength: 1,
      confirmLabel: locale === 'en' ? 'Confirm Suspend' : 'Xác nhận tạm ngưng',
      onConfirm: async (reason: string) => {
        setActionLoadingId(store.id);
        try {
          const res = await adminApi.suspendStore(store.id, reason);
          if (res.success) {
            showToast('success', t('adminPortalW3.toastSuspendSuccess', { name: store.shop_name }));
            fetchLiveData(true);
          } else {
            showToast('error', res.error?.message || t('adminPortalW3.toastSuspendError'));
          }
        } finally {
          setActionLoadingId(null);
        }
      },
    });
  };

  // Handle PayPal Batch Payout Disbursement (with explicit confirmation before real funds transfer)
  const ADMIN_SKIP_PAYOUT_WALLET_CONFIRM_KEY = 'fv3d_admin_skip_payout_wallet_confirm';
  const [dontShowDisburseWalletNotice, setDontShowDisburseWalletNotice] = useState(false);
  const [confirmDisburseTarget, setConfirmDisburseTarget] = useState<{
    shopIds?: string[];
    title: string;
    totalVnd: number;
    totalUsd: number;
    recipientsSummary: string;
    riskyRecipients: string[];
  } | null>(null);

  const isPlaceholderSandboxEmail = (rawEmail?: string | null) => {
    const email = String(rawEmail || '').trim().toLowerCase();
    if (!email) return true;
    const domain = email.split('@')[1] || '';
    if (domain === 'example.com' || domain.endsWith('.example.com') || domain.endsWith('.test')) {
      return !/^sb-[a-z0-9]{3,12}\d{6,}@(business|personal)\.example\.com$/i.test(email);
    }
    return false;
  };

  const requestDisburseConfirm = (shopIds?: string[]) => {
    const shopsList = payoutOverview?.shops || [];
    const targetRows = shopsList.filter(
      (r) =>
        r.readyOrders.length > 0 &&
        r.readyNetUsd > 0 &&
        Boolean(r.shop.paypal_payout_email) &&
        (!shopIds || shopIds.length === 0 || shopIds.includes(r.shop.id))
    );
    if (targetRows.length === 0) return;
    let skipNotice = false;
    try {
      skipNotice = window.localStorage.getItem(ADMIN_SKIP_PAYOUT_WALLET_CONFIRM_KEY) === 'true';
    } catch {
      skipNotice = false;
    }
    if (skipNotice) {
      void handleDisburseShop(shopIds);
      return;
    }
    const totalVnd = targetRows.reduce((s, r) => s + r.readyNetVnd, 0);
    const totalUsd = Number(targetRows.reduce((s, r) => s + r.readyNetUsd, 0).toFixed(2));
    const riskyRecipients = targetRows
      .filter((r) => isPlaceholderSandboxEmail(r.shop.paypal_payout_email))
      .map((r) => `${r.shop.shop_name} (${r.shop.paypal_payout_email})`);
    setDontShowDisburseWalletNotice(false);
    setConfirmDisburseTarget({
      shopIds,
      title: targetRows.length === 1 ? targetRows[0].shop.shop_name : t('adminPortalW3.eligibleShopsCount', { count: targetRows.length }),
      totalVnd,
      totalUsd,
      recipientsSummary: targetRows
        .map((r) => `${r.shop.shop_name} (${r.shop.paypal_payout_email}: $${r.readyNetUsd.toFixed(2)})`)
        .join(' · '),
      riskyRecipients,
    });
  };

  const handleDisburseShop = async (shopIds?: string[]) => {
    setConfirmDisburseTarget(null);
    setDisbursingPayouts(true);
    setPayoutBannerError(null);
    try {
      const res = await commerceApi.disburseAdminPayouts(shopIds);
      if (res.success && res.data) {
        showToast(
          'success',
          t('adminPortalW3.toastDisburseSuccess', { count: res.data.payouts.length, batchId: res.data.batchId })
        );
        void fetchLiveData(true);
      } else {
        const msg = res.error?.message || t('adminPortalW3.toastNoEligiblePayouts');
        setPayoutBannerError(msg);
        showToast('error', msg);
      }
    } catch {
      const msg = t('adminPortalW3.toastPaypalApiError');
      setPayoutBannerError(msg);
      showToast('error', msg);
    } finally {
      setDisbursingPayouts(false);
    }
  };

  const handleSyncBatchStatus = async (
    payoutId: string,
    options?: { paypalPayoutBatchId?: string; markFailedIfNotFoundOnPayPal?: boolean }
  ) => {
    setSyncingBatchId(payoutId);
    try {
      const res = await commerceApi.syncAdminPayoutBatch(payoutId, options);
      if (res.success && res.data) {
        showToast('success', t('adminPortalW3.toastSyncBatchSuccess', { id: payoutId, status: res.data.status || 'OK' }));
        void fetchLiveData(true);
      } else {
        showToast('error', res.error?.message || t('adminPortalW3.toastSyncBatchError'));
      }
    } finally {
      setSyncingBatchId(null);
    }
  };

  const [recoverPayoutTarget, setRecoverPayoutTarget] = useState<{
    id: string;
    shopName: string;
    amountUsd: number;
  } | null>(null);
  const [recoverBatchIdInput, setRecoverBatchIdInput] = useState('');

  const handleRecoverStuckPayout = (payout: { id: string; shop_name?: string; shop_id: string; net_payout_usd: number }) => {
    setRecoverBatchIdInput('');
    setRecoverPayoutTarget({
      id: payout.id,
      shopName: payout.shop_name || payout.shop_id,
      amountUsd: Number(payout.net_payout_usd || 0),
    });
  };

  const handleSubmitRecoverByBatchId = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!recoverPayoutTarget) return;
    const trimmed = recoverBatchIdInput.trim();
    if (!trimmed) {
      showToast('error', 'Vui lòng nhập PayPal Batch ID hoặc bấm "Đánh dấu FAILED".');
      return;
    }
    const id = recoverPayoutTarget.id;
    setRecoverPayoutTarget(null);
    await handleSyncBatchStatus(id, { paypalPayoutBatchId: trimmed });
  };

  const handleConfirmMarkFailedRecovery = async () => {
    if (!recoverPayoutTarget) return;
    const id = recoverPayoutTarget.id;
    setRecoverPayoutTarget(null);
    await handleSyncBatchStatus(id, { markFailedIfNotFoundOnPayPal: true });
  };

  const isSuperAdminEmail = (email?: string) => {
    const normalized = (email || '').trim().toLowerCase();
    return normalized === 'levanthang0166@gmail.com' || normalized === 'admin@fitvision3d.com';
  };

  const isProtectedAdminUser = (user: AdminUserItem) =>
    user.role === 'ADMIN' ||
    (Boolean(currentUser?.id) && user.id === currentUser?.id) ||
    isSuperAdminEmail(user.email);

  // Handle Toggle User Status (Lock/Unlock)
  // Security: LOCKED/BANNED -> unlock restores pre-lock status (PENDING_VERIFY stays PENDING_VERIFY);
  // ACTIVE / PENDING_VERIFY / PENDING_APPROVAL -> LOCKED.
  const handleToggleUserStatus = async (user: AdminUserItem) => {
    if (isProtectedAdminUser(user)) {
      showToast('error', t('adminPortalW3.toastSuperAdminNoLock'));
      return;
    }
    const isCurrentlyLocked = user.status === 'LOCKED' || user.status === 'BANNED';
    const newStatus = isCurrentlyLocked ? 'ACTIVE' : 'LOCKED';
    setActionLoadingId(user.id);
    try {
      const res = await adminApi.updateUserStatus(user.id, newStatus);
      if (res.success) {
        const effectiveStatus = res.data?.status || newStatus;
        showToast('success', t('adminPortalW3.toastUserStatusUpdated', { status: effectiveStatus }));
        fetchLiveData(true);
      } else {
        showToast('error', res.error?.message || t('adminPortalW3.toastUserStatusError'));
      }
    } catch {
      showToast('error', t('adminPortalW3.toastUserStatusNetError'));
    } finally {
      setActionLoadingId(null);
    }
  };

  // Handle Delete User (with explicit confirmation modal; ADMIN & self are protected)
  const [deleteUserTarget, setDeleteUserTarget] = useState<AdminUserItem | null>(null);
  const handleConfirmDeleteUser = async () => {
    if (!deleteUserTarget) return;
    if (isProtectedAdminUser(deleteUserTarget)) {
      showToast('error', 'Không thể xóa tài khoản Quản trị viên (ADMIN).');
      setDeleteUserTarget(null);
      return;
    }
    setActionLoadingId(deleteUserTarget.id);
    try {
      const res = await adminApi.deleteUser(deleteUserTarget.id);
      if (res.success) {
        showToast(
          'success',
          locale === 'vi'
            ? `Đã xóa tài khoản ${deleteUserTarget.email} khỏi hệ thống.`
            : `Deleted user ${deleteUserTarget.email}.`
        );
        setDeleteUserTarget(null);
        fetchLiveData(true);
      } else {
        showToast('error', res.error?.message || 'Không thể xóa tài khoản này.');
      }
    } catch {
      showToast('error', 'Lỗi kết nối khi xóa tài khoản.');
    } finally {
      setActionLoadingId(null);
    }
  };

  const openProvisionShopModal = (user: AdminUserItem) => {
    const local = (user.email.split('@')[0] || 'partner').replace(/[^a-zA-Z0-9._-]/g, '').toLowerCase();
    const randSuffix = Math.random().toString(36).slice(2, 6).toUpperCase();
    setProvisionedCreds(null);
    setProvisioningUser(user);
    setProvMode('SEPARATE_ACCOUNT');
    setProvEmail(`shop.${local}@fitvision3d.com`);
    setProvPassword(`Shop@${randSuffix}26`);
    setProvShopName(`${user.full_name || local} Atelier`);
    setProvPhone(user.phone || '0909123456');
    setProvAddress('TP. Hồ Chí Minh, Việt Nam');
    setProvPaypalEmail('');
  };

  const handleConfirmProvisionShop = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!provisioningUser) return;
    setProvSubmitting(true);
    try {
      const res = await adminApi.provisionShopForUser(provisioningUser.id, {
        mode: provMode,
        shopEmail: provMode === 'SEPARATE_ACCOUNT' ? provEmail.trim() : provisioningUser.email,
        temporaryPassword: provPassword.trim(),
        shopName: provShopName.trim(),
        phoneNumber: provPhone.trim(),
        shopAddress: provAddress.trim(),
        paypalPayoutEmail: provPaypalEmail.trim().toLowerCase() || undefined,
        autoApprove: true,
      });
      if (res.success && res.data?.credentials) {
        setProvisionedCreds({
          ...res.data.credentials,
          shopName: res.data.shop.shop_name,
        });
        setProvisioningUser(null);
        showToast('success', t('adminPortalW3.toastProvisionSuccess', { name: res.data.shop.shop_name }));
        fetchLiveData(true);
      } else {
        showToast('error', res.error?.message || t('adminPortalW3.toastProvisionError'));
      }
    } catch {
      showToast('error', t('adminPortalW3.toastProvisionSysError'));
    } finally {
      setProvSubmitting(false);
    }
  };

  // Handle Change User Role
  const handleChangeUserRole = async (user: AdminUserItem, newRole: string) => {
    if (isProtectedAdminUser(user)) {
      showToast('error', t('adminPortalW3.toastSuperAdminNoDemote'));
      return;
    }
    setActionLoadingId(user.id);
    try {
      const res = await adminApi.updateUserRole(user.id, newRole);
      if (res.success) {
        showToast('success', t('adminPortalW3.toastRoleUpdated', { role: newRole }));
        fetchLiveData(true);
      } else {
        showToast('error', res.error?.message || t('adminPortalW3.toastRoleError'));
      }
    } catch {
      showToast('error', t('adminPortalW3.toastRoleNetError'));
    } finally {
      setActionLoadingId(null);
    }
  };

  const executeReviewMallApplication = async (
    item: AdminMallApplicationItem,
    action: 'APPROVE' | 'REJECT' | 'REVOKE',
    reason?: string
  ) => {
    setMallActionShopId(item.id);
    const res = await commerceApi.reviewAdminMallApplication(item.id, action, reason);
    setMallActionShopId(null);
    if (res.success) {
      showToast(
        'success',
        action === 'APPROVE'
          ? locale === 'en'
            ? `Approved "${item.shop_name}" for FitVision Mall and synced all products.`
            : `Đã phê duyệt "${item.shop_name}" lên FitVision Mall và đồng bộ toàn bộ sản phẩm.`
          : action === 'REJECT'
            ? locale === 'en'
              ? `Rejected Mall application for "${item.shop_name}".`
              : `Đã từ chối hồ sơ Mall của "${item.shop_name}".`
            : locale === 'en'
              ? `Revoked FitVision Mall badge from "${item.shop_name}".`
              : `Đã thu hồi nhãn FitVision Mall của "${item.shop_name}".`
      );
      await fetchLiveData(true);
    } else {
      showToast('error', res.error?.message || (locale === 'en' ? 'Could not process Mall review.' : 'Không thể xử lý hồ sơ Mall.'));
    }
  };

  const handleReviewMallApplication = async (
    item: AdminMallApplicationItem,
    action: 'APPROVE' | 'REJECT' | 'REVOKE'
  ) => {
    if (action === 'APPROVE') {
      await executeReviewMallApplication(item, 'APPROVE');
      return;
    }
    setReasonModalValue('');
    setReasonModal({
      title:
        action === 'REJECT'
          ? locale === 'en'
            ? `Reject Mall application — ${item.shop_name}`
            : `Từ chối hồ sơ FitVision Mall — ${item.shop_name}`
          : locale === 'en'
            ? `Revoke Mall badge — ${item.shop_name}`
            : `Thu hồi nhãn FitVision Mall — ${item.shop_name}`,
      description:
        locale === 'en'
          ? 'Please enter a clear reason (at least 5 characters) to notify the shop owner.'
          : 'Vui lòng nhập lý do chi tiết (tối thiểu 5 ký tự) để thông báo tới Chủ gian hàng.',
      defaultValue: '',
      minLength: 5,
      confirmLabel:
        action === 'REJECT'
          ? locale === 'en'
            ? 'Reject Application'
            : 'Xác nhận từ chối'
          : locale === 'en'
            ? 'Revoke Mall Badge'
            : 'Xác nhận thu hồi Mall',
      onConfirm: async (reason: string) => {
        await executeReviewMallApplication(item, action, reason);
      },
    });
  };

  // Filtered Stores
  const filteredStores = useMemo(() => {
    return stores.filter((s) => {
      if (storeFilterTab !== 'ALL' && s.status !== storeFilterTab) return false;
      if (!storeSearch.trim()) return true;
      const q = storeSearch.toLowerCase();
      return (
        s.shop_name?.toLowerCase().includes(q) ||
        s.phone_number?.toLowerCase().includes(q) ||
        s.shop_address?.toLowerCase().includes(q) ||
        s.paypal_payout_email?.toLowerCase().includes(q) ||
        s.owner_name?.toLowerCase().includes(q) ||
        s.owner_email?.toLowerCase().includes(q)
      );
    });
  }, [stores, storeFilterTab, storeSearch]);

  // Filtered Users
  const filteredUsers = useMemo(() => {
    return users.filter((u) => {
      if (userFilterRole !== 'ALL' && u.role !== userFilterRole) return false;
      if (!userSearch.trim()) return true;
      const q = userSearch.toLowerCase();
      return (
        u.full_name?.toLowerCase().includes(q) ||
        u.email?.toLowerCase().includes(q) ||
        u.phone?.toLowerCase().includes(q)
      );
    });
  }, [users, userFilterRole, userSearch]);

  const sidebarGroups: {
    groupLabel: string;
    items: {
      id: AdminMainTab;
      label: string;
      icon: React.ReactNode;
      badge?: string | number;
      badgeTone?: 'amber' | 'blue' | 'emerald';
    }[];
  }[] = [
    {
      groupLabel: t('adminPortalW3.groupOpsCommerce'),
      items: [
        {
          id: 'OVERVIEW',
          label: t('adminPortalW3.navOverview'),
          icon: <LayoutDashboard size={16} />,
        },
        {
          id: 'ORDERS',
          label: t('adminPortalW3.navOrders'),
          icon: <ShoppingBag size={16} />,
          badge: orders.filter((o) => o.status === 'pending' || o.status === 'confirmed').length || orders.length,
          badgeTone: orders.some((o) => o.status === 'pending') ? 'amber' : 'blue',
        },
        {
          id: 'PAYOUTS',
          label: t('adminPortalW3.navPayouts'),
          icon: <Wallet size={16} />,
          badge:
            (payoutOverview?.summary?.totalReadyDisburseVnd || 0) > 0
              ? `${Math.round((payoutOverview?.summary?.totalReadyDisburseVnd || 0) / 1000)}k`
              : '0đ',
          badgeTone: (payoutOverview?.summary?.totalReadyDisburseVnd || 0) > 0 ? 'emerald' : 'blue',
        },
        {
          id: 'CATALOG',
          label: t('adminPortalW3.navCatalog'),
          icon: <Tag size={16} />,
          badge: platformConfig.hiddenProductIds.length > 0 ? t('adminPortalW3.hiddenCountBadge', { count: platformConfig.hiddenProductIds.length }) : undefined,
          badgeTone: 'amber',
        },
        {
          id: 'CMS',
          label: t('adminPortalW3.navCms'),
          icon: <Megaphone size={16} />,
          badge: (() => {
            const pendingCount = platformConfig.vouchers.filter((v) => v.approvalStatus === 'PENDING').length;
            return pendingCount > 0
              ? `${pendingCount} chờ`
              : platformConfig.vouchers.filter((v) => v.active).length;
          })(),
          badgeTone: platformConfig.vouchers.some((v) => v.approvalStatus === 'PENDING') ? 'amber' : 'emerald',
        },
      ],
    },
    {
      groupLabel: t('adminPortalW3.groupSystemAdmin'),
      items: [
        {
          id: 'STORES',
          label: t('adminPortalW3.navStores'),
          icon: <StoreIcon size={16} />,
          badge: stats.pendingStores > 0 ? t('adminPortalW3.newCountBadge', { count: stats.pendingStores }) : stores.length,
          badgeTone: stats.pendingStores > 0 ? 'amber' : 'blue',
        },
        {
          id: 'USERS',
          label: t('adminPortalW3.navUsers'),
          icon: <Users size={16} />,
          badge: users.length,
          badgeTone: 'blue',
        },
        {
          id: 'AUDIT',
          label: t('adminPortalW3.navAudit'),
          icon: <Shield size={16} />,
          badge: 'Live',
          badgeTone: 'emerald',
        },
        {
          id: 'SETTINGS',
          label: t('adminPortalW3.navSettings'),
          icon: <Settings size={16} />,
          badge: platformConfig.maintenanceMode ? t('adminPortalW3.maintenanceBadge') : undefined,
          badgeTone: 'amber',
        },
      ],
    },
  ];

  const activeSectionMeta: Record<AdminMainTab, { title: string; subtitle: string }> = {
    OVERVIEW: {
      title: t('adminPortalW3.secOverviewTitle'),
      subtitle: t('adminPortalW3.secOverviewSub'),
    },
    ORDERS: {
      title: t('adminPortalW3.secOrdersTitle'),
      subtitle: t('adminPortalW3.secOrdersSub'),
    },
    PAYOUTS: {
      title: t('adminPortalW3.secPayoutsTitle'),
      subtitle: t('adminPortalW3.secPayoutsSub'),
    },
    CATALOG: {
      title: t('adminPortalW3.secCatalogTitle'),
      subtitle: t('adminPortalW3.secCatalogSub'),
    },
    CMS: {
      title: t('adminPortalW3.secCmsTitle'),
      subtitle: t('adminPortalW3.secCmsSub'),
    },
    SETTINGS: {
      title: t('adminPortalW3.secSettingsTitle'),
      subtitle: t('adminPortalW3.secSettingsSub'),
    },
    STORES: {
      title: t('adminPortalW3.secStoresTitle'),
      subtitle: t('adminPortalW3.secStoresSub'),
    },
    USERS: {
      title: t('adminPortalW3.secUsersTitle'),
      subtitle: t('adminPortalW3.secUsersSub'),
    },
    AUDIT: {
      title: t('adminPortalW3.secAuditTitle'),
      subtitle: t('adminPortalW3.secAuditSub'),
    },
  };

  const renderSidebarContent = () => (
    <div className="flex flex-col h-full bg-white text-[#14161A]">
      {/* Sidebar Brand Header (h-16 aligned seamlessly with top workspace header) */}
      <div className="h-16 px-5 border-b border-slate-200 flex items-center shrink-0">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl bg-[#14171C] flex items-center justify-center text-white shadow-xs">
            <Scissors size={18} strokeWidth={2.2} />
          </div>
          <div>
            <div className="flex items-center gap-1.5">
              <span className="font-extrabold tracking-tight text-[#14161A] text-[15px]">FITVISION 3D</span>
              <span className="px-1.5 py-0.5 rounded bg-amber-50 border border-amber-200 text-[9px] font-black text-[#9A6E24] uppercase">
                ADMIN
              </span>
            </div>
            <p className="text-[10px] tracking-[0.14em] uppercase text-slate-400 font-semibold">Atelier Control</p>
          </div>
        </div>
      </div>

      {/* Navigation Groups */}
      <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-5 [&::-webkit-scrollbar]:w-1 [&::-webkit-scrollbar-thumb]:bg-slate-200 [&::-webkit-scrollbar-thumb]:rounded-full">
        {sidebarGroups.map((group) => (
          <div key={group.groupLabel}>
            <p className="px-3 mb-2 text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">
              {group.groupLabel}
            </p>
            <div className="space-y-1">
              {group.items.map((item) => {
                const isActive = mainTab === item.id;
                const badgeCls =
                  item.badgeTone === 'amber'
                    ? isActive
                      ? 'bg-[#C8963E] text-white'
                      : 'bg-amber-100 text-[#9A6E24]'
                    : item.badgeTone === 'emerald'
                    ? isActive
                      ? 'bg-emerald-500 text-white'
                      : 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                    : isActive
                    ? 'bg-white/20 text-white'
                    : 'bg-slate-100 text-slate-600';
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setMainTab(item.id);
                      setMobileNavOpen(false);
                    }}
                    className={`w-full flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                      isActive
                        ? 'bg-[#14171C] text-white shadow-sm'
                        : 'text-slate-600 hover:text-[#14161A] hover:bg-[#F7F7F5]'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className={isActive ? 'text-amber-300' : 'text-slate-400'}>{item.icon}</span>
                      <span className="truncate">{item.label}</span>
                    </div>
                    {item.badge !== undefined && (
                      <span className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold font-mono shrink-0 ${badgeCls}`}>
                        {item.badge}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </nav>

      {/* Bottom Admin Account & Sign Out */}
      <div className="p-3.5 border-t border-slate-200 bg-[#F7F7F5] space-y-2.5 shrink-0">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-lg bg-[#14171C] text-white font-bold text-xs flex items-center justify-center shrink-0">
            {(currentUser?.full_name || 'A').charAt(0).toUpperCase()}
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-xs font-bold text-[#14161A] truncate">
              {currentUser?.full_name || 'Lê Văn Thắng'}
            </p>
            <p className="text-[10px] text-slate-500 font-mono truncate">
              {currentUser?.email || 'Super Administrator'}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={handleAdminSignOut}
          className="w-full flex items-center justify-center gap-2 py-2 px-3 rounded-xl bg-white hover:bg-rose-50 border border-slate-200 hover:border-rose-200 text-slate-700 hover:text-rose-600 text-xs font-bold transition cursor-pointer shadow-2xs"
        >
          <LogOut size={13} />
          <span>{t('adminPortalW3.signOutAdminBtn')}</span>
        </button>
      </div>
    </div>
  );

  if (!isAuthenticated || !isAdmin) {
    return (
      <div className="min-h-screen bg-[#F7F7F5] text-[#14161A] flex items-center justify-center p-6 font-sans">
        <div className="w-full max-w-md bg-white rounded-3xl border-2 border-slate-200 shadow-lg p-7 space-y-5">
          <div className="flex items-center gap-3 border-b border-slate-100 pb-4">
            <div className="w-11 h-11 rounded-2xl bg-[#14171C] text-amber-300 flex items-center justify-center shadow-xs">
              <Shield size={22} />
            </div>
            <div>
              <span className="text-[10px] font-black uppercase tracking-widest text-amber-700 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded-full">
                ATELIER ADMIN CONTROL
              </span>
              <h1 className="text-lg font-black text-slate-950 mt-1">
                {t('adminPortalW3.gateTitle')}
              </h1>
            </div>
          </div>

          {isAuthenticated && !isAdmin ? (
            <div className="space-y-4">
              <div className="p-4 rounded-2xl bg-rose-50 border border-rose-200 text-xs text-rose-800 font-medium leading-relaxed">
                {t('adminPortalW3.gateNoPermission', { email: currentUser?.email || '' })}
              </div>
              <div className="flex gap-2.5">
                <Link
                  to="/"
                  className="flex-1 py-2.5 rounded-xl bg-[#14171C] hover:bg-blue-600 text-white text-xs font-bold flex items-center justify-center gap-1.5"
                >
                  <ArrowLeft size={14} /> {t('adminPortalW3.backToShopBtn')}
                </Link>
                <button
                  type="button"
                  onClick={() => void handleAdminSignOut()}
                  className="px-4 py-2.5 rounded-xl border border-slate-300 hover:bg-slate-50 text-xs font-bold cursor-pointer"
                >
                  {t('adminPortalW3.signOutBtn')}
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              <p className="text-xs text-slate-600 leading-relaxed">
                {t('adminPortalW3.gateUnifiedLoginDesc')}
              </p>
              <div className="flex gap-2.5">
                <button
                  type="button"
                  onClick={openSignIn}
                  className="flex-1 py-2.5 px-4 rounded-xl bg-[#14171C] hover:bg-blue-600 text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                >
                  <LogIn size={14} /> {t('adminPortalW3.signInBtn')}
                </button>
                <Link
                  to="/"
                  className="px-4 py-2.5 rounded-xl border border-slate-300 hover:bg-slate-50 text-xs font-bold text-slate-700 flex items-center justify-center gap-1"
                >
                  <ArrowLeft size={13} /> {t('adminPortalW3.homeBtn')}
                </Link>
              </div>
            </div>
          )}
        </div>
        <AuthModal />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#F7F7F5] text-[#14161A] flex font-sans antialiased selection:bg-blue-100 selection:text-blue-900">
      {/* Desktop Fixed Admin Sidebar */}
      <aside className="hidden lg:flex lg:flex-col lg:w-64 lg:shrink-0 lg:sticky lg:top-0 lg:h-screen bg-white border-r border-slate-200 z-30">
        {renderSidebarContent()}
      </aside>

      {/* Mobile Sidebar Slide Drawer */}
      {mobileNavOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-black/50 backdrop-blur-xs"
            onClick={() => setMobileNavOpen(false)}
          />
          <aside className="relative w-72 max-w-[85vw] bg-white border-r border-slate-200 h-full z-10 flex flex-col">
            <button
              type="button"
              onClick={() => setMobileNavOpen(false)}
              className="absolute top-3.5 right-3 w-8 h-8 rounded-lg bg-slate-100 text-slate-700 flex items-center justify-center"
            >
              <X size={16} />
            </button>
            {renderSidebarContent()}
          </aside>
        </div>
      )}

      {/* Right Main Workspace */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Sticky Clean White Admin Header Bar (Matches Homepage White Nav Band) */}
        <header className="sticky top-0 z-20 h-16 px-4 sm:px-8 bg-white/95 backdrop-blur-md border-b border-slate-200 flex items-center justify-between gap-4 shadow-2xs">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              className="lg:hidden w-9 h-9 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 flex items-center justify-center cursor-pointer"
              aria-label={t('adminPortalW3.openAdminMenuAria')}
            >
              <Menu size={18} />
            </button>
            <div className="min-w-0">
              <div className="flex items-center gap-2 text-xs text-slate-500">
                <ShieldCheck size={15} className="text-blue-600 shrink-0" />
                <span className="truncate font-semibold text-slate-600">
                  {t('adminPortalW3.headerBrandTitle')}
                </span>
                <span className="text-slate-300">/</span>
                <span className="text-[#14161A] font-extrabold truncate">
                  {activeSectionMeta[mainTab].title}
                </span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <div className="hidden md:flex items-center gap-2 px-3 py-1.5 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-700 text-xs font-mono font-bold">
              <span className="relative flex h-2 w-2">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-500 opacity-75" />
                <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-600" />
              </span>
              <span>{t('adminPortalW3.dbConnectedBadge')}</span>
            </div>

            <button
              type="button"
              onClick={() => fetchLiveData(false)}
              disabled={isRefreshing}
              className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-white hover:bg-slate-50 border border-slate-200 hover:border-slate-300 text-slate-700 hover:text-slate-900 text-xs font-bold transition cursor-pointer disabled:opacity-50 shadow-2xs"
            >
              <RefreshCw size={13} className={isRefreshing ? 'animate-spin text-blue-600' : ''} />
              <span className="hidden sm:inline">{isRefreshing ? t('adminPortalW3.loadingBtn') : t('adminPortalW3.refreshBtn')}</span>
            </button>

            <LanguageSwitcher />
          </div>
        </header>

        <main className="flex-1 w-full max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 pb-24">
          {/* Toast Notification */}
          {actionMessage && (
            <div
              className={`fixed bottom-6 right-6 z-50 flex items-center gap-3 px-5 py-3.5 rounded-xl shadow-xl border transition-all animate-fade-in ${
                actionMessage.type === 'success'
                  ? 'bg-emerald-50 border-emerald-300 text-emerald-900'
                  : 'bg-rose-50 border-rose-300 text-rose-900'
              }`}
            >
              {actionMessage.type === 'success' ? (
                <CheckCircle2 size={18} className="text-emerald-600 shrink-0" />
              ) : (
                <AlertTriangle size={18} className="text-rose-600 shrink-0" />
              )}
              <span className="text-sm font-bold">{actionMessage.text}</span>
              <button
                onClick={() => setActionMessage(null)}
                className="ml-2 text-slate-400 hover:text-slate-800"
              >
                <X size={14} />
              </button>
            </div>
          )}

          {/* Active Page Header Banner */}
          <div className="mb-6 flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-4 border-b border-slate-200/90">
            <div>
              <h1 className="font-display text-2xl sm:text-[26px] font-bold tracking-tight text-[#14161A]">
                {activeSectionMeta[mainTab].title}
              </h1>
              <p className="text-xs sm:text-sm text-slate-600 mt-1">
                {activeSectionMeta[mainTab].subtitle}
              </p>
            </div>
            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white border border-slate-200 text-[11px] font-mono text-slate-600 shadow-2xs shrink-0">
              <span>Role:</span>
              <strong className="text-blue-600 uppercase">{userRole || 'ADMIN'}</strong>
            </div>
          </div>

          {/* ========================================================================= */}
          {/* TAB 0: PLATFORM OVERVIEW */}
          {/* ========================================================================= */}
          {mainTab === 'OVERVIEW' && (
            <AdminOverviewSection
              stats={stats}
              stores={stores}
              orders={orders}
              config={platformConfig}
              payoutSummary={payoutOverview?.summary}
              onNavigateTab={(tab) => setMainTab(tab)}
            />
          )}

          {/* ========================================================================= */}
          {/* TAB 4: PLATFORM ORDERS */}
          {/* ========================================================================= */}
          {mainTab === 'ORDERS' && (
            <AdminOrdersSection
              orders={orders}
              onUpdateStatus={async (id, st) => {
                const res = await updateOrderStatus(id, st);
                if (res.success) {
                  void commerceApi.getAdminPayouts().then((p) => {
                    if (p.success && p.data) setPayoutOverview(p.data);
                  });
                }
                return res;
              }}
              onAdminRefund={async (id) => {
                const res = await adminCompleteRefund(id);
                if (res.success) {
                  void commerceApi.getAdminPayouts().then((p) => {
                    if (p.success && p.data) setPayoutOverview(p.data);
                  });
                }
                return res;
              }}
              onAdminRetryAutoRefund={async (id) => {
                const res = await commerceApi.adminRetryAutoRefund(id);
                if (res.success && res.data) {
                  void refreshOrders();
                  void commerceApi.getAdminPayouts().then((p) => {
                    if (p.success && p.data) setPayoutOverview(p.data);
                  });
                  return {
                    success: true,
                    pending: Boolean(res.data.autoRefund?.pending),
                  };
                }
                return {
                  success: false,
                  error: res.error?.message,
                };
              }}
              onToast={showToast}
            />
          )}

          {/* ========================================================================= */}
          {/* TAB 4B: ADMIN PAYPAL PAYOUTS & ESCROW DISBURSEMENT */}
          {/* ========================================================================= */}
          {mainTab === 'PAYOUTS' && (
            <div className="space-y-5">
              {/* 4 KPI Summary Cards */}
              <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
                <div className="bg-white rounded-2xl border border-amber-200 p-4 shadow-2xs min-w-0 overflow-hidden">
                  <p className="text-[11px] font-bold uppercase text-slate-400">{t('adminPortalW3.payoutKpiHold')}</p>
                  <p className="text-xl font-black text-amber-700 mt-1.5 font-mono tabular-nums break-words">
                    {(payoutOverview?.summary?.totalEscrowHoldVnd || 0).toLocaleString('vi-VN')} ₫
                  </p>
                  <p className="text-[11px] text-slate-500 mt-1">{t('adminPortalW3.payoutKpiHoldSub', { days: payoutOverview?.policy?.holdDays ?? 0 })}</p>
                </div>
                <div className="bg-white rounded-2xl border border-emerald-200 p-4 shadow-2xs min-w-0 overflow-hidden">
                  <p className="text-[11px] font-bold uppercase text-slate-400">{t('adminPortalW3.payoutKpiReady')}</p>
                  <p className="text-xl font-black text-emerald-700 mt-1.5 font-mono tabular-nums break-words">
                    {(payoutOverview?.summary?.totalReadyDisburseVnd || 0).toLocaleString('vi-VN')} ₫
                  </p>
                  <p className="text-[11px] text-emerald-700 mt-1">{t('adminPortalW3.payoutKpiReadySub')}</p>
                </div>
                <div className="bg-white rounded-2xl border border-indigo-200 p-4 shadow-2xs min-w-0 overflow-hidden">
                  <p className="text-[11px] font-bold uppercase text-slate-400">
                    {t('adminPortalW3.payoutKpiCommission', { rate: Math.round((payoutOverview?.policy?.platformFeeRate ?? 0.05) * 100) })}
                  </p>
                  <p className="text-xl font-black text-indigo-700 mt-1.5 font-mono tabular-nums break-words">
                    {(payoutOverview?.summary?.totalPlatformCommissionVnd || 0).toLocaleString('vi-VN')} ₫
                  </p>
                  <p className="text-[11px] text-slate-500 mt-1">
                    {t('adminPortalW3.payoutKpiCommissionSub')}
                    {(payoutOverview?.summary?.totalPayPalFeeVnd || 0) > 0 && (
                      <span className="block font-mono text-[10px] text-rose-600 mt-0.5">
                        {locale === 'vi' ? 'Phí cổng PayPal: ' : 'PayPal gateway fee: '}
                        -{(payoutOverview?.summary?.totalPayPalFeeVnd || 0).toLocaleString('vi-VN')} ₫
                      </span>
                    )}
                  </p>
                </div>
                <div className="bg-white rounded-2xl border border-blue-200 p-4 shadow-2xs min-w-0 overflow-hidden">
                  <p className="text-[11px] font-bold uppercase text-slate-400">{t('adminPortalW3.payoutKpiPaid')}</p>
                  <p className="text-xl font-black text-blue-700 mt-1.5 font-mono tabular-nums break-words">
                    {(payoutOverview?.summary?.totalPaidOutVnd || 0).toLocaleString('vi-VN')} ₫
                  </p>
                  <p className="text-[11px] text-slate-500 mt-1">{t('adminPortalW3.payoutKpiPaidSub')}</p>
                  {(payoutOverview?.summary?.totalProcessingVnd || 0) > 0 && (
                    <p className="text-[10.5px] font-mono font-bold text-amber-700 mt-1">
                      {locale === 'vi' ? 'Đang chuyển PayPal: ' : 'Processing via PayPal: '}
                      {(payoutOverview?.summary?.totalProcessingVnd || 0).toLocaleString('vi-VN')} ₫
                    </p>
                  )}
                </div>
              </div>

              {/* Escrow Policy & Bulk Disburse Action */}
              <div className="p-4 rounded-2xl bg-[#14171C] text-white flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div className="space-y-1">
                  <div className="text-xs font-black text-amber-300">
                    {t('adminPortalW3.payoutPolicyHeadline', {
                      rate: (payoutOverview?.policy?.vndRate ?? 25400).toLocaleString('vi-VN'),
                      fee: Math.round((payoutOverview?.policy?.platformFeeRate ?? 0.05) * 100),
                    })}
                  </div>
                  <p className="text-[11px] text-slate-300 max-w-3xl">
                    {t('adminPortalW3.payoutPolicyDetails', { days: payoutOverview?.policy?.holdDays ?? 0 })}
                  </p>
                  <div className="mt-2 pt-2 border-t border-white/15 text-[11px] font-mono text-emerald-200/95">
                    {locale === 'vi'
                      ? `Công thức: Thực nhận Shop (Net) = Giá trị đơn (Gross) − Hoa hồng sàn (${Math.round((payoutOverview?.policy?.platformFeeRate ?? 0.05) * 100)}%) − Phí cổng PayPal (PayPal thu trực tiếp lúc thanh toán)`
                      : `Formula: Shop Net Payout = Order Gross − Platform Fee (${Math.round((payoutOverview?.policy?.platformFeeRate ?? 0.05) * 100)}%) − PayPal Gateway Fee (deducted by PayPal at capture)`}
                  </div>
                </div>
                <button
                  type="button"
                  disabled={disbursingPayouts || (payoutOverview?.summary?.totalReadyDisburseVnd || 0) <= 0}
                  onClick={() => requestDisburseConfirm()}
                  className="px-4 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-slate-950 font-black text-xs flex items-center gap-1.5 shrink-0 cursor-pointer"
                >
                  <Send size={14} />
                  <span>{disbursingPayouts ? t('adminPortalW3.disbursingBtn') : t('adminPortalW3.disburseAllBtn')}</span>
                </button>
              </div>

              {payoutBannerError && (
                <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-xs font-bold text-rose-800 flex items-center justify-between gap-2">
                  <span>{payoutBannerError}</span>
                  <button
                    type="button"
                    onClick={() => setPayoutBannerError(null)}
                    className="text-rose-500 hover:text-rose-800 cursor-pointer"
                  >
                    <X size={14} />
                  </button>
                </div>
              )}

              {/* Per-Shop Disbursement Table */}
              <div className="overflow-hidden rounded-2xl bg-white border border-slate-200/90 shadow-xs">
                <div className="px-5 py-3.5 border-b border-slate-100 flex items-center justify-between">
                  <h3 className="text-sm font-black text-slate-950">{t('adminPortalW3.payoutTableTitle')}</h3>
                  <span className="text-[11px] text-slate-500">{t('adminPortalW3.payoutTableHint')}</span>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 text-slate-500 uppercase tracking-wider text-[10px] border-b border-slate-200">
                      <tr>
                        <th className="py-3 px-4 font-bold">{t('adminPortalW3.colShop')}</th>
                        <th className="py-3 px-4 font-bold">{t('adminPortalW3.colPaypalWallet')}</th>
                        <th className="py-3 px-4 font-bold">{t('adminPortalW3.colEscrowHold')}</th>
                        <th className="py-3 px-4 font-bold">{t('adminPortalW3.colReadyDisburse')}</th>
                        <th className="py-3 px-4 font-bold">{t('adminPortalW3.colPaidOut')}</th>
                        <th className="py-3 px-4 font-bold">{t('adminPortalW3.colCommission')}</th>
                        <th className="py-3 px-4 font-bold text-right">{t('adminPortalW3.colAction')}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {!payoutOverview?.shops?.length ? (
                        <tr>
                          <td colSpan={7} className="py-8 text-center text-slate-500">
                            {t('adminPortalW3.noShopRevenueData')}
                          </td>
                        </tr>
                      ) : (
                        payoutOverview.shops.map((row) => (
                          <tr key={row.shop.id} className="hover:bg-slate-50/70">
                            <td className="py-3.5 px-4">
                              <div className="font-bold text-slate-950">{row.shop.shop_name}</div>
                              <div className="text-[10px] text-slate-500">{row.shop.status}</div>
                            </td>
                            <td className="py-3.5 px-4 font-mono text-[11px]">
                              {row.shop.paypal_payout_email ? (
                                <span className="px-2 py-0.5 rounded bg-blue-50 text-blue-800 border border-blue-200 font-bold">
                                  {row.shop.paypal_payout_email}
                                </span>
                              ) : (
                                <span className="px-2 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200 font-semibold">
                                  {t('adminPortalW3.paypalNotConfigured')}
                                </span>
                              )}
                            </td>
                            <td className="py-3.5 px-4 font-mono">
                              <div className="font-bold text-amber-700">{row.holdingNetVnd.toLocaleString('vi-VN')} ₫</div>
                              <div className="text-[10px] text-slate-500">{t('adminPortalW3.ordersCount', { count: row.holdingOrders.length })}</div>
                            </td>
                            <td className="py-3.5 px-4 font-mono">
                              <div className="font-black text-emerald-700">{row.readyNetVnd.toLocaleString('vi-VN')} ₫</div>
                              <div className="text-[10px] text-emerald-600">
                                ≈ ${row.readyNetUsd.toFixed(2)} USD ({t('adminPortalW3.ordersCount', { count: row.readyOrders.length })})
                              </div>
                            </td>
                            <td className="py-3.5 px-4 font-mono">
                              <div className="font-bold text-blue-700">{row.paidOutNetVnd.toLocaleString('vi-VN')} ₫</div>
                              <div className="text-[10px] text-slate-500">{t('adminPortalW3.ordersCount', { count: row.paidOutOrders.length })}</div>
                            </td>
                            <td className="py-3.5 px-4 font-mono">
                              <div className="text-indigo-700 font-bold">
                                {row.platformCommissionVnd.toLocaleString('vi-VN')} ₫
                              </div>
                              {(row.paypalFeeVnd || 0) > 0 && (
                                <div className="text-[10px] text-rose-600 font-semibold">
                                  PayPal: -{(row.paypalFeeVnd || 0).toLocaleString('vi-VN')} ₫
                                </div>
                              )}
                            </td>
                            <td className="py-3.5 px-4 text-right">
                              <button
                                type="button"
                                disabled={disbursingPayouts || row.readyOrders.length === 0 || !row.shop.paypal_payout_email}
                                onClick={() => requestDisburseConfirm([row.shop.id])}
                                className="px-3 py-1.5 rounded-lg bg-[#003087] hover:bg-[#002366] disabled:opacity-40 text-white text-[11px] font-bold cursor-pointer"
                              >
                                {t('adminPortalW3.disburseShopBtn')}
                              </button>
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Batch History */}
              <div className="overflow-hidden rounded-2xl bg-white border border-slate-200/90 shadow-xs">
                <div className="px-5 py-3.5 border-b border-slate-100">
                  <h3 className="text-sm font-black text-slate-950">
                    {t('adminPortalW3.payoutHistoryTitle', { count: payoutOverview?.payoutHistory?.length || 0 })}
                  </h3>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 text-slate-500 uppercase tracking-wider text-[10px] border-b border-slate-200">
                      <tr>
                        <th className="py-3 px-4">Batch / PayPal ID</th>
                        <th className="py-3 px-4">{t('adminPortalW3.colShopWallet')}</th>
                        <th className="py-3 px-4">{t('adminPortalW3.colNetAmount')}</th>
                        <th className="py-3 px-4">{t('adminPortalW3.colStatus')}</th>
                        <th className="py-3 px-4 text-right">{t('adminPortalW3.colSync')}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {!payoutOverview?.payoutHistory?.length ? (
                        <tr>
                          <td colSpan={5} className="py-6 text-center text-slate-500">
                            {t('adminPortalW3.noPayoutHistory')}
                          </td>
                        </tr>
                      ) : (
                        payoutOverview.payoutHistory.map((b) => {
                          const badgeCls =
                            b.status === 'SUCCESS'
                              ? 'bg-emerald-100 text-emerald-800'
                              : b.status === 'FAILED'
                                ? 'bg-rose-100 text-rose-800'
                                : 'bg-amber-100 text-amber-800';
                          return (
                            <tr key={b.id}>
                              <td className="py-3 px-4 font-mono">
                                <div className="font-bold text-slate-900">#{b.id}</div>
                                <div className="text-[10px] text-slate-500">{b.paypal_payout_batch_id || 'Pending ID'}</div>
                              </td>
                              <td className="py-3 px-4">
                                <div className="font-bold text-slate-800">{b.shop_name || b.shop_id}</div>
                                <div className="font-mono text-[11px] text-blue-700">{b.recipient_paypal_email}</div>
                                {b.status === 'FAILED' && b.note && (
                                  <div className="text-[11px] text-rose-700 font-semibold mt-1">
                                    {t('adminPortalW3.paypalErrorPrefix', 'Lỗi PayPal:')} {b.note}
                                  </div>
                                )}
                              </td>
                              <td className="py-3 px-4 font-mono">
                                <div className="font-black text-emerald-700">{Number(b.net_payout_vnd || 0).toLocaleString('vi-VN')} ₫</div>
                                <div className="text-[10px] text-slate-500">${Number(b.net_payout_usd || 0).toFixed(2)} USD</div>
                              </td>
                              <td className="py-3 px-4">
                                <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${badgeCls}`}>
                                  {b.status}
                                </span>
                              </td>
                              <td className="py-3 px-4 text-right space-x-1.5">
                                {b.status === 'PROCESSING' && !b.paypal_payout_batch_id ? (
                                  <button
                                    type="button"
                                    disabled={syncingBatchId === b.id}
                                    onClick={() => handleRecoverStuckPayout(b)}
                                    className="px-2.5 py-1 rounded-lg bg-amber-100 hover:bg-amber-200 text-amber-900 text-[11px] font-bold cursor-pointer"
                                  >
                                    {syncingBatchId === b.id ? t('adminPortalW3.checkingBtn') : 'Gỡ kẹt Timeout'}
                                  </button>
                                ) : (
                                  <button
                                    type="button"
                                    disabled={syncingBatchId === b.id}
                                    onClick={() => void handleSyncBatchStatus(b.id)}
                                    className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-bold cursor-pointer"
                                  >
                                    {syncingBatchId === b.id ? t('adminPortalW3.checkingBtn') : t('adminPortalW3.syncPaypalBtn')}
                                  </button>
                                )}
                              </td>
                          </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* ========================================================================= */}
          {/* TAB 5: CATALOG MODERATION */}
          {/* ========================================================================= */}
          {mainTab === 'CATALOG' && (
            <AdminCatalogSection
              config={platformConfig}
              onSaveConfig={handleSavePlatformConfig}
              onToast={showToast}
            />
          )}

          {/* ========================================================================= */}
          {/* TAB 6: CMS BANNER & VOUCHERS */}
          {/* ========================================================================= */}
          {mainTab === 'CMS' && (
            <AdminCmsSection
              config={platformConfig}
              onSaveConfig={handleSavePlatformConfig}
              onToast={showToast}
            />
          )}

          {/* ========================================================================= */}
          {/* TAB 7: SYSTEM SETTINGS (COMMERCE RULES, PAYMENT, SECURITY, MAINTENANCE) */}
          {/* ========================================================================= */}
          {mainTab === 'SETTINGS' && (
            <AdminSettingsTab
              config={platformConfig}
              onSaveConfig={handleSavePlatformConfig}
              onToast={showToast}
              onSignedOutAll={handleAdminSignOut}
            />
          )}

        {/* ========================================================================= */}
        {/* TAB 1: STORES MANAGEMENT */}
        {/* ========================================================================= */}
        {mainTab === 'STORES' && (
          <div className="space-y-4">
            {/* Store Filter & Search Bar */}
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 p-4 rounded-2xl bg-white border border-slate-200/90 shadow-xs">
              {/* Filter Pills */}
              <div className="flex flex-wrap items-center gap-2">
                {[
                  { key: 'ALL', label: t('adminPortalW3.storeFilterAll'), count: stores.length },
                  { key: 'PENDING', label: t('adminPortalW3.storeFilterPending'), count: stores.filter((s) => s.status === 'PENDING').length },
                  { key: 'APPROVED', label: t('adminPortalW3.storeFilterApproved'), count: stores.filter((s) => s.status === 'APPROVED').length },
                  { key: 'REJECTED', label: t('adminPortalW3.storeFilterRejected'), count: stores.filter((s) => s.status === 'REJECTED').length },
                ].map((item) => (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => setStoreFilterTab(item.key as StoreFilterTab)}
                    className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer border ${
                      storeFilterTab === item.key
                        ? 'bg-[#14171C] text-white border-[#14171C] shadow-xs'
                        : 'bg-[#F7F7F5] hover:bg-slate-100 text-slate-700 border-slate-200'
                    }`}
                  >
                    <span>{item.label}</span>
                    <span
                      className={`px-2 py-0.5 rounded-md text-[11px] font-mono font-bold ${
                        storeFilterTab === item.key
                          ? 'bg-amber-400 text-[#14171C]'
                          : 'bg-white text-slate-600 border border-slate-200'
                      }`}
                    >
                      {item.count}
                    </span>
                  </button>
                ))}
              </div>

              {/* Search Box */}
              <div className="relative w-full md:w-80">
                <Search size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={storeSearch}
                  onChange={(e) => setStoreSearch(e.target.value)}
                  placeholder={t('adminPortalW3.storeSearchPlaceholder')}
                  className="w-full bg-[#F7F7F5] border border-slate-200 rounded-xl pl-10 pr-4 py-2 text-xs text-slate-900 placeholder-slate-400 focus:bg-white focus:outline-none focus:border-blue-500 transition"
                />
                {storeSearch && (
                  <button
                    onClick={() => setStoreSearch('')}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-800 text-xs"
                  >
                    ×
                  </button>
                )}
              </div>
            </div>

            {/* Stores Table */}
            <div className="overflow-hidden rounded-2xl bg-white border border-slate-200/90 shadow-xs">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 text-slate-500 uppercase tracking-wider text-[11px] border-b border-slate-200">
                    <tr>
                      <th className="py-3.5 px-4 font-bold">{t('adminPortalW3.colStoreBrand')}</th>
                      <th className="py-3.5 px-4 font-bold">{t('adminPortalW3.colStoreOwner')}</th>
                      <th className="py-3.5 px-4 font-bold">{t('adminPortalW3.colStoreContact')}</th>
                      <th className="py-3.5 px-4 font-bold">{t('adminPortalW3.colStorePaypal')}</th>
                      <th className="py-3.5 px-4 font-bold">{t('adminPortalW3.colStatus')}</th>
                      <th className="py-3.5 px-4 font-bold text-right">{t('adminPortalW3.colApprovalActions')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredStores.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="py-12 text-center text-slate-500">
                          <StoreIcon size={32} className="mx-auto text-slate-300 mb-2" />
                          <p className="text-sm font-semibold text-slate-700">{t('adminPortalW3.noMatchingStores')}</p>
                          <p className="text-xs text-slate-400 mt-1">{t('adminPortalW3.storesRealtimeNote')}</p>
                        </td>
                      </tr>
                    ) : (
                      filteredStores.map((store) => {
                        const isPending = store.status === 'PENDING';
                        const isApproved = store.status === 'APPROVED';
                        const isRejected = store.status === 'REJECTED';
                        const isBusy = actionLoadingId === store.id;

                        return (
                          <tr
                            key={store.id}
                            className="hover:bg-slate-50/80 transition duration-150 group"
                          >
                            {/* Brand Name */}
                            <td className="py-4 px-4">
                              <div className="flex items-center gap-3">
                                <div className="w-9 h-9 rounded-xl bg-amber-50 border border-amber-200 flex items-center justify-center text-[#9A6E24] font-bold text-sm shrink-0">
                                  {store.shop_name?.charAt(0).toUpperCase() || 'S'}
                                </div>
                                <div>
                                  <div className="font-bold text-[#14161A] group-hover:text-blue-600 transition text-sm">
                                    {store.shop_name}
                                  </div>
                                  <div className="text-[10px] font-mono text-slate-400 mt-0.5">
                                    ID: {store.id.substring(0, 13)}...
                                  </div>
                                </div>
                              </div>
                            </td>

                            {/* Owner details */}
                            <td className="py-4 px-4">
                              <div className="text-[#14161A] font-semibold">{store.owner_name || t('adminPortalW3.applicantFallback')}</div>
                              <div className="text-[11px] font-mono text-slate-500">{store.owner_email || '—'}</div>
                              {store.owner_role && (
                                <span className="inline-block mt-1 px-1.5 py-0.5 rounded text-[9px] font-mono font-bold bg-slate-100 text-slate-600 border border-slate-200">
                                  ROLE: {store.owner_role}
                                </span>
                              )}
                            </td>

                            {/* Phone & Address */}
                            <td className="py-4 px-4 text-slate-700">
                              <div className="flex items-center gap-1.5 text-slate-800 font-medium">
                                <Phone size={12} className="text-blue-600 shrink-0" />
                                <span className="font-mono text-xs">{store.phone_number}</span>
                              </div>
                              <div className="flex items-start gap-1.5 text-[11px] text-slate-500 mt-1 max-w-xs">
                                <MapPin size={12} className="text-slate-400 shrink-0 mt-0.5" />
                                <span>{store.shop_address}</span>
                              </div>
                            </td>

                            {/* PayPal Payout Account */}
                            <td className="py-4 px-4 text-slate-700">
                              <div className="flex flex-col gap-1.5">
                                {store.paypal_payout_email ? (
                                  <span className="px-2 py-0.5 rounded-lg bg-blue-50 border border-blue-200 text-[11px] font-mono font-bold text-blue-800 w-fit">
                                    PayPal: {store.paypal_payout_email}
                                  </span>
                                ) : (
                                  <span className="px-2 py-0.5 rounded-lg bg-amber-50 border border-amber-200 text-[10px] font-semibold text-amber-800 w-fit">
                                    {t('adminPortalW3.paypalNotLinked')}
                                  </span>
                                )}
                                {store.tagline && (
                                  <span className="text-[10px] text-slate-500 line-clamp-1">{store.tagline}</span>
                                )}
                              </div>
                            </td>

                            {/* Status */}
                            <td className="py-4 px-4">
                              {isPending && (
                                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold bg-amber-50 text-amber-800 border border-amber-200 whitespace-nowrap">
                                  <Clock size={12} />
                                  <span>{t('adminPortalW3.storeFilterPending')}</span>
                                </span>
                              )}
                              {isApproved && (
                                <div>
                                  <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold bg-emerald-50 text-emerald-700 border border-emerald-200 whitespace-nowrap">
                                    <CheckCircle2 size={12} />
                                    <span>{t('adminPortalW3.storeFilterApproved')}</span>
                                  </span>
                                  {store.approved_at && (
                                    <div className="text-[10px] text-slate-400 font-mono mt-1">
                                      {new Date(store.approved_at).toLocaleDateString('vi-VN')}
                                    </div>
                                  )}
                                </div>
                              )}
                              {isRejected && (
                                <div>
                                  <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold bg-rose-50 text-rose-700 border border-rose-200 whitespace-nowrap">
                                    <XCircle size={12} />
                                    <span>{t('adminPortalW3.storeFilterRejected')}</span>
                                  </span>
                                  {store.rejection_reason && (
                                    <p className="text-[10px] text-rose-600 mt-1 max-w-[160px] line-clamp-2" title={store.rejection_reason}>
                                      {t('adminPortalW3.reasonPrefix')} {store.rejection_reason}
                                    </p>
                                  )}
                                </div>
                              )}
                              {store.status === 'SUSPENDED' && (
                                <div>
                                  <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold bg-slate-200 text-slate-800 border border-slate-300 whitespace-nowrap">
                                    <span>{t('adminPortalW3.storeSuspended')}</span>
                                  </span>
                                  {store.rejection_reason && (
                                    <p className="text-[10px] text-rose-600 mt-1 max-w-[160px] line-clamp-2" title={store.rejection_reason}>
                                      {t('adminPortalW3.reasonPrefix')} {store.rejection_reason}
                                    </p>
                                  )}
                                </div>
                              )}
                            </td>

                            {/* Actions */}
                            <td className="py-4 px-4 text-right whitespace-nowrap">
                              {isPending && (
                                <div className="inline-flex items-center gap-2">
                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={() => handleApproveStore(store)}
                                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs transition cursor-pointer shadow-2xs disabled:opacity-50 whitespace-nowrap"
                                  >
                                    <Check size={13} />
                                    <span>{t('adminPortalW3.approveBtn')}</span>
                                  </button>
                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={() => {
                                      setRejectingStore(store);
                                      setRejectionReason('');
                                    }}
                                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 font-bold text-xs transition cursor-pointer disabled:opacity-50 whitespace-nowrap"
                                  >
                                    <X size={13} />
                                    <span>{t('adminPortalW3.rejectBtn')}</span>
                                  </button>
                                </div>
                              )}

                              {isApproved && (
                                <div className="inline-flex items-center gap-2 justify-end">
                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={() => handleToggleMall(store)}
                                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold border transition cursor-pointer disabled:opacity-50 whitespace-nowrap ${
                                      store.is_mall
                                        ? 'bg-rose-600 text-white border-rose-600 hover:bg-rose-700'
                                        : 'bg-white text-slate-700 border-slate-300 hover:border-rose-400 hover:text-rose-700'
                                    }`}
                                    title={t('adminPortalW3.toggleMallTooltip')}
                                  >
                                    <span>{store.is_mall ? '✓ FitVision Mall' : t('adminPortalW3.grantMallBtn')}</span>
                                  </button>
                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={() => handleSuspendStore(store)}
                                    className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-rose-50 border border-slate-300 hover:border-rose-300 text-slate-700 hover:text-rose-700 text-[11px] font-bold cursor-pointer"
                                  >
                                    {t('adminPortalW3.suspendBtn')}
                                  </button>
                                </div>
                              )}

                              {(isRejected || store.status === 'SUSPENDED') && (
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => handleApproveStore(store)}
                                  className="text-[11px] font-bold text-blue-600 hover:underline cursor-pointer whitespace-nowrap"
                                >
                                  {store.status === 'SUSPENDED' ? t('adminPortalW3.reactivateBtn') : t('adminPortalW3.reReviewBtn')}
                                </button>
                              )}
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            {/* FitVision Mall Applications & Shop Tier Governance Panel */}
            <div className="rounded-2xl bg-white border border-slate-200/90 shadow-xs overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-black text-slate-950 flex items-center gap-2">
                    <span className="px-1.5 py-0.5 rounded bg-rose-600 text-white text-[9px] font-black uppercase">MALL</span>
                    <span>Thẩm Định Hồ Sơ FitVision Mall & Phân Hạng Gian Hàng</span>
                  </h3>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    Shop Thường tự động lên Shop Yêu Thích theo chỉ số thực (≥ 5 đơn hoàn thành, ≥ 4.7★, ≥ 3 đánh giá, phản hồi ≥ 80%, hoàn hàng ≤ 10%). FitVision Mall yêu cầu thẩm định hồ sơ pháp lý.
                  </p>
                </div>
                {mallApplications.filter((m) => m.mall_application_status === 'PENDING_MALL').length > 0 && (
                  <span className="px-2.5 py-1 rounded-full bg-amber-100 text-amber-900 border border-amber-300 text-[11px] font-black">
                    {mallApplications.filter((m) => m.mall_application_status === 'PENDING_MALL').length} hồ sơ Mall chờ duyệt
                  </span>
                )}
              </div>

              <div className="divide-y divide-slate-100">
                {mallApplications.length === 0 ? (
                  <div className="p-6 text-center text-xs text-slate-400">
                    Chưa có gian hàng đang hoạt động nào để xét hạng.
                  </div>
                ) : (
                  mallApplications.map((m) => {
                    const isMallPending = m.mall_application_status === 'PENDING_MALL';
                    const isBusyMall = mallActionShopId === m.id;
                    return (
                      <div key={m.id} className="p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3 hover:bg-slate-50/70">
                        <div className="space-y-1 min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-xs font-black text-slate-950">{m.shop_name}</span>
                            {m.reputation.tier === 'MALL' ? (
                              <span className="px-2 py-0.5 rounded-full bg-rose-600 text-white text-[9.5px] font-black uppercase">MALL</span>
                            ) : m.reputation.tier === 'PREFERRED' ? (
                              <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-900 border border-amber-300 text-[9.5px] font-black">★ Yêu Thích</span>
                            ) : (
                              <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 border border-slate-200 text-[9.5px] font-bold">Shop Thường</span>
                            )}
                            {isMallPending && (
                              <span className="px-2 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-300 text-[9.5px] font-black">
                                ⏳ Chờ duyệt Mall
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] text-slate-600 flex flex-wrap gap-x-3 gap-y-0.5 font-mono">
                            <span>Đơn xong: <b>{m.reputation.completedOrdersCount ?? 0}</b></span>
                            <span>Sao: <b>{m.reputation.ratingAvg.toFixed(1)}★ ({m.reputation.ratingCount})</b></span>
                            <span>Phản hồi: <b>{m.reputation.responseRate}%</b></span>
                            <span>Hoàn hàng: <b>{m.reputation.issueRatePct ?? 0}%</b></span>
                            <span>Hạn mức SP: <b>{m.reputation.productQuota ?? 50}</b></span>
                          </div>
                          {(m.mall_business_name || m.mall_tax_code || m.mall_license_url) && (
                            <div className="text-[11px] text-slate-700 bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1.5 inline-flex flex-wrap items-center gap-x-3 gap-y-1 mt-1">
                              {m.mall_business_name && <span>DN: <b>{m.mall_business_name}</b></span>}
                              {m.mall_tax_code && <span className="font-mono">MST: <b>{m.mall_tax_code}</b></span>}
                              {m.mall_license_url && (
                                m.mall_license_url.startsWith('data:image/') ? (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setPreviewLicenseModal({
                                        shopName: m.shop_name,
                                        url: m.mall_license_url || '',
                                      })
                                    }
                                    className="text-blue-700 hover:underline font-bold cursor-pointer bg-transparent"
                                  >
                                    {locale === 'en' ? 'View Business License' : 'Xem ảnh chứng từ GPKD'}
                                  </button>
                                ) : (
                                  <a
                                    href={m.mall_license_url}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="text-blue-700 hover:underline font-bold"
                                  >
                                    {locale === 'en' ? 'Open Business License ↗' : 'Xem chứng từ GPKD ↗'}
                                  </a>
                                )
                              )}
                            </div>
                          )}
                          {m.mall_application_status === 'REJECTED' && m.mall_rejection_reason && (
                            <p className="text-[11px] text-rose-700">Lý do từ chối/thu hồi: {m.mall_rejection_reason}</p>
                          )}
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          {isMallPending && (
                            <>
                              <button
                                type="button"
                                disabled={isBusyMall}
                                onClick={() => void handleReviewMallApplication(m, 'APPROVE')}
                                className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold cursor-pointer disabled:opacity-50"
                              >
                                ✓ Duyệt lên Mall
                              </button>
                              <button
                                type="button"
                                disabled={isBusyMall}
                                onClick={() => void handleReviewMallApplication(m, 'REJECT')}
                                className="px-3 py-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 text-[11px] font-bold cursor-pointer disabled:opacity-50"
                              >
                                Từ chối
                              </button>
                            </>
                          )}
                          {m.is_mall && (
                            <button
                              type="button"
                              disabled={isBusyMall}
                              onClick={() => void handleReviewMallApplication(m, 'REVOKE')}
                              className="px-3 py-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 text-[11px] font-bold cursor-pointer disabled:opacity-50"
                            >
                              Thu hồi nhãn Mall
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          </div>
        )}

        {/* ========================================================================= */}
        {/* TAB 2: USER MANAGEMENT */}
        {/* ========================================================================= */}
        {mainTab === 'USERS' && (
          <div className="space-y-4">
            {/* User Filter & Search */}
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 p-4 rounded-2xl bg-white border border-slate-200/90 shadow-xs">
              <div className="flex flex-wrap items-center gap-2">
                {[
                  { key: 'ALL', label: t('adminPortalW3.userFilterAll'), count: users.length },
                  { key: 'ADMIN', label: t('adminPortalW3.userFilterAdmin'), count: users.filter((u) => u.role === 'ADMIN').length },
                  { key: 'SHOP_OWNER', label: t('adminPortalW3.userFilterShop'), count: users.filter((u) => u.role === 'SHOP_OWNER').length },
                  { key: 'USER', label: t('adminPortalW3.userFilterCustomer'), count: users.filter((u) => u.role === 'USER').length },
                ].map((item) => (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => setUserFilterRole(item.key as UserFilterRole)}
                    className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer border ${
                      userFilterRole === item.key
                        ? 'bg-[#14171C] text-white border-[#14171C] shadow-xs'
                        : 'bg-[#F7F7F5] hover:bg-slate-100 text-slate-700 border-slate-200'
                    }`}
                  >
                    <span>{item.label}</span>
                    <span
                      className={`px-2 py-0.5 rounded-md text-[11px] font-mono font-bold ${
                        userFilterRole === item.key
                          ? 'bg-blue-600 text-white'
                          : 'bg-white text-slate-600 border border-slate-200'
                      }`}
                    >
                      {item.count}
                    </span>
                  </button>
                ))}
              </div>

              {/* User search input */}
              <div className="relative w-full md:w-80">
                <Search size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={userSearch}
                  onChange={(e) => setUserSearch(e.target.value)}
                  placeholder={t('adminPortalW3.userSearchPlaceholder')}
                  className="w-full bg-[#F7F7F5] border border-slate-200 rounded-xl pl-10 pr-4 py-2 text-xs text-slate-900 placeholder-slate-400 focus:bg-white focus:outline-none focus:border-blue-500 transition"
                />
              </div>
            </div>

            {/* Users Table */}
            <div className="overflow-hidden rounded-2xl bg-white border border-slate-200/90 shadow-xs">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 text-slate-500 uppercase tracking-wider text-[11px] border-b border-slate-200">
                    <tr>
                      <th className="py-3.5 px-4 font-bold">{t('adminPortalW3.colAccountEmail')}</th>
                      <th className="py-3.5 px-4 font-bold">{t('adminPortalW3.colFullName')}</th>
                      <th className="py-3.5 px-4 font-bold">{t('adminPortalW3.colRbacRole')}</th>
                      <th className="py-3.5 px-4 font-bold">{t('adminPortalW3.colStatus')}</th>
                      <th className="py-3.5 px-4 font-bold">{t('adminPortalW3.colCreatedAt')}</th>
                      <th className="py-3.5 px-4 font-bold text-right">{t('adminPortalW3.colManageActions')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredUsers.map((user) => {
                      const isSuperAdmin = isSuperAdminEmail(user.email);
                      const isProtectedAccount = isProtectedAdminUser(user);
                      const isLocked = user.status === 'LOCKED' || user.status === 'BANNED';
                      const isBusy = actionLoadingId === user.id;

                      return (
                        <tr key={user.id} className="hover:bg-slate-50/80 transition duration-150">
                          {/* Email & Initial */}
                          <td className="py-4 px-4">
                            <div className="flex items-center gap-3">
                              <div
                                className={`w-8 h-8 rounded-full flex items-center justify-center font-bold text-xs shrink-0 ${
                                  user.role === 'ADMIN'
                                    ? 'bg-blue-600 text-white'
                                    : user.role === 'SHOP_OWNER'
                                    ? 'bg-amber-100 text-[#9A6E24] border border-amber-300'
                                    : 'bg-slate-100 text-slate-700 border border-slate-200'
                                }`}
                              >
                                {(user.full_name || user.email).charAt(0).toUpperCase()}
                              </div>
                              <div>
                                <div className="font-mono text-xs font-bold text-[#14161A] flex items-center gap-1.5">
                                  <span>{user.email}</span>
                                  {isSuperAdmin && (
                                    <span className="px-1.5 py-0.5 rounded text-[9px] font-bold bg-amber-50 text-[#9A6E24] border border-amber-300">
                                      SUPER ADMIN
                                    </span>
                                  )}
                                </div>
                                <div className="text-[10px] text-slate-400 font-mono mt-0.5">
                                  UUID: {user.id.substring(0, 8)}...
                                </div>
                              </div>
                            </div>
                          </td>

                          {/* Full Name */}
                          <td className="py-4 px-4 font-semibold text-slate-800">
                            {user.full_name || t('adminPortalW3.notUpdated')}
                          </td>

                          {/* Role Badge */}
                          <td className="py-4 px-4">
                            {user.role === 'ADMIN' ? (
                              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-bold bg-blue-50 text-blue-700 border border-blue-200 whitespace-nowrap">
                                <Shield size={12} />
                                <span>ADMINISTRATOR</span>
                              </span>
                            ) : user.role === 'SHOP_OWNER' ? (
                              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-bold bg-amber-50 text-[#9A6E24] border border-amber-200 whitespace-nowrap">
                                <StoreIcon size={12} />
                                <span>SHOP_OWNER</span>
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold bg-slate-100 text-slate-700 border border-slate-200 whitespace-nowrap">
                                <Users size={12} />
                                <span>CUSTOMER_USER</span>
                              </span>
                            )}
                          </td>

                          {/* Status */}
                          <td className="py-4 px-4">
                            {user.status === 'ACTIVE' ? (
                              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-bold bg-emerald-50 text-emerald-700 border border-emerald-200 whitespace-nowrap">
                                <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                                <span>{t('adminPortalW3.userActive')}</span>
                              </span>
                            ) : user.status === 'PENDING_VERIFY' ? (
                              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-bold bg-amber-50 text-amber-800 border border-amber-200 whitespace-nowrap">
                                <span className="h-1.5 w-1.5 rounded-full bg-amber-500" />
                                <span>{t('adminPortalW3.userPendingVerify')}</span>
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-bold bg-rose-50 text-rose-700 border border-rose-200 whitespace-nowrap">
                                <Lock size={11} />
                                <span>{t('adminPortalW3.userLocked')}</span>
                              </span>
                            )}
                          </td>

                          {/* Created at */}
                          <td className="py-4 px-4 font-mono text-[11px] text-slate-500 whitespace-nowrap">
                            {new Date(user.created_at).toLocaleString('vi-VN')}
                          </td>

                          {/* Actions */}
                          <td className="py-4 px-4 text-right whitespace-nowrap">
                            {!isProtectedAccount ? (
                              <div className="inline-flex items-center gap-2">
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => handleToggleUserStatus(user)}
                                  className={`p-1.5 rounded-lg border text-xs transition cursor-pointer disabled:opacity-50 ${
                                    isLocked
                                      ? 'bg-emerald-50 border-emerald-200 text-emerald-700 hover:bg-emerald-100'
                                      : 'bg-rose-50 border-rose-200 text-rose-700 hover:bg-rose-100'
                                  }`}
                                  title={isLocked ? t('adminPortalW3.unlockAccountTitle') : t('adminPortalW3.lockAccountTitle')}
                                >
                                  {isLocked ? <Unlock size={14} /> : <Lock size={14} />}
                                </button>

                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => setDeleteUserTarget(user)}
                                  className="p-1.5 rounded-lg border bg-white border-rose-200 text-rose-600 hover:bg-rose-600 hover:text-white text-xs transition cursor-pointer disabled:opacity-50"
                                  title={locale === 'vi' ? 'Xóa vĩnh viễn tài khoản' : 'Delete user permanently'}
                                >
                                  <Trash2 size={14} />
                                </button>

                                {user.role === 'USER' ? (
                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={() => openProvisionShopModal(user)}
                                    className="px-2.5 py-1.5 rounded-lg bg-[#14171C] hover:bg-blue-600 text-white text-[11px] font-bold transition cursor-pointer disabled:opacity-50"
                                  >
                                    {t('adminPortalW3.provisionShopBtn')}
                                  </button>
                                ) : user.role === 'SHOP_OWNER' ? (
                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={() => handleChangeUserRole(user, 'USER')}
                                    className="px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 border border-slate-200 text-slate-700 text-[11px] font-semibold transition cursor-pointer disabled:opacity-50"
                                  >
                                    {t('adminPortalW3.revokeShopBtn')}
                                  </button>
                                ) : null}
                              </div>
                            ) : (
                              <span className="text-[11px] text-[#9A6E24] font-mono font-bold">
                                {t('adminPortalW3.superAdminProtected')}
                              </span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* ========================================================================= */}
        {/* TAB 3: AUDIT LOGS */}
        {/* ========================================================================= */}
        {mainTab === 'AUDIT' && (
          <div className="space-y-4">
            <div className="p-4 rounded-2xl bg-white border border-slate-200/90 shadow-xs flex items-center justify-between gap-4">
              <div>
                <h3 className="font-extrabold text-[#14161A] text-sm">{t('adminPortalW3.auditHeaderTitle')}</h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  {t('adminPortalW3.auditHeaderSub')}
                </p>
              </div>
              <button
                type="button"
                onClick={() => fetchLiveData(false)}
                className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#F7F7F5] hover:bg-slate-100 border border-slate-200 text-xs font-bold text-slate-700 cursor-pointer shrink-0"
              >
                <RefreshCw size={13} />
                <span>{t('adminPortalW3.updateBtn')}</span>
              </button>
            </div>

            <div className="overflow-hidden rounded-2xl bg-white border border-slate-200/90 shadow-xs">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 text-slate-500 uppercase tracking-wider text-[11px] border-b border-slate-200">
                    <tr>
                      <th className="py-3.5 px-4 font-bold">{t('adminPortalW3.colLogId')}</th>
                      <th className="py-3.5 px-4 font-bold">{t('adminPortalW3.colLogAction')}</th>
                      <th className="py-3.5 px-4 font-bold">{t('adminPortalW3.colLogActor')}</th>
                      <th className="py-3.5 px-4 font-bold">{t('adminPortalW3.colLogLatency')}</th>
                      <th className="py-3.5 px-4 font-bold">{t('adminPortalW3.colLogIpHash')}</th>
                      <th className="py-3.5 px-4 font-bold">{t('adminPortalW3.colLogTimestamp')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 font-mono">
                    {auditLogs.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="py-10 text-center text-slate-500 font-sans">
                          {t('adminPortalW3.noAuditLogs')}
                        </td>
                      </tr>
                    ) : (
                      auditLogs.map((log) => (
                        <tr key={log.id} className="hover:bg-slate-50/70 transition">
                          <td className="py-3 px-4 text-slate-500 font-bold">#{log.id}</td>
                          <td className="py-3 px-4">
                            <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-blue-50 text-blue-700 border border-blue-200">
                              {log.action_type}
                            </span>
                          </td>
                          <td className="py-3 px-4 text-[#14161A] font-semibold font-sans">
                            {log.user_email || log.user_id ? `${log.user_email || log.user_id}` : 'System / Background'}
                          </td>
                          <td className="py-3 px-4 text-slate-600">
                            {log.execution_time_ms} ms
                          </td>
                          <td className="py-3 px-4 text-[11px] text-slate-500">
                            {log.ip_address_hash || 'local'}
                          </td>
                          <td className="py-3 px-4 text-slate-500 text-[11px]">
                            {new Date(log.created_at).toLocaleString('vi-VN')}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* Modal: Provision Shop Account for Existing User */}
        {provisioningUser && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/55 backdrop-blur-xs">
            <div className="w-full max-w-lg rounded-2xl bg-white border border-slate-200 p-6 shadow-2xl relative max-h-[90vh] overflow-y-auto">
              <button
                type="button"
                onClick={() => setProvisioningUser(null)}
                className="absolute top-4 right-4 text-slate-400 hover:text-slate-800 cursor-pointer"
              >
                <X size={18} />
              </button>

              <div className="flex items-center gap-3 mb-4">
                <div className="p-2.5 rounded-xl bg-amber-50 text-amber-700 border border-amber-200">
                  <StoreIcon size={20} />
                </div>
                <div>
                  <h3 className="text-base font-black text-[#14161A]">{t('adminPortalW3.provModalTitle')}</h3>
                  <p className="text-xs text-slate-500">
                    {t('adminPortalW3.provFromUser')} <strong className="text-slate-800">{provisioningUser.full_name}</strong> ({provisioningUser.email})
                  </p>
                </div>
              </div>

              <form onSubmit={handleConfirmProvisionShop} className="space-y-3.5 text-xs">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setProvMode('SEPARATE_ACCOUNT')}
                    className={`p-3 rounded-xl border text-left cursor-pointer ${
                      provMode === 'SEPARATE_ACCOUNT'
                        ? 'border-blue-600 bg-blue-50/70 ring-2 ring-blue-600/15'
                        : 'border-slate-200 bg-white'
                    }`}
                  >
                    <div className="font-black text-slate-900">{t('adminPortalW3.provModeATitle')}</div>
                    <div className="text-[10px] text-slate-500 mt-0.5">
                      {t('adminPortalW3.provModeADesc', { email: provisioningUser.email })}
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => setProvMode('PROMOTE_CURRENT')}
                    className={`p-3 rounded-xl border text-left cursor-pointer ${
                      provMode === 'PROMOTE_CURRENT'
                        ? 'border-blue-600 bg-blue-50/70 ring-2 ring-blue-600/15'
                        : 'border-slate-200 bg-white'
                    }`}
                  >
                    <div className="font-black text-slate-900">{t('adminPortalW3.provModeBTitle')}</div>
                    <div className="text-[10px] text-slate-500 mt-0.5">
                      {t('adminPortalW3.provModeBDesc')}
                    </div>
                  </button>
                </div>

                {provMode === 'SEPARATE_ACCOUNT' && (
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">{t('adminPortalW3.provShopEmailLabel')}</label>
                    <input
                      type="email"
                      required
                      value={provEmail}
                      onChange={(e) => setProvEmail(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 font-mono outline-none focus:border-slate-900"
                    />
                  </div>
                )}

                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    {t('adminPortalW3.provPasswordLabel')}
                  </label>
                  <div className="flex gap-2">
                    <input
                      required
                      value={provPassword}
                      onChange={(e) => setProvPassword(e.target.value)}
                      className="flex-1 px-3 py-2 rounded-xl border border-slate-300 font-mono outline-none focus:border-slate-900"
                    />
                    <button
                      type="button"
                      onClick={() => setProvPassword(`Shop@${Math.random().toString(36).slice(2, 6).toUpperCase()}26`)}
                      className="px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 font-bold text-slate-700 cursor-pointer"
                    >
                      {t('adminPortalW3.generateRandomBtn')}
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">{t('adminPortalW3.provBrandLabel')}</label>
                    <input
                      required
                      value={provShopName}
                      onChange={(e) => setProvShopName(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 outline-none focus:border-slate-900"
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">{t('adminPortalW3.provPhoneLabel')}</label>
                    <input
                      required
                      value={provPhone}
                      onChange={(e) => setProvPhone(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 font-mono outline-none"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">{t('adminPortalW3.provAddressLabel')}</label>
                    <input
                      required
                      value={provAddress}
                      onChange={(e) => setProvAddress(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 outline-none"
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">{t('adminPortalW3.provPaypalLabel')}</label>
                    <input
                      type="email"
                      value={provPaypalEmail}
                      onChange={(e) => setProvPaypalEmail(e.target.value)}
                      placeholder={t('adminPortalW3.provPaypalPlaceholder')}
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 font-mono outline-none"
                    />
                  </div>
                </div>

                <div className="flex justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setProvisioningUser(null)}
                    className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 font-bold text-slate-700 cursor-pointer"
                  >
                    {t('adminPortalW3.cancelBtn')}
                  </button>
                  <button
                    type="submit"
                    disabled={provSubmitting}
                    className="px-5 py-2 rounded-xl bg-[#14171C] hover:bg-blue-600 text-white font-bold cursor-pointer disabled:opacity-60"
                  >
                    {provSubmitting ? t('adminPortalW3.creatingShopBtn') : t('adminPortalW3.confirmProvisionBtn')}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* Modal: Provisioned Shop Credentials Card (Shown once so Admin sees Email + Password clearly) */}
        {provisionedCreds && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/55 backdrop-blur-xs">
            <div className="w-full max-w-md rounded-2xl bg-white border border-emerald-200 p-6 shadow-2xl space-y-4">
              <div className="flex items-center gap-3">
                <div className="p-2.5 rounded-xl bg-emerald-50 text-emerald-700 border border-emerald-200">
                  <KeyRound size={22} />
                </div>
                <div>
                  <h3 className="text-base font-black text-slate-950">{t('adminPortalW3.credsModalTitle')}</h3>
                  <p className="text-xs text-slate-500">
                    {t('adminPortalW3.credsModalSub', { name: provisionedCreds.shopName })}
                  </p>
                </div>
              </div>

              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-2 text-xs font-mono">
                <div className="flex justify-between">
                  <span className="text-slate-500 font-sans">{t('adminPortalW3.credsLoginUrl')}</span>
                  <span className="font-bold text-blue-700">{provisionedCreds.loginUrl}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500 font-sans">{t('adminPortalW3.credsShopEmail')}</span>
                  <span className="font-bold text-slate-950">{provisionedCreds.shopEmail}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500 font-sans">{t('adminPortalW3.credsTempPassword')}</span>
                  <span className="font-bold text-emerald-700">{provisionedCreds.temporaryPassword}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500 font-sans">{t('adminPortalW3.credsStoreLink')}</span>
                  <span className="font-bold text-slate-700">/stores/{provisionedCreds.brandSlug}</span>
                </div>
              </div>

              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const origin = typeof window !== 'undefined' ? window.location.origin : 'http://localhost:5173';
                    const txt = t('adminPortalW3.credsCopyTemplate', {
                      name: provisionedCreds.shopName,
                      url: `${origin}${provisionedCreds.loginUrl}`,
                      email: provisionedCreds.shopEmail,
                      password: provisionedCreds.temporaryPassword,
                    });
                    navigator.clipboard?.writeText(txt);
                    showToast('success', t('adminPortalW3.toastCredsCopied'));
                  }}
                  className="px-4 py-2 rounded-xl bg-blue-50 hover:bg-blue-100 border border-blue-200 text-blue-700 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Copy size={13} /> {t('adminPortalW3.copyInfoBtn')}
                </button>
                <button
                  type="button"
                  onClick={() => setProvisionedCreds(null)}
                  className="px-4 py-2 rounded-xl bg-[#14171C] text-white text-xs font-bold cursor-pointer"
                >
                  {t('adminPortalW3.closeBtn')}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Modal: Rejection Reason */}
        {rejectingStore && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs animate-fade-in">
            <div className="w-full max-w-lg rounded-2xl bg-white border border-slate-200 p-6 shadow-2xl relative">
              <button
                type="button"
                onClick={() => setRejectingStore(null)}
                className="absolute top-4 right-4 text-slate-400 hover:text-slate-800"
              >
                <X size={18} />
              </button>

              <div className="flex items-center gap-3 mb-4">
                <div className="p-2.5 rounded-xl bg-rose-50 text-rose-600 border border-rose-200">
                  <XCircle size={22} />
                </div>
                <div>
                  <h3 className="text-lg font-bold text-[#14161A]">{t('adminPortalW3.rejectModalTitle')}</h3>
                  <p className="text-xs text-slate-500">
                    {t('adminPortalW3.rejectModalStoreLabel')} <strong className="text-rose-600">{rejectingStore.shop_name}</strong>
                  </p>
                </div>
              </div>

              <form onSubmit={handleConfirmReject} className="space-y-4">
                <div>
                  <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-2">
                    {t('adminPortalW3.rejectReasonLabel')}
                  </label>
                  <textarea
                    rows={4}
                    value={rejectionReason}
                    onChange={(e) => setRejectionReason(e.target.value)}
                    placeholder={t('adminPortalW3.rejectReasonPlaceholder')}
                    className="w-full bg-[#F7F7F5] border border-slate-200 focus:bg-white focus:border-rose-500 rounded-xl p-3 text-sm text-slate-900 placeholder-slate-400 focus:outline-none transition"
                    autoFocus
                    required
                  />
                </div>

                <div className="flex items-center justify-end gap-3 pt-2">
                  <button
                    type="button"
                    onClick={() => setRejectingStore(null)}
                    className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold transition cursor-pointer"
                  >
                    {t('adminPortalW3.cancelRejectBtn')}
                  </button>
                  <button
                    type="submit"
                    className="px-5 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold transition cursor-pointer shadow-sm"
                  >
                    {t('adminPortalW3.confirmRejectBtn')}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {deleteUserTarget && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-xs">
            <div className="w-full max-w-md bg-white rounded-2xl border border-rose-200 shadow-2xl p-6 space-y-4">
              <div className="flex items-start gap-3">
                <div className="w-10 h-10 rounded-xl bg-rose-100 text-rose-700 flex items-center justify-center shrink-0">
                  <Trash2 size={18} />
                </div>
                <div>
                  <h3 className="text-sm font-black text-slate-950">
                    {locale === 'vi' ? 'Xác Nhận Xóa Tài Khoản Người Dùng' : 'Confirm Delete User Account'}
                  </h3>
                  <p className="text-xs text-slate-600 mt-1">
                    {locale === 'vi'
                      ? 'Hành động này sẽ xóa vĩnh viễn tài khoản, phiên đăng nhập và dữ liệu hồ sơ liên quan khỏi hệ thống.'
                      : 'This permanently deletes the account, active sessions, and linked profile data.'}
                  </p>
                </div>
              </div>
              <div className="p-3.5 rounded-xl bg-rose-50/70 border border-rose-200 text-xs space-y-1">
                <div>
                  <span className="text-slate-500">Email: </span>
                  <strong className="font-mono text-slate-900">{deleteUserTarget.email}</strong>
                </div>
                <div>
                  <span className="text-slate-500">{locale === 'vi' ? 'Họ tên' : 'Name'}: </span>
                  <strong className="text-slate-900">{deleteUserTarget.full_name}</strong>
                </div>
                <div>
                  <span className="text-slate-500">{locale === 'vi' ? 'Vai trò / Trạng thái' : 'Role / Status'}: </span>
                  <strong className="font-mono text-rose-700">
                    {deleteUserTarget.role} · {deleteUserTarget.status}
                  </strong>
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setDeleteUserTarget(null)}
                  className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold cursor-pointer"
                >
                  {t('adminPortalW3.cancelBtn')}
                </button>
                <button
                  type="button"
                  disabled={actionLoadingId === deleteUserTarget.id}
                  onClick={() => void handleConfirmDeleteUser()}
                  className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                >
                  {locale === 'vi' ? 'Xác nhận Xóa Vĩnh Viễn' : 'Delete Permanently'}
                </button>
              </div>
            </div>
          </div>
        )}

        {confirmDisburseTarget && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-xs">
            <div className="w-full max-w-md bg-white rounded-2xl border border-slate-200 shadow-2xl p-6 space-y-4">
              <div className="flex items-start gap-3">
                <div className="w-10 h-10 rounded-xl bg-emerald-100 text-emerald-700 flex items-center justify-center shrink-0">
                  <Send size={18} />
                </div>
                <div>
                  <h3 className="text-sm font-black text-slate-950">{t('adminPortalW3.disburseModalTitle')}</h3>
                  <p className="text-xs text-slate-600 mt-1">
                    {t('adminPortalW3.disburseModalDesc', { target: confirmDisburseTarget.title })}
                  </p>
                </div>
              </div>
              <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 text-xs space-y-1.5">
                <div className="flex justify-between">
                  <span className="text-slate-500">{t('adminPortalW3.disburseTotalLabel')}</span>
                  <strong className="font-mono text-emerald-700">
                    {confirmDisburseTarget.totalVnd.toLocaleString('vi-VN')} ₫ (${confirmDisburseTarget.totalUsd.toFixed(2)} USD)
                  </strong>
                </div>
                <div className="text-[11px] text-slate-600 break-words">
                  <b>{t('adminPortalW3.disburseRecipientsLabel')}</b> {confirmDisburseTarget.recipientsSummary}
                </div>
              </div>

              <div className="p-3 rounded-xl bg-blue-50 border border-blue-200 text-[11.5px] text-blue-900 space-y-1.5">
                <p className="font-bold flex items-center justify-between gap-2">
                  <span>Nhắc kiểm tra ví PayPal Quản trị viên ({(payoutOverview?.policy?.mode || 'sandbox').toUpperCase()})</span>
                  <button
                    type="button"
                    onClick={() => {
                      setConfirmDisburseTarget(null);
                      setMainTab('SETTINGS');
                    }}
                    className="text-[10.5px] underline font-bold text-[#003087] hover:text-slate-950 cursor-pointer shrink-0"
                  >
                    Mở Cài đặt ví
                  </button>
                </p>
                <p className="leading-snug text-blue-800">
                  Vui lòng kiểm tra lại số dư USD trên ví PayPal giải ngân của sàn và đảm bảo email ví PayPal của gian hàng là tài khoản thật đang hoạt động để tránh bị kẹt trạng thái <b>PROCESSING / UNCLAIMED</b>.
                </p>
              </div>

              {confirmDisburseTarget.riskyRecipients.length > 0 && (
                <div className="p-3 rounded-xl bg-amber-50 border border-amber-300 text-[11.5px] text-amber-900 space-y-1">
                  <p className="font-bold">Cảnh báo ví gian hàng dạng mẫu (dễ bị kẹt giao dịch):</p>
                  <p className="font-mono text-[11px] break-words">
                    {confirmDisburseTarget.riskyRecipients.join(', ')}
                  </p>
                </div>
              )}

              <label className="flex items-center gap-2 text-xs text-slate-600 cursor-pointer select-none pt-0.5">
                <input
                  type="checkbox"
                  checked={dontShowDisburseWalletNotice}
                  onChange={(e) => setDontShowDisburseWalletNotice(e.target.checked)}
                  className="w-4 h-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500 cursor-pointer"
                />
                <span>Không hiển thị lại thông báo nhắc kiểm tra ví này cho các lần giải ngân sau</span>
              </label>

              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setConfirmDisburseTarget(null)}
                  className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold cursor-pointer"
                >
                  {t('adminPortalW3.cancelBtn')}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (dontShowDisburseWalletNotice) {
                      try {
                        window.localStorage.setItem(ADMIN_SKIP_PAYOUT_WALLET_CONFIRM_KEY, 'true');
                      } catch {
                        // ignore storage errors
                      }
                    }
                    void handleDisburseShop(confirmDisburseTarget.shopIds);
                  }}
                  className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer"
                >
                  {t('adminPortalW3.confirmTransferBtn')}
                </button>
              </div>
            </div>
          </div>
        )}

        {recoverPayoutTarget && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-xs">
            <div className="w-full max-w-md bg-white rounded-2xl border border-slate-200 shadow-2xl p-6 space-y-4">
              <div>
                <h3 className="text-sm font-black text-slate-950">Gỡ Kẹt Timeout Giải Ngân PayPal</h3>
                <p className="text-xs text-slate-600 mt-1">
                  Lô <b>#{recoverPayoutTarget.id}</b> ({recoverPayoutTarget.shopName} —{' '}
                  <b>${recoverPayoutTarget.amountUsd.toFixed(2)} USD</b>) bị gián đoạn trước khi nhận{' '}
                  <code>Batch ID</code>.
                </p>
              </div>
              <form onSubmit={handleSubmitRecoverByBatchId} className="space-y-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Nếu PayPal Dashboard ĐÃ CÓ lô này, nhập PayPal Batch ID:
                  </label>
                  <input
                    type="text"
                    value={recoverBatchIdInput}
                    onChange={(e) => setRecoverBatchIdInput(e.target.value)}
                    placeholder="VD: FY5M2X8Q9ABCD"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 font-mono text-xs outline-none focus:border-blue-600"
                  />
                </div>
                <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setRecoverPayoutTarget(null)}
                    className="px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold cursor-pointer"
                  >
                    Đóng
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleConfirmMarkFailedRecovery()}
                    className="px-3.5 py-2 rounded-xl bg-rose-100 hover:bg-rose-200 text-rose-800 text-xs font-bold cursor-pointer"
                  >
                    Không có trên PayPal (Đánh dấu FAILED)
                  </button>
                  <button
                    type="submit"
                    className="px-4 py-2 rounded-xl bg-[#003087] hover:bg-[#002366] text-white text-xs font-bold cursor-pointer"
                  >
                    Đồng bộ Batch ID
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* Modal: In-Page Business License Image Viewer (supports base64 data:image/...) */}
        {previewLicenseModal && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs"
            onClick={() => setPreviewLicenseModal(null)}
          >
            <div
              className="w-full max-w-2xl rounded-2xl bg-white border border-slate-200 p-5 shadow-2xl relative space-y-3"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-black text-slate-900">
                  {locale === 'en'
                    ? `Business License — ${previewLicenseModal.shopName}`
                    : `Chứng từ GPKD — ${previewLicenseModal.shopName}`}
                </h3>
                <button
                  type="button"
                  onClick={() => setPreviewLicenseModal(null)}
                  className="text-slate-400 hover:text-slate-800 cursor-pointer"
                >
                  <X size={18} />
                </button>
              </div>
              <div className="max-h-[70vh] overflow-auto rounded-xl border border-slate-200 bg-slate-50 flex items-center justify-center p-2">
                <img
                  src={previewLicenseModal.url}
                  alt={`GPKD ${previewLicenseModal.shopName}`}
                  className="max-w-full max-h-[65vh] object-contain rounded-lg"
                />
              </div>
            </div>
          </div>
        )}

        {/* Modal: Accessible Reason Prompt (replaces browser window.prompt) */}
        {reasonModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs">
            <div className="w-full max-w-md rounded-2xl bg-white border border-slate-200 p-6 shadow-2xl relative space-y-4">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h3 className="text-base font-black text-slate-900">{reasonModal.title}</h3>
                  <p className="text-xs text-slate-500 mt-1">{reasonModal.description}</p>
                </div>
                <button
                  type="button"
                  onClick={() => setReasonModal(null)}
                  className="text-slate-400 hover:text-slate-800 cursor-pointer"
                >
                  <X size={18} />
                </button>
              </div>
              <textarea
                rows={3}
                value={reasonModalValue}
                onChange={(e) => setReasonModalValue(e.target.value)}
                placeholder={locale === 'en' ? 'Enter reason...' : 'Nhập lý do chi tiết...'}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  disabled={reasonModalSubmitting}
                  onClick={() => setReasonModal(null)}
                  className="px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold cursor-pointer"
                >
                  {locale === 'en' ? 'Cancel' : 'Hủy'}
                </button>
                <button
                  type="button"
                  disabled={reasonModalSubmitting}
                  onClick={async () => {
                    const clean = reasonModalValue.trim();
                    if (clean.length < reasonModal.minLength) {
                      showToast(
                        'error',
                        locale === 'en'
                          ? `Reason must be at least ${reasonModal.minLength} characters.`
                          : `Lý do phải có tối thiểu ${reasonModal.minLength} ký tự.`
                      );
                      return;
                    }
                    setReasonModalSubmitting(true);
                    try {
                      await reasonModal.onConfirm(clean);
                      setReasonModal(null);
                    } finally {
                      setReasonModalSubmitting(false);
                    }
                  }}
                  className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold cursor-pointer disabled:opacity-60"
                >
                  {reasonModal.confirmLabel}
                </button>
              </div>
            </div>
          </div>
        )}

        </main>
      </div>
      {isAuthenticated && isAdmin && (
        <GeminiAssistantWidget
          botId="admin"
          accountKey={currentUser?.id || null}
          isAuthenticated={isAuthenticated}
        />
      )}
    </div>
  );
};
