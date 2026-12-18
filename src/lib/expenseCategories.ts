export const DEFAULT_EXPENSE_CATEGORIES = [
  'Food',
  'Travel',
  'Shopping',
  'Bills',
  'Entertainment',
  'Health',
  'Education',
  'Other',
] as const;

export const PAYMENT_MODES = ['UPI', 'Cash', 'Card', 'Bank Transfer', 'Net Banking'] as const;
export type PaymentMode = (typeof PAYMENT_MODES)[number];

/** Recent categories first, then budget categories, then sensible defaults. */
export function mergeExpenseCategories(
  recent: Array<string | null | undefined>,
  budgetCategories: Array<string | null | undefined>,
  limit = 12,
): string[] {
  return [
    ...new Set(
      [...recent, ...budgetCategories, ...DEFAULT_EXPENSE_CATEGORIES]
        .map((category) => category?.trim())
        .filter(Boolean) as string[],
    ),
  ].slice(0, limit);
}
