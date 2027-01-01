export type PortfolioPeriod = 'month' | '3m' | '6m' | 'year';

export interface PortfolioPoint {
  dateKey: string;
  label: string;
  tooltipLabel: string;
}

const pad = (value: number) => String(value).padStart(2, '0');
export const portfolioDateKey = (date: Date) =>
  `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const monthShort = (date: Date) => MONTHS[date.getMonth()];
const monthYear = (date: Date) => `${monthShort(date)} ${date.getFullYear()}`;
const fullDate = (date: Date) => `${date.getDate()} ${monthShort(date)} ${date.getFullYear()}`;
const monthEnd = (year: number, month: number) => new Date(year, month + 1, 0);

export function portfolioPeriodLabel(period: PortfolioPeriod, today: Date): string {
  const year = today.getFullYear();
  const month = today.getMonth();
  if (period === 'month') return monthYear(today);
  if (period === 'year') return `Jan – Dec ${year}`;
  const count = period === '3m' ? 3 : 6;
  const start = new Date(year, month - (count - 1), 1);
  return `${monthYear(start)} – ${monthYear(today)}`;
}

export function portfolioPeriodPoints(period: PortfolioPeriod, today: Date): PortfolioPoint[] {
  const year = today.getFullYear();
  const month = today.getMonth();
  const todayKey = portfolioDateKey(today);

  if (period === 'month') {
    const lastDay = monthEnd(year, month).getDate();
    const days = Array.from(new Set([1, 8, 15, 22, lastDay, today.getDate()])).sort((a, b) => a - b);
    return days.map(day => {
      const date = new Date(year, month, day);
      const dateKey = portfolioDateKey(date);
      return {
        dateKey,
        label: dateKey === todayKey ? 'Today' : String(day),
        tooltipLabel: dateKey === todayKey ? `Today · ${fullDate(date)}` : fullDate(date),
      };
    });
  }

  if (period === 'year') {
    return Array.from({ length: 12 }, (_, index) => {
      const date = index === month ? today : monthEnd(year, index);
      return {
        dateKey: portfolioDateKey(date),
        label: monthShort(new Date(year, index, 1)),
        tooltipLabel: index === month ? `Today · ${fullDate(today)}` : monthYear(new Date(year, index, 1)),
      };
    });
  }

  const count = period === '3m' ? 3 : 6;
  const points: PortfolioPoint[] = [];
  for (let offset = count - 1; offset >= 1; offset -= 1) {
    const date = monthEnd(year, month - offset);
    points.push({ dateKey: portfolioDateKey(date), label: monthShort(date), tooltipLabel: monthYear(date) });
  }
  points.push({ dateKey: todayKey, label: 'Today', tooltipLabel: `Today · ${fullDate(today)}` });
  const end = monthEnd(year, month);
  if (portfolioDateKey(end) !== todayKey) {
    points.push({ dateKey: portfolioDateKey(end), label: monthShort(end), tooltipLabel: fullDate(end) });
  }
  return points;
}

export function portfolioExpectedValue(args: {
  period: PortfolioPeriod;
  pointDateKey: string;
  today: Date;
  actualToday: number;
  actualAtPoint: number | null;
  monthlyContribution: number;
}): number | null {
  const { period, pointDateKey, today, actualToday, actualAtPoint, monthlyContribution } = args;
  const todayKey = portfolioDateKey(today);
  if (pointDateKey <= todayKey) return actualAtPoint;
  if (period === 'year') {
    const [pointYear, pointMonth] = pointDateKey.split('-').map(Number);
    const monthsAhead = (pointYear - today.getFullYear()) * 12 + (pointMonth - 1 - today.getMonth());
    return Math.max(0, actualToday + monthlyContribution * Math.max(0, monthsAhead));
  }
  const [pointYear, pointMonth, pointDay] = pointDateKey.split('-').map(Number);
  const pointDate = new Date(pointYear, pointMonth - 1, pointDay);
  const daysAhead = Math.round((pointDate.getTime() - new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime()) / 86400000);
  return Math.max(0, actualToday + monthlyContribution * (daysAhead / 30.44));
}

/**
 * Average actual savings + investments added per month, over the
 * months in the window where money was actually added (or net
 * withdrawn). Empty months do not dilute a new user's monthly
 * pattern: Dec savings ₹7,000 + investments ₹3,000 = ₹10,000/month.
 */
export function averageMonthlyAdd(monthlyAdds: number[]): number {
  const active = monthlyAdds.filter(amount => amount !== 0);
  if (!active.length) return 0;
  return active.reduce((sum, amount) => sum + amount, 0) / active.length;
}
