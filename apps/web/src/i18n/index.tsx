import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import {
  type Locale,
  type TranslationParams,
  resolveInitialLocale,
  setActiveLocale,
  getActiveLocale,
  translateForLocale,
  translate,
} from './translate';

export type { Locale, TranslationParams };
export { getActiveLocale, translateForLocale, translate };

interface I18nContextType {
  locale: Locale;
  setLocale: (locale: Locale) => void;
  toggleLocale: () => void;
  t: (path: string, paramsOrFallback?: string | TranslationParams, fallback?: string) => string;
}

const I18nContext = createContext<I18nContextType | undefined>(undefined);

const STORAGE_KEY = 'fv3d_locale_preference';

export const I18nProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [locale, setLocaleState] = useState<Locale>(() => {
    const initial = resolveInitialLocale();
    setActiveLocale(initial);
    return initial;
  });

  const setLocale = useCallback((newLocale: Locale) => {
    setActiveLocale(newLocale);
    setLocaleState(newLocale);
    try {
      localStorage.setItem(STORAGE_KEY, newLocale);
      document.documentElement.lang = newLocale;
    } catch {
      // Storage unavailable fallback
    }
  }, []);

  const toggleLocale = useCallback(() => {
    setLocale(locale === 'vi' ? 'en' : 'vi');
  }, [locale, setLocale]);

  useEffect(() => {
    setActiveLocale(locale);
    document.documentElement.lang = locale;
  }, [locale]);

  const t = useCallback(
    (path: string, paramsOrFallback?: string | TranslationParams, fallback?: string): string =>
      translateForLocale(locale, path, paramsOrFallback, fallback),
    [locale]
  );

  return (
    <I18nContext.Provider value={{ locale, setLocale, toggleLocale, t }}>
      {children}
    </I18nContext.Provider>
  );
};

export function useI18n(): I18nContextType {
  const context = useContext(I18nContext);
  if (!context) {
    throw new Error('useI18n must be used within an I18nProvider');
  }
  return context;
}

export function useTranslation() {
  const { t, locale } = useI18n();
  return { t, locale };
}
