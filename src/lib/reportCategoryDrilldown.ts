export interface ReportCategoryGroup<T extends { amount: number; date: string }> {
  name: string;
  value: number;
  count: number;
  pct: number;
  entries: T[];
}

const byDateDesc = <T extends { date: string }>(a: T, b: T) =>
  b.date.localeCompare(a.date);

/**
 * Whole percentages that always add to 100 (largest-remainder method).
 * Independent Math.round calls can show 99% or 101% in a chart/legend.
 */
export function allocatePercentages(values: number[]): number[] {
  const total = values.reduce((sum, value) => sum + Math.max(0, value), 0);
  if (!total) return values.map(() => 0);
  const exact = values.map((value) => (Math.max(0, value) / total) * 100);
  const result = exact.map(Math.floor);
  let remaining = 100 - result.reduce((sum, value) => sum + value, 0);
  const order = exact
    .map((value, index) => ({ index, fraction: value - Math.floor(value), value: values[index] }))
    .sort((a, b) => b.fraction - a.fraction || b.value - a.value || a.index - b.index);
  for (const item of order) {
    if (remaining <= 0) break;
    result[item.index] += 1;
    remaining -= 1;
  }
  return result;
}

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
  const rows = Array.from(groups.entries())
    .map(([name, entries]) => {
      const sorted = [...entries].sort(byDateDesc);
      const value = sorted.reduce((sum, expense) => sum + expense.amount, 0);
      return { name, value, count: sorted.length, pct: 0, entries: sorted };
    })
    .sort((a, b) => b.value - a.value || a.name.localeCompare(b.name));
  const percentages = allocatePercentages(rows.map((row) => row.value));
  rows.forEach((row, index) => { row.pct = percentages[index]; });
  return rows;
}

/** Exact entries behind the donut's grouped "Other" slice. */
export function groupedOtherReportExpenses<T extends { amount: number; date: string }>(
  groups: ReportCategoryGroup<T>[],
  total: number,
  topCount = 5,
): ReportCategoryGroup<T> | null {
  const rest = groups.slice(topCount);
  // With only one category left, naming it is clearer than hiding it
  // behind a grouped "Other" slice.
  if (rest.length < 2) return null;
  const entries = rest.flatMap((group) => group.entries).sort(byDateDesc);
  const value = entries.reduce((sum, expense) => sum + expense.amount, 0);
  return {
    name: 'Other categories',
    value,
    count: entries.length,
    pct: total ? Math.round((value / total) * 100) : 0,
    entries,
  };
}
