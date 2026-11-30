/**
 * FitVision 3D — Shared Gateway HTTP Client
 * Centralizes Bearer token storage, HttpOnly cookie credentials, locale header,
 * and deduplicated silent 401 refresh-token recovery across all frontend API services.
 */

export interface ApiErrorDetail {
  code: string;
  message: string;
  details?: any[];
}

export interface ApiEnvelope<T = any> {
  success: boolean;
  data: T | null;
  error: ApiErrorDetail | null;
  timestamp?: string;
  message?: string;
}

const rawGatewayUrl = import.meta.env.VITE_API_GATEWAY_URL ?? import.meta.env.VITE_BACKEND_API_URL;
export const GATEWAY_ORIGIN = (
  rawGatewayUrl !== undefined ? String(rawGatewayUrl) : 'http://localhost:5000'
).replace(/\/+$/, '');

export function getServiceBaseUrl(prefixPath: string, legacyEnvOverride?: string): string {
  if (legacyEnvOverride && legacyEnvOverride.trim()) {
    return legacyEnvOverride.replace(/\/+$/, '');
  }
  const cleanPrefix = prefixPath.startsWith('/') ? prefixPath : `/${prefixPath}`;
  return `${GATEWAY_ORIGIN}${cleanPrefix}`;
}

const ACCESS_TOKEN_STORAGE_KEY = 'fv3d_access_token_v1';

let inMemoryAccessToken: string | null = (() => {
  try {
    return typeof window !== 'undefined' ? window.sessionStorage.getItem(ACCESS_TOKEN_STORAGE_KEY) : null;
  } catch {
    return null;
  }
})();

let refreshInFlight: Promise<ApiEnvelope<{ accessToken: string; expiresIn: number }>> | null = null;

export function setAccessToken(token: string | null) {
  inMemoryAccessToken = token;
  try {
    if (typeof window !== 'undefined') {
      if (token) {
        window.sessionStorage.setItem(ACCESS_TOKEN_STORAGE_KEY, token);
      } else {
        window.sessionStorage.removeItem(ACCESS_TOKEN_STORAGE_KEY);
      }
    }
  } catch {
    // Ignore storage quota errors
  }
}

export function getAccessToken(): string | null {
  return inMemoryAccessToken;
}

export async function refreshAuthSession(): Promise<ApiEnvelope<{ accessToken: string; expiresIn: number }>> {
  if (refreshInFlight) return refreshInFlight;

  const authBase = getServiceBaseUrl('/api/v1/auth', import.meta.env.VITE_AUTH_API_URL);
  refreshInFlight = (async () => {
    try {
      const res = await fetch(`${authBase}/refresh-token`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
      });
      const json = (await res.json()) as ApiEnvelope<{ accessToken: string; expiresIn: number }>;
      if (json.success && json.data?.accessToken) {
        setAccessToken(json.data.accessToken);
      }
      return json;
    } catch (err: any) {
      return {
        success: false,
        data: null,
        error: { code: 'NETWORK_ERROR', message: err?.message || 'Refresh failed' },
        timestamp: new Date().toISOString(),
      };
    } finally {
      refreshInFlight = null;
    }
  })();

  return refreshInFlight;
}

export interface ApiRequestOptions extends RequestInit {
  skipAuthRefresh?: boolean;
  requireToken?: boolean;
  networkErrorMessage?: string;
}

export async function apiRequest<T = any>(
  baseUrl: string,
  endpoint: string,
  options: ApiRequestOptions = {}
): Promise<ApiEnvelope<T>> {
  const { skipAuthRefresh = false, requireToken = false, networkErrorMessage, ...fetchInit } = options;
  const token = getAccessToken();

  if (requireToken && !token) {
    return {
      success: false,
      data: null,
      error: { code: 'AUTH_REQUIRED', message: 'Chưa có phiên đăng nhập Backend.' },
      timestamp: new Date().toISOString(),
    };
  }

  const currentLocale =
    typeof window !== 'undefined' ? localStorage.getItem('fv3d_locale_preference') || 'vi' : 'vi';

  const isFormData = typeof FormData !== 'undefined' && fetchInit.body instanceof FormData;
  const headers: Record<string, string> = {
    'Accept-Language': currentLocale,
    ...(isFormData ? {} : { 'Content-Type': 'application/json' }),
    ...((fetchInit.headers as Record<string, string>) || {}),
  };

  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  const url = `${baseUrl}${endpoint}`;
  try {
    let res = await fetch(url, {
      ...fetchInit,
      headers,
      credentials: 'include',
    });

    if (res.status === 401 && !skipAuthRefresh) {
      const refreshed = await refreshAuthSession();
      if (refreshed.success && refreshed.data?.accessToken) {
        headers['Authorization'] = `Bearer ${refreshed.data.accessToken}`;
        res = await fetch(url, {
          ...fetchInit,
          headers,
          credentials: 'include',
        });
      } else if (token && typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('fv3d:auth-session-expired'));
      }
    }

    return (await res.json()) as ApiEnvelope<T>;
  } catch (err: any) {
    return {
      success: false,
      data: null,
      error: {
        code: 'NETWORK_ERROR',
        message: err?.message || networkErrorMessage || 'Không thể kết nối đến máy chủ API.',
      },
      timestamp: new Date().toISOString(),
    };
  }
}

