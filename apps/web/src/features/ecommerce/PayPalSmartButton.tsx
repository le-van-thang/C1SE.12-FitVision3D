import React, { useEffect, useRef, useState } from 'react';
import { Loader2, AlertCircle } from 'lucide-react';
import { useI18n } from '@/i18n';

interface PayPalSmartButtonProps {
  clientId: string;
  /** Only set true during blocking API calls (creating_order / capturing) or empty cart — never while user types in PayPal inline card fields. */
  disabled?: boolean;
  /** Increment to cleanly reset/remount the PayPal buttons container (e.g., when cancelling a pending session to edit address/coupon). */
  resetKey?: number;
  onValidateBeforeCreate: () => string | null;
  onCreateServerOrder: () => Promise<string | null>;
  onApproveServerCapture: (paypalOrderId: string) => Promise<void>;
  onCancelOrError: (paypalOrderId: string | null, reason?: string) => void;
}

declare global {
  interface Window {
    paypal?: any;
  }
}

let sdkLoadPromise: Promise<void> | null = null;
let sdkLoadedSrc: string | null = null;

function ensurePayPalSdkLoaded(expectedSrc: string): Promise<void> {
  if (window.paypal?.Buttons && sdkLoadedSrc === expectedSrc) {
    return Promise.resolve();
  }
  if (sdkLoadPromise && sdkLoadedSrc === expectedSrc) {
    return sdkLoadPromise;
  }

  const existing = document.getElementById('fv3d-paypal-sdk') as HTMLScriptElement | null;
  if (existing && existing.src !== expectedSrc) {
    existing.remove();
    delete window.paypal;
    sdkLoadPromise = null;
  }

  sdkLoadedSrc = expectedSrc;
  sdkLoadPromise = new Promise<void>((resolve, reject) => {
    const currentScript = (document.getElementById('fv3d-paypal-sdk') as HTMLScriptElement | null) ?? document.createElement('script');
    const onLoad = () => resolve();
    const onError = () => {
      sdkLoadPromise = null;
      reject(new Error('PAYPAL_SDK_LOAD_ERROR'));
    };

    currentScript.addEventListener('load', onLoad, { once: true });
    currentScript.addEventListener('error', onError, { once: true });

    if (!currentScript.parentNode) {
      currentScript.id = 'fv3d-paypal-sdk';
      currentScript.src = expectedSrc;
      currentScript.async = true;
      document.body.appendChild(currentScript);
    } else if (window.paypal?.Buttons) {
      resolve();
    }
  });
  return sdkLoadPromise;
}

export const PayPalSmartButton: React.FC<PayPalSmartButtonProps> = ({
  clientId,
  disabled = false,
  resetKey = 0,
  onValidateBeforeCreate,
  onCreateServerOrder,
  onApproveServerCapture,
  onCancelOrError,
}) => {
  const { t, locale } = useI18n();
  const isEn = locale === 'en';
  const containerRef = useRef<HTMLDivElement>(null);
  const lastPayPalOrderIdRef = useRef<string | null>(null);
  const disabledRef = useRef(disabled);
  const actionsRef = useRef<any>(null);
  const [sdkState, setSdkState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [sdkErr, setSdkErr] = useState<string | null>(null);

  disabledRef.current = disabled;
  useEffect(() => {
    if (!actionsRef.current) return;
    if (disabled) {
      actionsRef.current.disable?.();
    } else {
      actionsRef.current.enable?.();
    }
  }, [disabled]);

  const callbacksRef = useRef({
    onValidateBeforeCreate,
    onCreateServerOrder,
    onApproveServerCapture,
    onCancelOrError,
  });
  callbacksRef.current = {
    onValidateBeforeCreate,
    onCreateServerOrder,
    onApproveServerCapture,
    onCancelOrError,
  };

  useEffect(() => {
    if (!clientId) {
      setSdkState('error');
      setSdkErr(t('paypalBtnW1.missingClientId'));
      return;
    }

    let cancelled = false;
    let buttonsInstance: any = null;
    const expectedSrc = `https://www.paypal.com/sdk/js?client-id=${encodeURIComponent(clientId)}&currency=USD&intent=capture`;

    const mountButtons = () => {
      if (cancelled || !containerRef.current || !window.paypal?.Buttons) return;
      if (buttonsInstance?.close) {
        void buttonsInstance.close().catch(() => undefined);
        buttonsInstance = null;
      }
      containerRef.current.replaceChildren();
      setSdkState('ready');
      setSdkErr(null);

      try {
        buttonsInstance = window.paypal.Buttons({
          style: {
            layout: 'vertical',
            color: 'blue',
            shape: 'rect',
            label: 'paypal',
            height: 44,
          },
          onInit: (_data: any, actions: any) => {
            actionsRef.current = actions;
            if (disabledRef.current) {
              actions.disable?.();
            } else {
              actions.enable?.();
            }
          },
          onClick: (_data: any, actions: any) => {
            if (disabledRef.current) {
              return actions.reject();
            }
            const validationMsg = callbacksRef.current.onValidateBeforeCreate();
            if (validationMsg) {
              return actions.reject();
            }
            return actions.resolve();
          },
          createOrder: async () => {
            try {
              const id = await callbacksRef.current.onCreateServerOrder();
              if (!id) {
                throw new Error(t('paypalBtnW1.initOrderError'));
              }
              lastPayPalOrderIdRef.current = id;
              return id;
            } catch (err: any) {
              throw new Error(err?.message || t('paypalBtnW1.initOrderError'));
            }
          },
          onApprove: async (data: any) => {
            const oid = String(data?.orderID || lastPayPalOrderIdRef.current || '');
            // Clear BEFORE server capture so network timeout on capture never triggers cancelPending
            lastPayPalOrderIdRef.current = null;
            await callbacksRef.current.onApproveServerCapture(oid);
          },
          onCancel: () => {
            const oid = lastPayPalOrderIdRef.current;
            lastPayPalOrderIdRef.current = null;
            callbacksRef.current.onCancelOrError(oid, t('paypalBtnW1.checkoutClosed'));
          },
          onError: (err: any) => {
            const oid = lastPayPalOrderIdRef.current;
            lastPayPalOrderIdRef.current = null;
            const rawMsg = String(err?.message || '').trim();
            const isPopupClose = /detected popup close|popup[\s_-]*close/i.test(rawMsg);
            callbacksRef.current.onCancelOrError(
              oid,
              isPopupClose
                ? isEn
                  ? 'PayPal popup was closed or blocked by the browser. Allow popups or use Debit/Credit Card below.'
                  : 'Cửa sổ PayPal đã đóng hoặc đang bị trình duyệt chặn popup. Vui lòng cho phép popup hoặc chọn "Thẻ ghi nợ hoặc tín dụng" bên dưới.'
                : rawMsg || t('paypalBtnW1.transactionFailed')
            );
          },
        });
        if (buttonsInstance.isEligible && !buttonsInstance.isEligible()) {
          return;
        }
        buttonsInstance.render(containerRef.current).catch(() => undefined);
      } catch (e: any) {
        if (!cancelled) {
          setSdkState('error');
          setSdkErr(e?.message || t('paypalBtnW1.initButtonError'));
        }
      }
    };

    setSdkState('loading');
    void ensurePayPalSdkLoaded(expectedSrc)
      .then(() => mountButtons())
      .catch(() => {
        if (!cancelled) {
          setSdkState('error');
          setSdkErr(t('paypalBtnW1.sdkLoadError'));
        }
      });

    return () => {
      cancelled = true;
      actionsRef.current = null;
      lastPayPalOrderIdRef.current = null;
      if (buttonsInstance?.close) {
        void buttonsInstance.close().catch(() => undefined);
        buttonsInstance = null;
      }
    };
  }, [clientId, isEn, resetKey, t]);

  if (sdkState === 'error') {
    return (
      <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 flex items-start gap-2 text-left">
        <AlertCircle size={16} className="text-amber-600 shrink-0 mt-0.5" />
        <div>
          <p className="font-bold">{sdkErr}</p>
          <p className="text-[11px] text-amber-800 mt-0.5">
            {t('paypalBtnW1.configHint')}
          </p>
        </div>
      </div>
    );
  }

  return (
    <div
      className={`relative ${disabled ? 'opacity-50 pointer-events-none' : ''}`}
      aria-disabled={disabled}
      {...(disabled ? { inert: true as any } : {})}
    >
      {sdkState === 'loading' && (
        <div className="py-3 flex items-center justify-center gap-2 text-xs font-bold text-slate-500">
          <Loader2 size={15} className="animate-spin text-blue-600" />
          <span>{t('paypalBtnW1.loadingGateway')}</span>
        </div>
      )}
      <div ref={containerRef} className="min-h-[46px]" />
    </div>
  );
};

