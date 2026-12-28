/** Short labels for My accounts: money now vs month flow vs budget plan. */
export interface BudgetExtraWarning {
  plan: number;
  income: number;
  extra: number;
  incomeMissing: boolean;
}

const num = (value: unknown) => {
  const parsed = Number(value || 0);
  return Number.isFinite(parsed) ? parsed : 0;
};

/** Budget plan above actual income received: extra comes from old balance. */
export function budgetExtraWarning(plan: number, income: number): BudgetExtraWarning | null {
  const safePlan = num(plan);
  const safeIncome = num(income);
  if (!(safePlan > safeIncome)) return null;
  return {
    plan: safePlan,
    income: safeIncome,
    extra: safePlan - safeIncome,
    incomeMissing: !(safeIncome > 0),
  };
}
