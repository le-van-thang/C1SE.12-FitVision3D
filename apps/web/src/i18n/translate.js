import vi from './vi.json' with { type: 'json' };
import en from './en.json' with { type: 'json' };

const translations = { vi, en };
const STORAGE_KEY = 'fv3d_locale_preference';

export function resolveInitialLocale() {
  if (typeof window !== 'undefined') {
    try {
      const stored = localStorage.getItem(STORAGE_KEY);
      if (stored === 'vi' || stored === 'en') {
        return stored;
      }
      const browserLang = navigator.language?.toLowerCase() || '';
      return browserLang.startsWith('vi') ? 'vi' : 'en';
    } catch {
      return 'vi';
    }
  }
  return 'vi';
}

let activeLocale = resolveInitialLocale();

export function getActiveLocale() {
  return activeLocale;
}

export function setActiveLocale(newLocale) {
  activeLocale = newLocale;
}

function interpolate(template, params) {
  if (!params) return template;
  return template.replace(/\{\{(\w+)\}\}/g, (_, key) => {
    const val = params[key];
    return val === undefined || val === null ? '' : String(val);
  });
}

export function translateForLocale(locale, path, paramsOrFallback, explicitFallback) {
  const params = typeof paramsOrFallback === 'object' && paramsOrFallback !== null ? paramsOrFallback : undefined;
  const fallback = typeof paramsOrFallback === 'string' ? paramsOrFallback : explicitFallback;

  const lookup = (dict) => {
    const parts = path.split('.');
    let current = dict;
    for (const part of parts) {
      if (current && typeof current === 'object' && part in current) {
        current = current[part];
      } else {
        return null;
      }
    }
    return typeof current === 'string' ? current : null;
  };

  const raw = lookup(translations[locale]) ?? lookup(translations.en) ?? fallback ?? path;
  return interpolate(raw, params);
}

export function translate(path, paramsOrFallback, fallback) {
  return translateForLocale(activeLocale, path, paramsOrFallback, fallback);
}
