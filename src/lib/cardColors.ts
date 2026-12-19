import { useEffect, useState } from 'react';

export const CARD_COLORS = [
  { id: 'green', label: 'Green', gradient: 'linear-gradient(135deg,#0f2a23,#18352e 45%,#214b40)' },
  { id: 'blue', label: 'Blue', gradient: 'linear-gradient(135deg,#0f2438,#173653 45%,#1d4a6b)' },
  { id: 'purple', label: 'Purple', gradient: 'linear-gradient(135deg,#241538,#34204f 45%,#452a66)' },
  { id: 'red', label: 'Red', gradient: 'linear-gradient(135deg,#2a1215,#3a1a1e 45%,#4a2226)' },
  { id: 'charcoal', label: 'Charcoal gold', gradient: 'linear-gradient(135deg,#171717,#26221c 45%,#3a3226)' },
  { id: 'teal', label: 'Teal', gradient: 'linear-gradient(135deg,#062a2a,#0b3d3d 45%,#115e59)' },
  { id: 'burgundy', label: 'Burgundy', gradient: 'linear-gradient(135deg,#2b0f1c,#45172c 45%,#5f1f3a)' },
  { id: 'slate', label: 'Slate', gradient: 'linear-gradient(135deg,#111827,#1f2937 45%,#334155)' },
] as const;

export type CardPage = 'home' | 'expenses' | 'income' | 'budget' | 'savings' | 'investments' | 'reports' | 'notes' | 'calendar';

export const CARD_PAGE_LABELS: Record<CardPage, string> = {
  home: 'Home', expenses: 'Expenses', income: 'Income', budget: 'Budgets',
  savings: 'Savings', investments: 'Investments', reports: 'Reports', notes: 'Notes', calendar: 'Calendar',
};

const DEFAULTS: Record<CardPage, string> = {
  home: 'green', expenses: 'red', income: 'green', budget: 'green',
  savings: 'blue', investments: 'purple', reports: 'charcoal', notes: 'teal', calendar: 'green',
};

export const getCardColor = (page: CardPage) =>
  localStorage.getItem(`xpenzy-card-color-${page}`) || DEFAULTS[page];

export const setCardColor = (page: CardPage, colorId: string) => {
  localStorage.setItem(`xpenzy-card-color-${page}`, colorId);
  window.dispatchEvent(new CustomEvent('xpenzy-card-color', { detail: { page, colorId } }));
};

export const useCardGradient = (page: CardPage) => {
  const [colorId, setColorId] = useState(() => getCardColor(page));
  useEffect(() => {
    const handler = (event: Event) => {
      const detail = (event as CustomEvent).detail;
      if (detail?.page === page) setColorId(detail.colorId);
    };
    window.addEventListener('xpenzy-card-color', handler);
    return () => window.removeEventListener('xpenzy-card-color', handler);
  }, [page]);
  return CARD_COLORS.find((c) => c.id === colorId)?.gradient || CARD_COLORS[0].gradient;
};
