import { showGlobalToast } from '@/components/common/GlobalToastHost';
import { getLocalizedProductName } from './productLocalization';

export interface ShareableProductRef {
  id: string;
  slug?: string | null;
  name?: string | null;
  name_en?: string | null;
}

/**
 * Build the canonical shareable URL for a product using its slug (falling back to ID).
 */
export function getProductShareUrl(product: ShareableProductRef): string {
  const identifier = (product.slug && product.slug.trim()) || product.id;
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  return `${origin}/?product=${encodeURIComponent(identifier)}`;
}

/**
 * Copy a text string to the clipboard with a legacy execCommand fallback.
 */
async function writeClipboardText(text: string): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fall through to legacy textarea copy
    }
  }
  if (typeof document !== 'undefined') {
    try {
      const textarea = document.createElement('textarea');
      textarea.value = text;
      textarea.setAttribute('readonly', '');
      textarea.style.position = 'fixed';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.select();
      const ok = document.execCommand('copy');
      document.body.removeChild(textarea);
      return ok;
    } catch {
      return false;
    }
  }
  return false;
}

/**
 * Copy the product's direct share URL and display a confirmation toast.
 */
export async function copyProductShareLink(
  product: ShareableProductRef,
  locale: 'vi' | 'en' = 'vi'
): Promise<string> {
  const url = getProductShareUrl(product);
  const copied = await writeClipboardText(url);
  const displayName = getLocalizedProductName(product, locale);

  if (copied) {
    showGlobalToast({
      type: 'success',
      title: locale === 'en' ? 'Product link copied' : 'Đã sao chép link sản phẩm',
      message: displayName
        ? `${displayName}: ${url}`
        : url,
    });
  } else {
    showGlobalToast({
      type: 'warning',
      title: locale === 'en' ? 'Could not copy automatically' : 'Không thể sao chép tự động',
      message: url,
    });
  }
  return url;
}
