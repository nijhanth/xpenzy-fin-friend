import type {
  InvestmentAssetDetails,
  InvestmentAssetEvent,
  InvestmentCompoundingFrequency,
  InvestmentEntry,
} from '../types/financial';

interface InvestmentLot {
  quantity: number;
  purchaseDate: string;
  annualInterestRate: number;
  compoundingFrequency: InvestmentCompoundingFrequency;
  maturityDate: string;
}

export interface InvestmentAssetMetrics {
  invested: number;
  currentValue: number;
  remainingQuantity: number;
  realizedProfitLoss: number;
  unrealizedProfitLoss: number;
  totalProfitLoss: number;
  totalAcquisitionCost: number;
  /** Cash put in minus sale/redemption proceeds received (not market growth). */
  netContributions: number;
  /** Overall (not per-year) return on totalAcquisitionCost. */
  returnPercentage: number;
  valuationDate: string | null;
  currentUnitPrice: number | null;
}

export interface InvestmentAssetPeriodMetrics {
  investedChange: number;
  /** Change in total profit (unrealised + realised) over the period. */
  profitLoss: number;
  /** Net cash added over the period: purchases minus sale proceeds. */
  netContributionsChange: number;
}

export interface InvestmentProfitSummary {
  /** Current value minus the invested basis still held. */
  unrealizedProfitLoss: number;
  /** Profit/loss already locked in by sales/redemptions. */
  realizedProfitLoss: number;
  /** The one profit definition used everywhere: unrealised + realised. */
  totalProfitLoss: number;
  /** Invested basis still held (denominator for the unrealised part). */
  remainingInvestedBasis: number;
  /** Everything ever put in, incl. redeemed/sold basis (return denominator). */
  totalInvestedBasis: number;
  /** Overall return, NOT per year: totalProfitLoss / totalInvestedBasis. */
  overallReturnPercentage: number;
}

/**
 * Single definition of investment profit for the whole app:
 *   unrealised = current value - invested basis still held
 *   total      = unrealised + realised (from sales/redemptions)
 *   overall return % = total / total invested basis (incl. redeemed/sold),
 *                      overall since start, never annualised/per-year.
 * Example: remaining invested 100k, current 110k, realised 5k
 *          -> unrealised 10k, total 15k.
 */
export function summarizeInvestmentProfit(input: {
  remainingInvestedBasis: number;
  currentValue: number;
  realizedProfitLoss: number;
  totalInvestedBasis?: number;
}): InvestmentProfitSummary {
  const remainingInvestedBasis = roundMoney(Number(input.remainingInvestedBasis || 0));
  const unrealizedProfitLoss = roundMoney(Number(input.currentValue || 0) - remainingInvestedBasis);
  const realizedProfitLoss = roundMoney(Number(input.realizedProfitLoss || 0));
  const totalProfitLoss = roundMoney(unrealizedProfitLoss + realizedProfitLoss);
  const totalInvestedBasis = roundMoney(
    input.totalInvestedBasis !== undefined && input.totalInvestedBasis > 0
      ? input.totalInvestedBasis
      : remainingInvestedBasis,
  );
  return {
    unrealizedProfitLoss,
    realizedProfitLoss,
    totalProfitLoss,
    remainingInvestedBasis,
    totalInvestedBasis,
    overallReturnPercentage: totalInvestedBasis > 0 ? totalProfitLoss / totalInvestedBasis * 100 : 0,
  };
}

const roundMoney = (value: number) => Math.round((value + Number.EPSILON) * 100) / 100;

const frequencyPeriods: Record<InvestmentCompoundingFrequency, number> = {
  daily: 365,
  monthly: 12,
  quarterly: 4,
  semiannual: 2,
  annual: 1,
  at_maturity: 1,
};

const yearFraction = (start: string, end: string) => {
  let cursor = new Date(`${start}T00:00:00Z`);
  const endDate = new Date(`${end}T00:00:00Z`);
  let fraction = 0;
  while (cursor < endDate) {
    const yearEnd = new Date(Date.UTC(cursor.getUTCFullYear() + 1, 0, 1));
    const intervalEnd = yearEnd < endDate ? yearEnd : endDate;
    const daysInYear = (yearEnd.getTime() - Date.UTC(cursor.getUTCFullYear(), 0, 1)) / 86_400_000;
    fraction += (intervalEnd.getTime() - cursor.getTime()) / 86_400_000 / daysInYear;
    cursor = intervalEnd;
  }
  return fraction;
};

const compoundValue = (principal: number, lot: InvestmentLot, asOfDate: string) => {
  const endDate = asOfDate < lot.maturityDate ? asOfDate : lot.maturityDate;
  const years = yearFraction(lot.purchaseDate, endDate);
  if (lot.compoundingFrequency === 'at_maturity') {
    return principal * (1 + lot.annualInterestRate / 100 * years);
  }
  const periods = frequencyPeriods[lot.compoundingFrequency];
  return principal * (1 + lot.annualInterestRate / 100 / periods) ** (periods * years);
};

export function calculateInvestmentAssetMetrics(
  investment: Pick<InvestmentEntry, 'type' | 'invested' | 'current'>,
  details: InvestmentAssetDetails,
  events: InvestmentAssetEvent[],
  asOfDate = new Date().toISOString().slice(0, 10),
): InvestmentAssetMetrics {
  const orderedEvents = events
    .filter(event => event.date <= asOfDate)
    .map((event, index) => ({ event, index }))
    .sort((a, b) => a.event.date.localeCompare(b.event.date)
      || (a.event.created_at ?? '').localeCompare(b.event.created_at ?? '')
      || a.index - b.index)
    .map(item => item.event);

  let remainingQuantity = 0;
  let remainingBasis = 0;
  let totalAcquisitionCost = 0;
  let netContributions = 0;
  let realizedProfitLoss = 0;
  let latestUnitPrice: number | null = null;
  let valuationDate: string | null = null;
  const fdLots: InvestmentLot[] = [];

  for (const event of orderedEvents) {
    if (event.event_type === 'dividend') {
      const amount = Number(event.total_value);
      if (!Number.isFinite(amount) || amount <= 0) throw new Error('Enter a valid dividend amount.');
      realizedProfitLoss += amount;
      netContributions -= amount;
      continue;
    }
    if (event.event_type === 'valuation') {
      if (event.unit_price === null || !Number.isFinite(event.unit_price) || event.unit_price < 0) {
        throw new Error('A valuation must include a valid non-negative unit price.');
      }
      latestUnitPrice = event.unit_price;
      valuationDate = event.date;
      continue;
    }

    const quantity = Number(event.quantity);
    const isPropertySpending = investment.type === 'Real Estate'
      && event.event_type === 'purchase' && quantity === 0
      && (event.notes || '').includes('__xpenzy_property_spending__:');
    if (!isPropertySpending && (!Number.isFinite(quantity) || quantity <= 0)) {
      throw new Error('Investment transactions must have a positive quantity.');
    }
    if (isPropertySpending) {
      const amount = Number(event.fees || 0);
      if (!Number.isFinite(amount) || amount <= 0) throw new Error('Enter a valid amount spent.');
      if ((event.notes || '').includes('__xpenzy_property_spending__:improvement')) {
        remainingBasis += amount;
        totalAcquisitionCost += amount;
        netContributions += amount;
        if (remainingQuantity > 0) latestUnitPrice = (latestUnitPrice ?? 0) + amount / remainingQuantity;
      } else {
        realizedProfitLoss -= amount;
      }
      continue;
    }

    if (event.event_type === 'opening' || event.event_type === 'purchase') {
      const fees = Number(event.fees || 0);
      const taxes = Number(event.taxes || 0);
      if (fees < 0 || taxes < 0 || !Number.isFinite(fees + taxes)) {
        throw new Error('Fees and taxes must be valid non-negative amounts.');
      }
      const grossCost = event.event_type === 'opening'
        ? Number(event.total_value)
        : quantity * Number(event.unit_price);
      if (!Number.isFinite(grossCost) || grossCost < 0) {
        throw new Error('Enter a valid purchase cost.');
      }
      const acquisitionCost = grossCost + fees + taxes;
      remainingQuantity += quantity;
      remainingBasis += acquisitionCost;
      totalAcquisitionCost += acquisitionCost;
      // Opening cost basis is an old holding, not cash added now.
      if (event.event_type === 'purchase') netContributions += acquisitionCost;
      if (event.unit_price !== null) latestUnitPrice = event.unit_price;

      if ((investment.type === 'FD' || investment.type === 'RD') && event.annual_interest_rate !== null
        && event.compounding_frequency && event.maturity_date) {
        const rate = Number(event.annual_interest_rate);
        if (!Number.isFinite(rate) || rate < 0 || event.maturity_date < event.date) {
          throw new Error('Enter a valid interest rate and maturity date.');
        }
        fdLots.push({
          quantity,
          purchaseDate: event.date,
          annualInterestRate: rate,
          compoundingFrequency: event.compounding_frequency,
          maturityDate: event.maturity_date,
        });
      }
      continue;
    }

    if (quantity > remainingQuantity + 1e-8) {
      throw new Error('The withdrawal quantity exceeds the available holding.');
    }
    const unitPrice = Number(event.unit_price);
    const fees = Number(event.fees || 0);
    const taxes = Number(event.taxes || 0);
    if (!Number.isFinite(unitPrice) || unitPrice < 0 || fees < 0 || taxes < 0) {
      throw new Error('Enter valid sale proceeds, fees, and taxes.');
    }
    const basisRemoved = remainingQuantity === 0 ? 0 : remainingBasis * (quantity / remainingQuantity);
    const saleProceeds = quantity * unitPrice - fees - taxes;
    realizedProfitLoss += saleProceeds - basisRemoved;
    netContributions -= saleProceeds;
    remainingBasis -= basisRemoved;
    remainingQuantity -= quantity;
    latestUnitPrice = unitPrice;

    if (investment.type === 'FD' || investment.type === 'RD') {
      const quantityRatio = remainingQuantity / (remainingQuantity + quantity);
      for (const lot of fdLots) lot.quantity *= quantityRatio;
    }
  }

  let currentValue = latestUnitPrice === null ? 0 : remainingQuantity * latestUnitPrice;
  if (investment.type === 'FD' || investment.type === 'RD') {
    const activeFds = fdLots.filter(lot => lot.quantity > 1e-8);
    const projectedValue = activeFds.reduce((sum, lot) => sum + compoundValue(lot.quantity, lot, asOfDate), 0);
    const tradeEvents = orderedEvents.filter(event => event.event_type === 'purchase' || event.event_type === 'sale' || event.event_type === 'opening');
    const lastTradeDate = tradeEvents[tradeEvents.length - 1]?.date;
    if (valuationDate === null || (lastTradeDate !== undefined && valuationDate < lastTradeDate)) {
      currentValue = projectedValue;
      latestUnitPrice = remainingQuantity > 0 ? projectedValue / remainingQuantity : null;
    } else {
      const projectedAtValuation = activeFds.reduce((sum, lot) => sum + compoundValue(lot.quantity, lot, valuationDate as string), 0);
      const valuationValue = remainingQuantity * (latestUnitPrice ?? 0);
      const valuationScale = projectedAtValuation > 0 ? valuationValue / projectedAtValuation : 1;
      currentValue = projectedValue * valuationScale;
      latestUnitPrice = remainingQuantity > 0 ? currentValue / remainingQuantity : null;
    }
  }

  if (investment.type === 'RD' && details.maturity_amount && details.maturity_date
    && asOfDate >= details.maturity_date && remainingQuantity > 0) {
    currentValue = Math.max(currentValue, Number(details.maturity_amount));
  }
  const invested = roundMoney(remainingBasis);
  currentValue = roundMoney(currentValue);
  const summary = summarizeInvestmentProfit({
    remainingInvestedBasis: invested,
    currentValue,
    realizedProfitLoss,
    totalInvestedBasis: totalAcquisitionCost,
  });

  return {
    invested,
    currentValue,
    remainingQuantity: Math.max(0, remainingQuantity),
    realizedProfitLoss: summary.realizedProfitLoss,
    unrealizedProfitLoss: summary.unrealizedProfitLoss,
    totalProfitLoss: summary.totalProfitLoss,
    totalAcquisitionCost: roundMoney(totalAcquisitionCost),
    netContributions: roundMoney(netContributions),
    returnPercentage: summary.overallReturnPercentage,
    valuationDate,
    currentUnitPrice: latestUnitPrice,
  };
}

export function calculateInvestmentAssetPeriodMetrics(
  investment: Pick<InvestmentEntry, 'type' | 'invested' | 'current'>,
  details: InvestmentAssetDetails,
  events: InvestmentAssetEvent[],
  previousPeriodEnd: string,
  periodEnd: string,
): InvestmentAssetPeriodMetrics {
  const previous = calculateInvestmentAssetMetrics(investment, details, events, previousPeriodEnd);
  const current = calculateInvestmentAssetMetrics(investment, details, events, periodEnd);
  return {
    investedChange: roundMoney(current.invested - previous.invested),
    // Change in (unrealised + realised): a sale alone moves profit from
    // unrealised to realised, so it adds ~0 here instead of double-counting.
    profitLoss: roundMoney(current.totalProfitLoss - previous.totalProfitLoss),
    netContributionsChange: roundMoney(current.netContributions - previous.netContributions),
  };
}

export function calculateInvestmentAssetEventRealizedProfitLoss(
  investment: Pick<InvestmentEntry, 'type' | 'invested' | 'current'>,
  details: InvestmentAssetDetails,
  events: InvestmentAssetEvent[],
  eventId: string,
) {
  const orderedEvents = events
    .map((event, index) => ({ event, index }))
    .sort((a, b) => a.event.date.localeCompare(b.event.date)
      || (a.event.created_at ?? '').localeCompare(b.event.created_at ?? '')
      || a.index - b.index)
    .map(item => item.event);
  const targetIndex = orderedEvents.findIndex(event => event.id === eventId);
  if (targetIndex < 0 || orderedEvents[targetIndex].event_type !== 'sale') return null;
  const priorProfit = calculateInvestmentAssetMetrics(investment, details, orderedEvents.slice(0, targetIndex)).realizedProfitLoss;
  const currentProfit = calculateInvestmentAssetMetrics(investment, details, orderedEvents.slice(0, targetIndex + 1)).realizedProfitLoss;
  return roundMoney(currentProfit - priorProfit);
}
