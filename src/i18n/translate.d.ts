export type Locale = 'vi' | 'en';
export type TranslationParams = Record<string, string | number | null | undefined>;

export function resolveInitialLocale(): Locale;
export function getActiveLocale(): Locale;
export function setActiveLocale(newLocale: Locale): void;
export function translateForLocale(
  locale: Locale,
  path: string,
  paramsOrFallback?: string | TranslationParams,
  explicitFallback?: string
): string;
export function translate(
  path: string,
  paramsOrFallback?: string | TranslationParams,
  fallback?: string
): string;
