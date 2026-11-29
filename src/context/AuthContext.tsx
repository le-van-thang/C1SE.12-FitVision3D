import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import type { Profile, Store, UserRole } from '@/types/database.types';
import { TEST_USERS, INITIAL_MOCK_STORES } from '@/data/mockData';
import {
  validateEmail,
  validatePhoneNumber,
  validatePassword,
  checkHoneypot,
  RateLimiter,
} from '@/lib/validationRules';
import { authApi } from '@/services/authApi';
import { adminApi } from '@/services/adminApi';
import { showGlobalToast } from '@/components/common/GlobalToastHost';
import { clearTransientStudioPrivacyState } from '@/utils/bodyProfileStorage';
import { translate } from '@/i18n';

const STORAGE_KEY_PROFILES = 'fv3d_auth_profiles_v1';
const STORAGE_KEY_STORES = 'fv3d_auth_stores_v1';
const STORAGE_KEY_USER_ID = 'fv3d_auth_current_user_id_v1';

export interface RegisterPayload {
  fullName: string;
  email: string;
  password: string;
  confirmPassword?: string;
  termsAgreed?: boolean;
  website_trap?: string;
}

export interface MerchantOnboardingPayload {
  brandName: string;
  phone: string;
  address: string;
  paypalPayoutEmail?: string;
  tagline?: string;
  website_trap?: string;
}

export interface UserProfileDetails {
  phone?: string;
  address?: string;
  city?: string;
  gender?: 'male' | 'female' | 'other';
  notes?: string;
}

export interface AuthContextType {
  currentUser: Profile | null;
  currentStore: Store | null;
  stores: Store[];
  profiles: Profile[];
  isAuthenticated: boolean;
  userRole: UserRole | 'guest';
  authProvider: 'google' | 'password';

  // Modal Controls
  isAuthModalOpen: boolean;
  authModalTab: 'signin' | 'register' | 'forgot' | 'verify';
  isOnboardingModalOpen: boolean;
  isStatusModalOpen: boolean;

  openSignIn: () => void;
  openRegister: () => void;
  openForgotPassword: () => void;
  openVerifyEmail: (email?: string) => void;
  closeAuthModal: () => void;
  openOnboarding: () => void;
  closeOnboarding: () => void;
  openStatusModal: () => void;
  closeStatusModal: () => void;

  // Auth Operations
  signIn: (
    email: string,
    password?: string,
    website_trap?: string,
    adminOtp?: string
  ) => Promise<{ success: boolean; error?: string; errorCode?: string; requiresAdmin2fa?: boolean; message?: string }>;
  register: (payload: RegisterPayload) => Promise<{ success: boolean; error?: string; devOtp?: string; message?: string }>;
  signOut: () => Promise<void>;
  verifyEmail: (email: string, otp: string) => Promise<{ success: boolean; error?: string; message?: string }>;
  forgotPassword: (email: string) => Promise<{ success: boolean; error?: string; message?: string; devOtp?: string }>;
  resetPassword: (payload: { email: string; otp: string; newPassword: string; confirmPassword?: string }) => Promise<{ success: boolean; error?: string; message?: string }>;
  signInWithGoogle: (data: { accessToken?: string; email?: string; fullName?: string; credential?: string; avatarUrl?: string; googleId?: string; mode?: 'signin' | 'register' }) => Promise<{ success: boolean; error?: string; errorCode?: string }>;

  // Profile Management
  updateUserProfile: (data: { full_name?: string; avatar_url?: string } & UserProfileDetails) => Promise<{ success: boolean; error?: string }>;
  getUserProfileDetails: (userId?: string) => UserProfileDetails;

  // Merchant Onboarding & Admin
  applyMerchant: (payload: MerchantOnboardingPayload) => Promise<{ success: boolean; error?: string }>;
  approveStore: (storeId: string) => Promise<{ success: boolean; error?: string }> | { success: boolean; error?: string };
  rejectStore: (storeId: string, reason: string) => Promise<{ success: boolean; error?: string }> | { success: boolean; error?: string };

  // Demo Switcher
  switchDemoRole: (role: 'user' | 'pending' | 'store' | 'admin' | 'guest') => void;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

function mapBackendUserToProfile(u: { id: string; email: string; fullName?: string; role?: string; avatarUrl?: string; createdAt?: string }): Profile {
  const roleMap: Record<string, UserRole> = {
    ADMIN: 'admin',
    SHOP_OWNER: 'store',
    USER: 'user',
  };
  const isSuperAdminEmail = (u.email || '').toLowerCase() === 'levanthang0166@gmail.com' || (u.email || '').toLowerCase() === 'admin@fitvision3d.com';
  const resolvedRole = isSuperAdminEmail ? 'admin' : (u.role ? roleMap[u.role] : 'user') || 'user';
  return {
    id: u.id,
    full_name: u.fullName || u.email.split('@')[0],
    email: u.email,
    role: resolvedRole,
    avatar_url: u.avatarUrl || null,
    created_at: u.createdAt || new Date().toISOString(),
    updated_at: new Date().toISOString(),
  };
}

function initProfiles(): Profile[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_PROFILES);
    if (raw) {
      const list: Profile[] = JSON.parse(raw);
      return list.map((p) => {
        if (p.email?.toLowerCase() === 'levanthang0166@gmail.com' || p.email?.toLowerCase() === 'admin@fitvision3d.com') {
          return { ...p, role: 'admin' };
        }
        return p;
      });
    }
  } catch {
    // fallback
  }
  return Object.values(TEST_USERS);
}

function initStores(): Store[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_STORES);
    if (raw) return JSON.parse(raw);
  } catch {
    // fallback
  }
  return [...INITIAL_MOCK_STORES];
}

function initCurrentUserId(): string | null {
  try {
    const stored = localStorage.getItem(STORAGE_KEY_USER_ID);
    if (stored === 'guest') return null;
    if (stored) return stored;
  } catch {
    // fallback
  }
  return null;
}

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const navigate = useNavigate();
  const [profiles, setProfiles] = useState<Profile[]>(initProfiles);
  const [stores, setStores] = useState<Store[]>(initStores);
  const [currentUserId, setCurrentUserId] = useState<string | null>(initCurrentUserId);
  const [authProvider, setAuthProvider] = useState<'google' | 'password'>('password');

  // Modals
  const [isAuthModalOpen, setIsAuthModalOpen] = useState(false);
  const [authModalTab, setAuthModalTab] = useState<'signin' | 'register' | 'forgot' | 'verify'>('signin');
  const [isOnboardingModalOpen, setIsOnboardingModalOpen] = useState(false);
  const [isStatusModalOpen, setIsStatusModalOpen] = useState(false);

  const syncMyStoreFromBackend = useCallback(async (userId: string) => {
    try {
      const myRes = await adminApi.getMyStore();
      if (myRes.success && myRes.data) {
        const dbShop = myRes.data;
        const mapped: Store = {
          id: dbShop.id,
          user_id: userId,
          brand_name: dbShop.shop_name,
          phone: dbShop.phone_number,
          address: dbShop.shop_address,
          paypal_payout_email: dbShop.paypal_payout_email || null,
          status: dbShop.status,
          is_approved: dbShop.status === 'APPROVED',
          rejection_reason: dbShop.rejection_reason || null,
          created_at: dbShop.created_at,
          updated_at: dbShop.updated_at,
        };
        setStores((prev) => [mapped, ...prev.filter((s) => s.user_id !== userId && s.id !== mapped.id)]);
        return;
      }
    } catch {
      // ignore offline
    }
  }, []);

  // Initial Session Check from Backend (via silent refresh or cookie)
  useEffect(() => {
    let isMounted = true;
    async function checkSession() {
      try {
        const res = await authApi.getProfile();
        if (res.success && res.data && isMounted) {
          const prof = mapBackendUserToProfile(res.data);
          setAuthProvider(res.data.authProvider === 'google' ? 'google' : 'password');
          setProfiles((prev) => {
            const exists = prev.some((p) => p.id === prof.id);
            return exists ? prev.map((p) => (p.id === prof.id ? prof : p)) : [prof, ...prev];
          });
          setCurrentUserId(prof.id);
          await syncMyStoreFromBackend(prof.id);
        }
      } catch {
        // Not logged in with live backend session
      }
    }
    checkSession();
    return () => {
      isMounted = false;
    };
  }, [syncMyStoreFromBackend]);

  // Sync with localStorage
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY_PROFILES, JSON.stringify(profiles));
    } catch {}
  }, [profiles]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY_STORES, JSON.stringify(stores));
    } catch {}
  }, [stores]);

  useEffect(() => {
    try {
      if (currentUserId) {
        localStorage.setItem(STORAGE_KEY_USER_ID, currentUserId);
      } else {
        localStorage.setItem(STORAGE_KEY_USER_ID, 'guest');
      }
    } catch {}
  }, [currentUserId]);

  const rawUser = profiles.find((p) => p.id === currentUserId) || null;
  const isSuperAdmin = (rawUser?.email || '').toLowerCase() === 'levanthang0166@gmail.com' || (rawUser?.email || '').toLowerCase() === 'admin@fitvision3d.com';
  const currentUser: Profile | null = rawUser
    ? {
        ...rawUser,
        role: isSuperAdmin ? 'admin' : rawUser.role,
      }
    : null;
  const currentStore = currentUser ? stores.find((s) => s.user_id === currentUser.id) || null : null;
  const isAuthenticated = Boolean(currentUser);
  const userRole: UserRole | 'guest' = currentUser ? currentUser.role : 'guest';

  // Modal open/close helpers
  const openSignIn = useCallback(() => {
    setAuthModalTab('signin');
    setIsAuthModalOpen(true);
  }, []);

  const openRegister = useCallback(() => {
    setAuthModalTab('register');
    setIsAuthModalOpen(true);
  }, []);

  const openForgotPassword = useCallback(() => {
    setAuthModalTab('forgot');
    setIsAuthModalOpen(true);
  }, []);

  const openVerifyEmail = useCallback((_email?: string) => {
    setAuthModalTab('verify');
    setIsAuthModalOpen(true);
  }, []);

  const closeAuthModal = useCallback(() => {
    setIsAuthModalOpen(false);
  }, []);

  const openOnboarding = useCallback(() => {
    setIsOnboardingModalOpen(true);
  }, []);

  const closeOnboarding = useCallback(() => {
    setIsOnboardingModalOpen(false);
  }, []);

  const openStatusModal = useCallback(() => {
    setIsStatusModalOpen(true);
  }, []);

  const closeStatusModal = useCallback(() => {
    setIsStatusModalOpen(false);
  }, []);

  // 1. Sign In (Live Backend Call + Admin 2FA OTP Support)
  const signIn = useCallback(
    async (emailInput: string, passwordInput = '', website_trap = '', adminOtp?: string) => {
      if (checkHoneypot(website_trap)) {
        return { success: false, errorCode: 'BOT_DETECTED', error: translate('authCtxW3.botDetected') };
      }

      const limit = RateLimiter.checkLimit('login', 5, 30);
      if (!limit.allowed) {
        return {
          success: false,
          errorCode: 'AUTH_RATE_LIMIT_EXCEEDED',
          error: limit.message || translate('authCtxW3.loginRateLimit', { seconds: limit.waitSeconds || 30 }),
        };
      }

      const email = emailInput.trim();
      const res = await authApi.login(email, passwordInput, true, adminOtp);

      if (res.success && res.data?.requiresAdmin2fa) {
        showGlobalToast({
          type: 'info',
          title: translate('authCtxW3.admin2faTitle'),
          message: res.data.message || translate('authCtxW3.admin2faMsg'),
        });
        return {
          success: false,
          requiresAdmin2fa: true,
          errorCode: 'ADMIN_2FA_REQUIRED',
          message: res.data.message,
        };
      }

      if (res.success && res.data?.user) {
        const profile = mapBackendUserToProfile(res.data.user);
        setAuthProvider(res.data.user.authProvider === 'google' ? 'google' : 'password');
        setProfiles((prev) => {
          const filtered = prev.filter((p) => p.id !== profile.id);
          return [profile, ...filtered];
        });
        setCurrentUserId(profile.id);
        setIsAuthModalOpen(false);
        syncMyStoreFromBackend(profile.id);
        showGlobalToast({
          type: 'success',
          title: translate('authCtxW3.loginSuccessTitle'),
          message: translate('authCtxW3.loginSuccessMsg', { name: profile.full_name }),
        });
        if (profile.role === 'admin') {
          navigate('/admin', { replace: true });
        } else if (profile.role === 'store') {
          navigate('/shop', { replace: true });
        }
        return { success: true };
      }

      if (res.error?.code === 'AUTH_EMAIL_NOT_VERIFIED') {
        return {
          success: false,
          errorCode: 'AUTH_EMAIL_NOT_VERIFIED',
          error: res.error.message || translate('authCtxW3.emailNotVerified'),
        };
      }

      return {
        success: false,
        errorCode: res.error?.code || 'NETWORK_ERROR',
        error:
          res.error?.message ||
          translate('authCtxW3.authServerUnavailable'),
      };
    },
    []
  );

  // 2. Register (Live Backend Call)
  const register = useCallback(
    async (payload: RegisterPayload) => {
      if (checkHoneypot(payload.website_trap)) {
        return { success: false, errorCode: 'BOT_DETECTED', error: translate('authCtxW3.botRegisterDetected') };
      }

      const cleanFullName = (payload.fullName || '').trim();
      if (cleanFullName.length < 2) {
        return { success: false, errorCode: 'AUTH_NAME_REQUIRED', error: translate('authCtxW3.nameMinLength') };
      }

      const passResult = validatePassword(payload.password);
      if (!passResult.valid) {
        return { success: false, errorCode: passResult.code || 'PASSWORD_COMPLEXITY_FAILED', error: passResult.error };
      }

      if (payload.confirmPassword !== undefined && payload.password !== payload.confirmPassword) {
        return { success: false, errorCode: 'AUTH_PASSWORD_MISMATCH', error: translate('authCtxW3.passwordMismatch') };
      }

      const limit = RateLimiter.checkLimit('register', 5, 30);
      if (!limit.allowed) {
        return {
          success: false,
          errorCode: 'AUTH_RATE_LIMIT_EXCEEDED',
          error: limit.message || translate('authCtxW3.registerRateLimit', { seconds: limit.waitSeconds || 30 }),
        };
      }

      const res = await authApi.register({
        fullName: cleanFullName,
        email: payload.email.trim(),
        password: payload.password,
        confirmPassword: payload.confirmPassword,
        extraNotes: payload.website_trap,
      });

      if (res.success) {
        showGlobalToast({
          type: 'info',
          title: translate('authCtxW3.registerSuccessTitle'),
          message: translate('authCtxW3.registerSuccessToastMsg'),
        });
        return {
          success: true,
          message: res.data?.message || translate('authCtxW3.registerSuccessMsg'),
          devOtp: res.data?.devOtp,
        };
      }

      return {
        success: false,
        errorCode: res.error?.code,
        error: res.error?.message || translate('authCtxW3.registerFailed'),
      };
    },
    []
  );

  // 3. Verify Email OTP
  const verifyEmail = useCallback(async (email: string, otp: string) => {
    const res = await authApi.verifyEmail(email.trim(), otp.trim());
    if (res.success) {
      showGlobalToast({
        type: 'success',
        title: translate('authCtxW3.verifySuccessTitle'),
        message: translate('authCtxW3.verifySuccessToastMsg'),
      });
      return {
        success: true,
        message: res.data?.message || translate('authCtxW3.verifySuccessMsg'),
      };
    }
    return {
      success: false,
      error: res.error?.message || translate('authCtxW3.verifyFailed'),
    };
  }, []);

  // 4. Forgot Password
  const forgotPassword = useCallback(async (email: string) => {
    const res = await authApi.forgotPassword(email.trim());
    if (res.success) {
      return {
        success: true,
        message: res.data?.message || translate('authCtxW3.forgotSuccessMsg'),
        devOtp: res.data?.devOtp,
      };
    }
    return {
      success: false,
      error: res.error?.message || translate('authCtxW3.forgotFailed'),
    };
  }, []);

  // 5. Reset Password
  const resetPassword = useCallback(
    async (payload: { email: string; otp: string; newPassword: string; confirmPassword?: string }) => {
      const passResult = validatePassword(payload.newPassword);
      if (!passResult.valid) {
        return { success: false, error: passResult.error };
      }
      if (payload.confirmPassword && payload.newPassword !== payload.confirmPassword) {
        return { success: false, error: translate('authCtxW3.resetPasswordMismatch') };
      }

      const res = await authApi.resetPassword({
        email: payload.email.trim(),
        otp: payload.otp.trim(),
        newPassword: payload.newPassword,
        confirmNewPassword: payload.confirmPassword,
      });

      if (res.success) {
        showGlobalToast({
          type: 'success',
          title: translate('authCtxW3.resetSuccessTitle'),
          message: translate('authCtxW3.resetSuccessToastMsg'),
        });
        return {
          success: true,
          message: res.data?.message || translate('authCtxW3.resetSuccessMsg'),
        };
      }
      return {
        success: false,
        error: res.error?.message || translate('authCtxW3.resetFailed'),
      };
    },
    []
  );

  // 6. Sign In With Google (Thực tế với xác thực token Google tại backend + khóa tài khoản ADMIN)
  const signInWithGoogle = useCallback(
    async (data: { accessToken?: string; email?: string; fullName?: string; credential?: string; avatarUrl?: string; googleId?: string; mode?: 'signin' | 'register' }) => {
      const res = await authApi.googleLogin(data);
      if (res.success && res.data?.user) {
        const prof = mapBackendUserToProfile(res.data.user);
        setAuthProvider(res.data.user.authProvider === 'google' ? 'google' : 'password');
        setProfiles((prev) => {
          const filtered = prev.filter((p) => p.id !== prof.id);
          return [prof, ...filtered];
        });
        setCurrentUserId(prof.id);
        setIsAuthModalOpen(false);
        syncMyStoreFromBackend(prof.id);
        showGlobalToast({
          type: 'success',
          title: data.mode === 'register' ? translate('authCtxW3.googleRegisterSuccess') : translate('authCtxW3.googleLoginSuccess'),
          message: translate('authCtxW3.googleWelcomeMsg', { name: prof.full_name }),
        });
        if (prof.role === 'admin') {
          navigate('/admin');
        }
        return { success: true };
      }
      return {
        success: false,
        errorCode: res.error?.code,
        error: res.error?.message || translate('authCtxW3.googleLoginFailed'),
      };
    },
    []
  );

  // 7. Sign Out
  const signOut = useCallback(async () => {
    setCurrentUserId(null);
    setAuthProvider('password');
    clearTransientStudioPrivacyState();
    try {
      localStorage.setItem(STORAGE_KEY_USER_ID, 'guest');
    } catch {}
    showGlobalToast({
      type: 'info',
      title: translate('authCtxW3.signOutTitle'),
      message: translate('authCtxW3.signOutMsg'),
    });
    try {
      await authApi.logout();
    } catch {}
  }, []);

  // 8. Merchant Onboarding (Apply for Store)
  const applyMerchant = useCallback(
    async (payload: MerchantOnboardingPayload): Promise<{ success: boolean; error?: string }> => {
      if (!currentUser) {
        return { success: false, error: translate('authCtxW3.merchantLoginRequired') };
      }

      if (checkHoneypot(payload.website_trap)) {
        return { success: false, error: translate('authCtxW3.botDetectedShort') };
      }

      const limit = RateLimiter.checkLimit('apply_store', 5, 30);
      if (!limit.allowed) {
        return {
          success: false,
          error: limit.message || translate('authCtxW3.merchantRateLimit', { seconds: limit.waitSeconds || 30 }),
        };
      }

      const brandName = (payload.brandName || '').trim();
      if (brandName.length < 3) {
        return { success: false, error: translate('authCtxW3.brandMinLength') };
      }

      const existingBrands = stores.map((s) => s.brand_name.toLowerCase());
      if (existingBrands.includes(brandName.toLowerCase())) {
        return { success: false, error: translate('authCtxW3.brandDuplicate') };
      }

      const existingPhones = stores.map((s) => s.phone);
      const phoneResult = validatePhoneNumber(payload.phone, existingPhones);
      if (!phoneResult.valid) {
        return { success: false, error: phoneResult.error };
      }

      const address = (payload.address || '').trim();
      if (address.length < 5) {
        return { success: false, error: translate('authCtxW3.addressMinLength') };
      }

      const existingStore = stores.find((s) => s.user_id === currentUser.id);
      const now = new Date().toISOString();

      if (existingStore) {
        if (existingStore.status === 'PENDING') {
          return {
            success: false,
            error: translate('authCtxW3.storePendingExists'),
          };
        }
        if (existingStore.status === 'APPROVED') {
          return {
            success: false,
            error: translate('authCtxW3.storeAlreadyApproved'),
          };
        }
      }

      // Gửi đồng bộ trực tiếp vào cơ sở dữ liệu PostgreSQL (qua backend API)
      let dbStoreId: string | undefined;
      try {
        const apiRes = await adminApi.applyStore({
          shopName: brandName,
          phoneNumber: payload.phone.trim(),
          shopAddress: address,
          paypalPayoutEmail: payload.paypalPayoutEmail?.trim() || undefined,
          tagline: payload.tagline?.trim() || undefined,
        });
        if (!apiRes.success) {
          const errCode = apiRes.error?.code;
          if (errCode !== 'NETWORK_ERROR' && errCode !== 'FETCH_ERROR') {
            return {
              success: false,
              error: apiRes.error?.message || translate('authCtxW3.storeSaveFailed'),
            };
          }
        } else if (apiRes.data?.id) {
          dbStoreId = apiRes.data.id;
        }
      } catch (dbErr) {
        console.warn('[applyMerchant] PostgreSQL API sync warning:', dbErr);
      }

      if (existingStore) {
        const updatedStores = stores.map((s) =>
          s.id === existingStore.id
            ? {
                ...s,
                id: dbStoreId || s.id,
                brand_name: brandName,
                phone: payload.phone.trim(),
                address,
                paypal_payout_email: payload.paypalPayoutEmail?.trim() || s.paypal_payout_email || null,
                status: 'PENDING' as const,
                is_approved: false,
                rejection_reason: null,
                updated_at: now,
              }
            : s
        );
        setStores(updatedStores);
        setIsOnboardingModalOpen(false);
        setIsStatusModalOpen(true);
        showGlobalToast({
          type: 'success',
          title: translate('authCtxW3.storeResubmitTitle'),
          message: translate('authCtxW3.storeResubmitMsg', { brandName }),
        });
        return { success: true };
      }

      const newStore: Store = {
        id: dbStoreId || `store-${Date.now()}`,
        user_id: currentUser.id,
        brand_name: brandName,
        phone: payload.phone.trim(),
        address,
        paypal_payout_email: payload.paypalPayoutEmail?.trim() || null,
        status: 'PENDING',
        is_approved: false,
        rejection_reason: null,
        created_at: now,
        updated_at: now,
      };

      setStores((prev) => [newStore, ...prev]);
      setIsOnboardingModalOpen(false);
      setIsStatusModalOpen(true);
      showGlobalToast({
        type: 'success',
        title: translate('authCtxW3.storeSubmitTitle'),
        message: translate('authCtxW3.storeSubmitMsg', { brandName }),
      });

      return { success: true };
    },
    [currentUser, stores]
  );

  // 9. Admin Approve Store
  const approveStore = useCallback(
    (storeId: string) => {
      const targetStore = stores.find((s) => s.id === storeId);
      if (!targetStore) {
        return { success: false, error: translate('authCtxW3.storeNotFound') };
      }

      const now = new Date().toISOString();

      setStores((prev) =>
        prev.map((s) =>
          s.id === storeId
            ? {
                ...s,
                status: 'APPROVED',
                is_approved: true,
                rejection_reason: null,
                updated_at: now,
              }
            : s
        )
      );

      setProfiles((prev) =>
        prev.map((p) =>
          p.id === targetStore.user_id
            ? {
                ...p,
                role: 'store',
                updated_at: now,
              }
            : p
        )
      );

      return { success: true };
    },
    [stores]
  );

  // 10. Admin Reject Store
  const rejectStore = useCallback((storeId: string, reason: string) => {
    const cleanReason = (reason || '').trim();
    if (!cleanReason) {
      return { success: false, error: translate('authCtxW3.rejectReasonRequired') };
    }

    const now = new Date().toISOString();

    setStores((prev) =>
      prev.map((s) =>
        s.id === storeId
          ? {
              ...s,
              status: 'REJECTED',
              is_approved: false,
              rejection_reason: cleanReason,
              updated_at: now,
            }
          : s
      )
    );

    return { success: true };
  }, []);

  // 11. Profile Details & Update
  const getUserProfileDetails = useCallback((userId?: string): UserProfileDetails => {
    const targetId = userId || currentUserId;
    if (!targetId) {
      return {
        phone: '0988 123 456',
        address: '123 Nguyễn Văn Linh, P. Hải Châu',
        city: 'Đà Nẵng',
        gender: 'male',
        notes: 'May đo phom dáng chuẩn, vải tự nhiên',
      };
    }
    try {
      const raw = localStorage.getItem(`fv3d_profile_details_${targetId}`);
      if (raw) return JSON.parse(raw);
    } catch {}
    return {
      phone: '0988 123 456',
      address: '123 Nguyễn Văn Linh, P. Hải Châu',
      city: 'Đà Nẵng',
      gender: 'male',
      notes: 'May đo phom dáng chuẩn, vải tự nhiên',
    };
  }, [currentUserId]);

  const updateUserProfile = useCallback(
    async (data: { full_name?: string; avatar_url?: string } & UserProfileDetails) => {
      if (!currentUserId) {
        return { success: false, error: translate('authCtxW3.profileLoginRequired') };
      }

      const now = new Date().toISOString();

      setProfiles((prev) =>
        prev.map((p) => {
          if (p.id !== currentUserId) return p;
          return {
            ...p,
            full_name: data.full_name && data.full_name.trim() ? data.full_name.trim() : p.full_name,
            avatar_url: data.avatar_url !== undefined ? data.avatar_url : p.avatar_url,
            updated_at: now,
          };
        })
      );

      const existingDetails = getUserProfileDetails(currentUserId);
      const updatedDetails: UserProfileDetails = {
        phone: data.phone !== undefined ? data.phone.trim() : existingDetails.phone,
        address: data.address !== undefined ? data.address.trim() : existingDetails.address,
        city: data.city !== undefined ? data.city.trim() : existingDetails.city,
        gender: data.gender || existingDetails.gender,
        notes: data.notes !== undefined ? data.notes.trim() : existingDetails.notes,
      };

      try {
        localStorage.setItem(`fv3d_profile_details_${currentUserId}`, JSON.stringify(updatedDetails));
      } catch {}

      return { success: true };
    },
    [currentUserId, getUserProfileDetails]
  );

  // 12. Demo Switcher for Instant Testing
  const switchDemoRole = useCallback((role: 'user' | 'pending' | 'store' | 'admin' | 'guest') => {
    if (role === 'guest') {
      setCurrentUserId(null);
      return;
    }

    const target = TEST_USERS[role];
    if (target) {
      setProfiles((prev) => {
        if (!prev.some((p) => p.id === target.id)) {
          return [...prev, target];
        }
        return prev;
      });
      setCurrentUserId(target.id);
    }
  }, []);

  return (
    <AuthContext.Provider
      value={{
        currentUser,
        currentStore,
        stores,
        profiles,
        isAuthenticated,
        userRole,
        authProvider,

        isAuthModalOpen,
        authModalTab,
        isOnboardingModalOpen,
        isStatusModalOpen,

        openSignIn,
        openRegister,
        openForgotPassword,
        openVerifyEmail,
        closeAuthModal,
        openOnboarding,
        closeOnboarding,
        openStatusModal,
        closeStatusModal,

        signIn,
        register,
        signOut,
        verifyEmail,
        forgotPassword,
        resetPassword,
        signInWithGoogle,

        updateUserProfile,
        getUserProfileDetails,

        applyMerchant,
        approveStore,
        rejectStore,

        switchDemoRole,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth(): AuthContextType {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}


