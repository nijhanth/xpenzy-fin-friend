export interface ReportCategoryGroup<T extends { amount: number; date: string }> {
  name: string;
  value: number;
  count: number;
  pct: number;
  entries: T[];
}

const byDateDesc = <T extends { date: string }>(a: T, b: T) =>
  b.date.localeCompare(a.date);

/** Group the exact filtered expenses behind each Reports category row. */
export function groupReportExpenses<T extends { amount: number; date: string }>(
  expenses: T[],
  categoryOf: (expense: T) => string,
): ReportCategoryGroup<T>[] {
  const groups = new Map<string, T[]>();
  expenses.forEach((expense) => {
    const name = categoryOf(expense) || 'Other & Emergency';
    groups.set(name, [...(groups.get(name) || []), expense]);
  });
  const total = expenses.reduce((sum, expense) => sum + expense.amount, 0);
  return Array.from(groups.entries())
    .map(([name, entries]) => {
      const sorted = [...entries].sort(byDateDesc);
      const value = sorted.reduce((sum, expense) => sum + expense.amount, 0);
      return {
        name,
        value,
        count: sorted.length,
        pct: total ? Math.round((value / total) * 100) : 0,
        entries: sorted,
      };
    })
    .sort((a, b) => b.value - a.value || a.name.localeCompare(b.name));
}

/** Exact entries behind the donut's grouped "Other" slice. */
export function groupedOtherReportExpenses<T extends { amount: number; date: string }>(
  groups: ReportCategoryGroup<T>[],
  total: number,
  topCount = 5,
): ReportCategoryGroup<T> | null {
  const rest = groups.slice(topCount);
  if (rest.length === 0) return null;
  const entries = rest.flatMap((group) => group.entries).sort(byDateDesc);
  const value = entries.reduce((sum, expense) => sum + expense.amount, 0);
  return {
    name: 'Other',
    value,
    count: entries.length,
    pct: total ? Math.round((value / total) * 100) : 0,
    entries,
  };
}
