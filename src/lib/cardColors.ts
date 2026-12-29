import { useEffect, useState, type CSSProperties } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { getOnline } from '@/lib/connectivity';
import { enqueueOp } from '@/lib/offlineQueue';

export const CARD_COLORS = [
  { id: 'green', label: 'Green', hex: '#18352e', gradient: 'linear-gradient(135deg,#0f2a23,#18352e 45%,#214b40)' },
  { id: 'blue', label: 'Blue', hex: '#173653', gradient: 'linear-gradient(135deg,#0f2438,#173653 45%,#1d4a6b)' },
  { id: 'purple', label: 'Purple', hex: '#34204f', gradient: 'linear-gradient(135deg,#241538,#34204f 45%,#452a66)' },
  { id: 'red', label: 'Red', hex: '#3a1a1e', gradient: 'linear-gradient(135deg,#2a1215,#3a1a1e 45%,#4a2226)' },
  { id: 'charcoal', label: 'Charcoal gold', hex: '#26221c', gradient: 'linear-gradient(135deg,#171717,#26221c 45%,#3a3226)' },
  { id: 'teal', label: 'Teal', hex: '#0b3d3d', gradient: 'linear-gradient(135deg,#062a2a,#0b3d3d 45%,#115e59)' },
  { id: 'burgundy', label: 'Burgundy', hex: '#45172c', gradient: 'linear-gradient(135deg,#2b0f1c,#45172c 45%,#5f1f3a)' },
  { id: 'slate', label: 'Slate', hex: '#1f2937', gradient: 'linear-gradient(135deg,#111827,#1f2937 45%,#334155)' },
  { id: 'rose', label: 'Rose coral', hex: '#881337', gradient: 'linear-gradient(135deg,#4c0519,#881337 45%,#be123c)' },
  { id: 'sky', label: 'Sky blue', hex: '#075985', gradient: 'linear-gradient(135deg,#082f49,#075985 45%,#0284c7)' },
  { id: 'amber', label: 'Amber orange', hex: '#92400e', gradient: 'linear-gradient(135deg,#451a03,#92400e 45%,#d97706)' },
  { id: 'violet', label: 'Violet', hex: '#5b21b6', gradient: 'linear-gradient(135deg,#2e1065,#5b21b6 45%,#7c3aed)' },
  { id: 'navy', label: 'Navy gold', hex: '#172554', gradient: 'linear-gradient(135deg,#0b1026,#172554 45%,#1e3a8a)' },
  { id: 'graphite', label: 'Graphite grey gold', hex: '#374151', gradient: 'linear-gradient(135deg,#111827,#374151 45%,#4b5563)' },
  { id: 'multi', label: 'Multi colour', hex: '#312e81', gradient: 'linear-gradient(120deg,#312e81,#7c2d12 55%,#134e4a)' },
  { id: 'blackgold', label: 'Black gold', hex: '#171717', gradient: 'linear-gradient(135deg,#050505,#171717 45%,#292524)' },
] as const;

export type CardPage = 'home' | 'expenses' | 'income' | 'budget' | 'savings' | 'investments' | 'reports' | 'notes' | 'calendar' | 'lendborrow';

export const CARD_PAGE_LABELS: Record<CardPage, string> = {
  home: 'Home', expenses: 'Expenses', income: 'Income', budget: 'Budgets',
  savings: 'Savings', investments: 'Investments', reports: 'Reports', notes: 'Reminders', calendar: 'Calendar', lendborrow: 'Lend & Borrow',
};

// Unique premium default per section; Home stays brand green (untouched).
const DEFAULTS: Record<CardPage, string> = {
  home: 'green', expenses: 'rose', income: 'sky', budget: 'amber',
  savings: 'violet', investments: 'navy', reports: 'multi', notes: 'graphite', calendar: 'sky', lendborrow: 'violet',
};
// Colours that were the old defaults; a saved config still on one of these
// (and not customised) moves to the new unique default. Explicit user picks stay.
const OLD_DEFAULTS: Record<CardPage, string[]> = {
  home: [], expenses: ['red', 'green'], income: ['green'], budget: ['green'],
  savings: ['blue', 'green'], investments: ['purple', 'green'], reports: ['charcoal', 'green'],
  notes: ['teal', 'green'], calendar: ['green'], lendborrow: ['teal', 'green'],
};

export interface CardStyleConfig {
  colorId: string; customHex: string; gradient: boolean;
  border: boolean; borderHex: string; borderWidth: number;
  font: 'auto' | 'white' | 'black'; opacity: number;
}

export const defaultCardConfig = (page: CardPage): CardStyleConfig => ({
  colorId: DEFAULTS[page], customHex: '#18352e', gradient: true,
  border: false, borderHex: '#f59e0b', borderWidth: 2, font: 'auto', opacity: 100,
});

export const getCardConfig = (page: CardPage): CardStyleConfig => {
  try {
    const raw = localStorage.getItem(`xpenzy-card-style-${page}`);
    if (raw) {
      const saved = JSON.parse(raw);
      if (page !== 'home' && OLD_DEFAULTS[page].includes(saved.colorId)) return defaultCardConfig(page);
      return { ...defaultCardConfig(page), ...saved };
    }
    const old = localStorage.getItem(`xpenzy-card-color-${page}`);
    if (old && !(page !== 'home' && OLD_DEFAULTS[page].includes(old))) return { ...defaultCardConfig(page), colorId: old };
  } catch { /* ignore */ }
  return defaultCardConfig(page);
};

export const setCardConfig = (page: CardPage, config: CardStyleConfig) => {
  localStorage.setItem(`xpenzy-card-style-${page}`, JSON.stringify(config));
  syncCardStylesToAccount();
  window.dispatchEvent(new CustomEvent('xpenzy-card-color', { detail: { page } }));
};

export const resetCardConfig = (page: CardPage) => {
  localStorage.removeItem(`xpenzy-card-style-${page}`);
  localStorage.removeItem(`xpenzy-card-color-${page}`);
  syncCardStylesToAccount();
  window.dispatchEvent(new CustomEvent('xpenzy-card-color', { detail: { page } }));
};

const shade = (hex: string, percent: number) => {
  const num = parseInt(hex.replace('#', ''), 16);
  const amt = Math.round(2.55 * percent);
  const r = Math.min(255, Math.max(0, (num >> 16) + amt));
  const g = Math.min(255, Math.max(0, ((num >> 8) & 0xff) + amt));
  const b = Math.min(255, Math.max(0, (num & 0xff) + amt));
  return `#${((1 << 24) + (r << 16) + (g << 8) + b).toString(16).slice(1)}`;
};

export const cardBackground = (config: CardStyleConfig) => {
  if (config.colorId === 'custom') {
    return config.gradient
      ? `linear-gradient(135deg, ${shade(config.customHex, -18)}, ${config.customHex} 45%, ${shade(config.customHex, 18)})`
      : config.customHex;
  }
  const preset = CARD_COLORS.find((c) => c.id === config.colorId) || CARD_COLORS[0];
  return config.gradient ? preset.gradient : preset.hex;
};

export const cardFontColor = (config: CardStyleConfig) => {
  if (config.font === 'white') return '#ffffff';
  if (config.font === 'black') return '#111111';
  const hex = config.colorId === 'custom' ? config.customHex
    : (CARD_COLORS.find((c) => c.id === config.colorId)?.hex || '#18352e');
  const num = parseInt(hex.replace('#', ''), 16);
  const luminance = (0.299 * (num >> 16) + 0.587 * ((num >> 8) & 0xff) + 0.114 * (num & 0xff)) / 255;
  return luminance > 0.6 ? '#111111' : '#ffffff';
};

const withAlpha = (background: string, opacity: number) => {
  if (opacity >= 100) return background;
  const alpha = Math.max(0, opacity) / 100;
  return background.replace(/#([0-9a-fA-F]{6})/g, (hex) => {
    const num = parseInt(hex.slice(1), 16);
    return `rgba(${num >> 16}, ${(num >> 8) & 0xff}, ${num & 0xff}, ${alpha})`;
  });
};

export const cardStyleFromConfig = (config: CardStyleConfig): CSSProperties => ({
  background: (config.opacity ?? 100) < 100
    ? `linear-gradient(115deg, rgba(255,255,255,.55) 0%, rgba(255,255,255,.12) 28%, rgba(255,255,255,0) 45%, rgba(255,255,255,.18) 78%, rgba(255,255,255,0) 100%), radial-gradient(45% 32% at 18% 8%, rgba(255,255,255,.85), rgba(255,255,255,.25) 45%, transparent 72%), radial-gradient(120% 140% at 0% 0%, rgba(255,255,255,.35), transparent 55%), ${withAlpha(cardBackground(config), Math.max(45, config.opacity ?? 100))}`
    : cardBackground(config),
  backdropFilter: (config.opacity ?? 100) < 100 ? 'blur(18px) saturate(180%)' : undefined,
  WebkitBackdropFilter: (config.opacity ?? 100) < 100 ? 'blur(18px) saturate(180%)' : undefined,
  boxShadow: (config.opacity ?? 100) < 100
    ? 'inset 0 1px 0 rgba(255,255,255,.65), inset 1px 0 0 rgba(255,255,255,.25), inset 0 -12px 24px rgba(0,0,0,.12), 0 24px 48px -20px rgba(0,0,0,.5)'
    : undefined,
  color: cardFontColor(config),
  border: config.border ? `${config.borderWidth}px solid ${config.borderHex}` : ((config.opacity ?? 100) < 100 ? '1px solid rgba(255,255,255,.35)' : undefined),
});

export const useCardGradient = (page: CardPage): CSSProperties => {
  const [config, setConfig] = useState(() => getCardConfig(page));
  useEffect(() => { void loadCardStylesFromAccount(); }, []);
  useEffect(() => {
    const handler = (event: Event) => {
      const detail = (event as CustomEvent).detail;
      if (!detail?.page || detail.page === page) setConfig(getCardConfig(page));
    };
    window.addEventListener('xpenzy-card-color', handler);
    return () => window.removeEventListener('xpenzy-card-color', handler);
  }, [page]);
  return cardStyleFromConfig(config);
};

// Account sync: card styles follow the user across devices.
let syncTimer: number | undefined;
const collectStyles = () => {
  const styles: Record<string, CardStyleConfig> = {};
  (Object.keys(CARD_PAGE_LABELS) as CardPage[]).forEach((page) => {
    const raw = localStorage.getItem(`xpenzy-card-style-${page}`);
    if (raw) { try { styles[page] = JSON.parse(raw); } catch { /* ignore */ } }
  });
  return styles;
};
export const syncCardStylesToAccount = () => {
  window.clearTimeout(syncTimer);
  syncTimer = window.setTimeout(async () => {
    if (!getOnline()) {
      enqueueOp({ entity: 'preference', action: 'rpc', payload: { card_styles: collectStyles() } });
      return;
    }
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return;
      const { error } = await supabase.from('user_preferences')
        .upsert({ user_id: user.id, card_styles: collectStyles() } as never, { onConflict: 'user_id' });
      if (error) throw error;
    } catch {
      // Network dropped after the online check: queue instead of losing it.
      enqueueOp({ entity: 'preference', action: 'rpc', payload: { card_styles: collectStyles() } });
    }
  }, 600);
};
let loadedFromAccount = false;
export const loadCardStylesFromAccount = async () => {
  if (loadedFromAccount) return;
  if (!getOnline()) return;
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return;
  const { data } = await supabase.from('user_preferences')
    .select('card_styles').eq('user_id', user.id).maybeSingle();
  loadedFromAccount = true;
  const styles = (data as { card_styles?: Record<string, CardStyleConfig> } | null)?.card_styles;
  if (styles && Object.keys(styles).length) {
    Object.entries(styles).forEach(([page, config]) => {
      localStorage.setItem(`xpenzy-card-style-${page}`, JSON.stringify(config));
    });
    window.dispatchEvent(new CustomEvent('xpenzy-card-color', { detail: {} }));
  }
};

// Unique section colours are the default; Home keeps brand green.
