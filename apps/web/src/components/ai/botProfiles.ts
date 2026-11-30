export type AiBotId = 'customer' | 'shop' | 'admin';

export interface BotQuickPromptKey {
  labelKey: string;
  queryKey: string;
}

export interface BotUiProfile {
  id: AiBotId;
  badgeText: string;
  gradientFrom: string;
  gradientTo: string;
  capFrom: string;
  capTo: string;
  accentTextClass: string;
  bubbleBgClass: string;
  sendBtnClass: string;
  chipHoverClass: string;
  inputFocusClass: string;
  titleKey: string;
  subtitleKey: string;
  heroTaglineKey: string;
  greetingKey: string;
  placeholderKey: string;
  thinkingKey: string;
  floatingHintKeys: string[];
  quickPrompts: BotQuickPromptKey[];
}

export const BOT_UI_PROFILES: Record<AiBotId, BotUiProfile> = {
  customer: {
    id: 'customer',
    badgeText: '3D',
    gradientFrom: '#2563EB',
    gradientTo: '#1E3A8A',
    capFrom: '#60A5FA',
    capTo: '#2563EB',
    accentTextClass: 'text-blue-600',
    bubbleBgClass: 'bg-blue-600',
    sendBtnClass: 'bg-blue-600 hover:bg-blue-700',
    chipHoverClass: 'hover:bg-blue-50 hover:text-blue-700 hover:border-blue-300',
    inputFocusClass: 'focus-within:border-blue-500 focus-within:ring-blue-500/15',
    titleKey: 'aiBotW3.customer.title',
    subtitleKey: 'aiBotW3.customer.subtitle',
    heroTaglineKey: 'aiBotW3.customer.heroTagline',
    greetingKey: 'aiBotW3.customer.greeting',
    placeholderKey: 'aiBotW3.customer.placeholder',
    thinkingKey: 'aiBotW3.customer.thinking',
    floatingHintKeys: [
      'aiBotW3.customer.hint1',
      'aiBotW3.customer.hint2',
      'aiBotW3.customer.hint3',
    ],
    quickPrompts: [
      { labelKey: 'aiBotW3.customer.prompt1Label', queryKey: 'aiBotW3.customer.prompt1Query' },
      { labelKey: 'aiBotW3.customer.prompt2Label', queryKey: 'aiBotW3.customer.prompt2Query' },
      { labelKey: 'aiBotW3.customer.prompt3Label', queryKey: 'aiBotW3.customer.prompt3Query' },
    ],
  },

  shop: {
    id: 'shop',
    badgeText: 'SHOP',
    gradientFrom: '#0D9488',
    gradientTo: '#115E59',
    capFrom: '#2DD4BF',
    capTo: '#0D9488',
    accentTextClass: 'text-teal-600',
    bubbleBgClass: 'bg-teal-600',
    sendBtnClass: 'bg-teal-600 hover:bg-teal-700',
    chipHoverClass: 'hover:bg-teal-50 hover:text-teal-700 hover:border-teal-300',
    inputFocusClass: 'focus-within:border-teal-500 focus-within:ring-teal-500/15',
    titleKey: 'aiBotW3.shop.title',
    subtitleKey: 'aiBotW3.shop.subtitle',
    heroTaglineKey: 'aiBotW3.shop.heroTagline',
    greetingKey: 'aiBotW3.shop.greeting',
    placeholderKey: 'aiBotW3.shop.placeholder',
    thinkingKey: 'aiBotW3.shop.thinking',
    floatingHintKeys: [
      'aiBotW3.shop.hint1',
      'aiBotW3.shop.hint2',
      'aiBotW3.shop.hint3',
    ],
    quickPrompts: [
      { labelKey: 'aiBotW3.shop.prompt1Label', queryKey: 'aiBotW3.shop.prompt1Query' },
      { labelKey: 'aiBotW3.shop.prompt2Label', queryKey: 'aiBotW3.shop.prompt2Query' },
      { labelKey: 'aiBotW3.shop.prompt3Label', queryKey: 'aiBotW3.shop.prompt3Query' },
    ],
  },

  admin: {
    id: 'admin',
    badgeText: 'OPS',
    gradientFrom: '#1E293B',
    gradientTo: '#0F172A',
    capFrom: '#F59E0B',
    capTo: '#D97706',
    accentTextClass: 'text-amber-600',
    bubbleBgClass: 'bg-slate-900',
    sendBtnClass: 'bg-slate-900 hover:bg-slate-800',
    chipHoverClass: 'hover:bg-amber-50 hover:text-amber-800 hover:border-amber-300',
    inputFocusClass: 'focus-within:border-amber-500 focus-within:ring-amber-500/15',
    titleKey: 'aiBotW3.admin.title',
    subtitleKey: 'aiBotW3.admin.subtitle',
    heroTaglineKey: 'aiBotW3.admin.heroTagline',
    greetingKey: 'aiBotW3.admin.greeting',
    placeholderKey: 'aiBotW3.admin.placeholder',
    thinkingKey: 'aiBotW3.admin.thinking',
    floatingHintKeys: [
      'aiBotW3.admin.hint1',
      'aiBotW3.admin.hint2',
      'aiBotW3.admin.hint3',
    ],
    quickPrompts: [
      { labelKey: 'aiBotW3.admin.prompt1Label', queryKey: 'aiBotW3.admin.prompt1Query' },
      { labelKey: 'aiBotW3.admin.prompt2Label', queryKey: 'aiBotW3.admin.prompt2Query' },
      { labelKey: 'aiBotW3.admin.prompt3Label', queryKey: 'aiBotW3.admin.prompt3Query' },
    ],
  },
};
