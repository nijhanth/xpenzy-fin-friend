import React, { useState, useMemo, useEffect, useCallback, useRef } from 'react';
import { loadNotesOfflineFirst } from '@/lib/notesCache';
import { useCardGradient } from '@/lib/cardColors';
import { PieChart, Pie, Cell, XAxis, YAxis, ResponsiveContainer, Tooltip, Legend, AreaChart, Area, ReferenceLine } from 'recharts';
import { TrendingUp, Plus, DollarSign, Calendar, Target, Wallet, History, ChevronDown, ChevronUp, Sparkles, WalletCards, CircleDollarSign, CalendarDays, FileUp, CheckCircle2 } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { FormDialog } from '@/components/ui/form-dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Separator } from '@/components/ui/separator';
import { useFinancial } from '@/contexts/FinancialContext';
import { PAID_PLANS_NOT_OPEN, READ_ONLY_INVESTMENTS_COPY } from '@/lib/planLimits';
import { InvestmentForm } from '@/components/forms/InvestmentForm';
import { InvestmentTransactionForm } from '@/components/forms/InvestmentTransactionForm';
import { InvestmentAssetSetupForm } from '@/components/forms/InvestmentAssetSetupForm';
import { InvestmentAssetEventForm } from '@/components/forms/InvestmentAssetEventForm';
import { PropertyMoneyForm } from '@/components/forms/PropertyMoneyForm';
import { RdEquityInvestmentForm, RdEquityActionForm, type RdEquityKind } from '@/components/forms/RdEquityInvestmentForm';
import { AccountPicker } from '@/components/forms/AccountPicker';
import { getDefaultAccountId } from '@/lib/financialAccounts';
import { MarketRatesStrip } from '@/components/investments/MarketRatesStrip';
import { AIInsightsCard } from '@/components/ai/AIInsights';
import { EditDeleteMenu } from '@/components/ui/edit-delete-menu';
import { useToast } from '@/hooks/use-toast';
import { readFirstWorksheet } from '@/lib/xlsxReader';
import type { InvestmentAssetEventType, InvestmentEntry, InvestmentTransaction } from '@/types/financial';
import { calculateInvestmentAssetEventRealizedProfitLoss, calculateInvestmentAssetMetrics, calculateInvestmentAssetPeriodMetrics, summarizeInvestmentProfit } from '@/lib/investmentCalculations';
import { classifyStatementImport, isStatementImportedNotes, parseAngelOneSummary, parseMutualFundSummary, type ImportedMutualFund, type ImportedSummary } from '@/lib/investmentStatementImport';
import { Checkbox } from '@/components/ui/checkbox';
import { formatDisplayDate } from '@/lib/dateFormat';
import { AREA_UNIT_TO_SQFT, parseRealEstateDetails, propertySpendingKind, propertySpendingLabel, stripPropertyMarkers, stripRealEstateDetails, PROPERTY_RENT_MARKER } from '@/lib/realEstateDetails';
import { ReminderCompletionField } from '@/components/forms/ReminderCompletionField';
import { completeLinkedReminder } from '@/lib/reminderCompletion';
import { useAuth } from '@/contexts/AuthContext';
import { database } from '@/lib/database';

type FundSnapshot = { date: string; invested: number; current: number; units: number; transaction?: InvestmentTransaction };
type GrowthRange = '1m' | '3m' | '6m' | '1y' | 'all';

// India-only app: "today" is the IST calendar day, never the UTC day
// (UTC flips at 5:30am IST, so early-morning entries got yesterday's date).
const istToday = () => {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(new Date());
  const part = (type: string) => parts.find(item => item.type === type)?.value ?? '';
  return `${part('year')}-${part('month')}-${part('day')}`;
};

// On touch devices the keyboard covers the lower half of the dialog;
// keep the focused field visible inside the scrollable body.
const scrollFocusedFieldIntoView = (event: React.FocusEvent) => {
  const target = event.target as HTMLElement;
  if (!target.matches('input, textarea, select')) return;
  if (!window.matchMedia?.('(pointer: coarse)').matches) return;
  window.setTimeout(() => target.scrollIntoView({ block: 'center', behavior: 'smooth' }), 300);
};
const statementSnapshotPrefix = 'Statement snapshot:';
const statementContributionNotes = (date: string) => `Statement contribution: actual contribution for ${date}`;
const isStatementImportedInvestment = (notes?: string) => isStatementImportedNotes(notes);
/** Received amount the user entered for a statement-confirmed redemption. */
const statementRedeemProceedsFromNotes = (notes?: string | null) => {
  const value = notes?.match(/redeem-proceeds=(-?\d+(?:\.\d+)?)/)?.[1];
  return value === undefined ? undefined : Number(value);
};
const estimateUnrecordedContribution = (
  investmentId: string | undefined,
  statementDate: string,
  invested: number,
  transactions: InvestmentTransaction[],
  baseInvested: number,
) => {
  if (!investmentId) return 0;
  const investmentTransactions = transactions.filter(transaction => transaction.investment_id === investmentId);
  const previousSnapshot = investmentTransactions
    .filter(transaction => transaction.notes?.startsWith(statementSnapshotPrefix) && transaction.date < statementDate)
    .sort((a, b) => b.date.localeCompare(a.date))[0];
  if (!previousSnapshot) return 0;

  const previousInvested = readStatementSnapshot(previousSnapshot, baseInvested).invested;
  const alreadyRecorded = investmentTransactions
    .filter(transaction => transaction.date > previousSnapshot.date && transaction.date <= statementDate
      && !transaction.notes?.startsWith(statementSnapshotPrefix))
    .reduce((sum, transaction) => sum + Number(transaction.amount || 0), 0);
  return Math.max(0, invested - previousInvested - alreadyRecorded);
};
const redeemedDateFromNotes = (notes?: string) => notes?.match(/REDEEMED:\s*(\d{4}-\d{2}-\d{2})/)?.[1];
const realizedProfitLossFromNotes = (notes?: string) => {
  const value = notes?.match(/realized=(-?\d+(?:\.\d+)?)/)?.[1];
  return value === undefined ? undefined : Number(value);
};
const redemptionProceedsFromNotes = (notes?: string) => {
  const value = notes?.match(/Manual redemption: proceeds=(-?\d+(?:\.\d+)?)/)?.[1];
  return value === undefined ? undefined : Number(value);
};
/**
 * Change in TOTAL profit (unrealised + realised) caused by one legacy
 * transaction. A redemption's profit_loss field reverses the unrealised
 * profit already counted (partial: -realised; full: -unrealised before),
 * so adding the realised amount back gives the true change (~0 for a
 * partial redemption at current value) instead of counting it twice.
 */
const legacyTransactionTotalProfitDelta = (transaction: InvestmentTransaction) =>
  Number(transaction.profit_loss || 0) + (realizedProfitLossFromNotes(transaction.notes) ?? 0);

function readStatementSnapshot(transaction: { date: string; amount: number; profit_loss?: number; notes?: string }, baseInvested: number): FundSnapshot {
  const storedValues = transaction.notes?.match(/kind=(basis|period);\s*invested=(-?\d+(?:\.\d+)?);\s*current=(-?\d+(?:\.\d+)?);\s*units=(-?\d+(?:\.\d+)?)/);
  if (storedValues) {
    return { date: transaction.date, invested: Number(storedValues[2]), current: Number(storedValues[3]), units: Number(storedValues[4]), transaction: transaction as InvestmentTransaction };
  }
  const invested = baseInvested + Number(transaction.amount || 0);
  return {
    date: transaction.date,
    invested,
    current: invested + Number(transaction.profit_loss || 0),
    units: 0,
    transaction: transaction as InvestmentTransaction,
  };
}

// Investment type colors
const INVESTMENT_COLORS: Record<string, string> = {
  'Stocks': 'hsl(142, 76%, 36%)',
  'Equity': 'hsl(142, 76%, 36%)',
  'ETF': 'hsl(160, 84%, 39%)',
  'RD': 'hsl(340, 82%, 52%)',
  'Mutual Funds': 'hsl(199, 89%, 48%)',
  'Mutual Fund': 'hsl(199, 89%, 48%)',
  'Bonds': 'hsl(262, 83%, 58%)',
  'Real Estate': 'hsl(25, 95%, 53%)',
  'Crypto': 'hsl(45, 93%, 47%)',
  'Gold': 'hsl(43, 74%, 66%)',
  'Silver': 'hsl(210, 8%, 62%)',
  'Fixed Deposit': 'hsl(340, 82%, 52%)',
  'FD': 'hsl(340, 82%, 52%)',
  'PPF': 'hsl(173, 80%, 40%)',
  'NPS': 'hsl(221, 83%, 53%)',
  'Other': 'hsl(0, 0%, 45%)',
};

const formatCurrency = (amount: number) => new Intl.NumberFormat('en-IN', {
  style: 'currency', currency: 'INR',
  // Whole rupees stay clean; paise (e.g. share price ₹18.47) must show.
  minimumFractionDigits: Number.isInteger(Math.round(amount * 100) / 100) ? 0 : 2,
  maximumFractionDigits: 2,
}).format(amount);
const formatSignedCurrency = (amount: number) =>
  `${amount > 0 ? '+' : amount < 0 ? '−' : ''}${formatCurrency(Math.abs(amount))}`;

/** Notes written by imports/encodings are for the app, not for people. */
const visibleNote = (notes?: string | null) => {
  notes = stripPropertyMarkers(stripRealEstateDetails(notes));
  if (!notes) return '';
  if (/kind=|invested=|units=|lifetime gain\/loss|Statement snapshot:|Imported from/i.test(notes)) return '';
  return notes;
};

const humanizeEnum = (value?: string | null) =>
  value ? value.replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase()) : '';

// Custom Tooltip for Allocation Chart
const AllocationTooltip = ({ active, payload }: any) => {
  if (active && payload && payload.length) {
    const data = payload[0].payload;
    return (
      <div className="bg-card/95 backdrop-blur-sm border border-border rounded-lg p-3 shadow-xl">
        <div className="flex items-center gap-2 mb-2">
          <div 
            className="w-3 h-3 rounded-full" 
            style={{ backgroundColor: data.color }}
          />
          <span className="font-semibold text-foreground">{data.name}</span>
        </div>
        <div className="space-y-1 text-sm">
          <div className="flex justify-between gap-4">
            <span className="text-muted-foreground">Value:</span>
            <span className="font-medium text-foreground">₹{data.value.toLocaleString()}</span>
          </div>
          <div className="flex justify-between gap-4">
            <span className="text-muted-foreground">Allocation:</span>
            <span className="font-medium text-investment">{data.percentage.toFixed(1)}%</span>
          </div>
        </div>
      </div>
    );
  }
  return null;
};

// Custom Legend for Allocation Chart
const AllocationLegend = ({ payload }: any) => {
  if (!payload || payload.length === 0) return null;
  
  return (
    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 mt-4 px-2">
      {payload.map((entry: any, index: number) => (
        <div key={index} className="flex items-center gap-2 p-2 rounded-lg bg-secondary/30 hover:bg-secondary/50 transition-colors">
          <div 
            className="w-3 h-3 rounded-full flex-shrink-0" 
            style={{ backgroundColor: entry.color }}
          />
          <div className="min-w-0 flex-1">
            <p className="text-xs font-medium text-foreground truncate">{entry.value}</p>
            <p className="text-xs text-muted-foreground">{entry.payload.percentage.toFixed(1)}%</p>
          </div>
        </div>
      ))}
    </div>
  );
};

// Custom Tooltip for Growth Chart
const GrowthTooltip = ({ active, payload, label }: any) => {
  if (active && payload && payload.length) {
    const data = payload[0].payload;
    return (
      <div className="bg-card/95 backdrop-blur-sm border border-border rounded-lg p-3 shadow-xl min-w-[160px]">
        <p className="text-xs text-muted-foreground mb-2">{label}</p>
        <div className="space-y-1">
          <div className="flex justify-between gap-4">
            <span className="text-sm text-muted-foreground">Portfolio Value:</span>
            <span className="text-sm font-semibold text-investment">₹{data.value.toLocaleString()}</span>
          </div>
          {data.addedChange !== undefined && (
            <div className="flex justify-between gap-4">
              <span className="text-sm text-muted-foreground">You added (net):</span>
              <span className="text-sm font-medium text-foreground">{formatSignedCurrency(data.addedChange)}</span>
            </div>
          )}
          {data.marketChange !== undefined && (
            <div className="flex justify-between gap-4">
              <span className="text-sm text-muted-foreground">Market gain/loss:</span>
              <span className={`text-sm font-medium ${data.marketChange >= 0 ? 'text-success' : 'text-destructive'}`}>
                {formatSignedCurrency(data.marketChange)}
              </span>
            </div>
          )}
        </div>
      </div>
    );
  }
  return null;
};

export const Investments = () => {
  const { data, isLoading: isFinancialLoading, getInvestmentTransactions: getTransactions, getInvestmentLimit, withdrawFromInvestment, deleteInvestment, deleteInvestmentTransaction, deleteInvestmentAssetEvent, addInvestment, addInvestmentTransaction, updateInvestmentEntry, updateInvestmentTransaction, refreshInvestmentTransactions, refreshBudgets } = useFinancial();
  const cardGradient = useCardGradient('investments');
  const { user } = useAuth();
  const [investmentLimit, setInvestmentLimit] = useState<number | null>(null);
  const [investmentLimitLoaded, setInvestmentLimitLoaded] = useState(false);
  useEffect(() => {
    let active = true;
    setInvestmentLimitLoaded(false);
    if (!user?.id) return () => { active = false; };
    void getInvestmentLimit().then(limit => {
      if (active) setInvestmentLimit(limit);
    }).catch(error => {
      console.error('Could not load investment limit:', error);
      if (active) setInvestmentLimit(0);
    }).finally(() => {
      if (active) setInvestmentLimitLoaded(true);
    });
    return () => { active = false; };
  }, [user?.id, getInvestmentLimit]);
  const manageableInvestmentIds = useMemo(() => {
    if (!investmentLimitLoaded || investmentLimit === null) return new Set<string>();
    const orderedInvestments = [...data.investments].sort((a, b) => {
      const createdAtDifference = String(a.created_at ?? '').localeCompare(String(b.created_at ?? ''));
      return createdAtDifference || a.id.localeCompare(b.id);
    });
    return new Set(orderedInvestments.slice(0, investmentLimit).map(investment => investment.id));
  }, [data.investments, investmentLimit, investmentLimitLoaded]);
  const hasRestrictedInvestments = investmentLimitLoaded
    && investmentLimit !== null && data.investments.length > investmentLimit;
  const hasReachedInvestmentLimit = investmentLimitLoaded
    && investmentLimit !== null && data.investments.length >= investmentLimit;
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [addInvestmentDialogOpen, setAddInvestmentDialogOpen] = useState(false);
  const [selectedAddInvestmentType, setSelectedAddInvestmentType] = useState<InvestmentEntry['type'] | null>(null);
  const [assetSetupOpen, setAssetSetupOpen] = useState(false);
  const [assetSetupInitialType, setAssetSetupInitialType] = useState<InvestmentEntry['type']>('Stocks');
  const [assetSetupTarget, setAssetSetupTarget] = useState<InvestmentEntry | null>(null);
  const [assetEventDialog, setAssetEventDialog] = useState<{
    investment: InvestmentEntry;
    eventType: 'purchase' | 'sale' | 'valuation';
  } | null>(null);
  const [propertyMoneyDialog, setPropertyMoneyDialog] = useState<{
    investment: InvestmentEntry;
    mode: 'spending' | 'rent';
    editingEvent?: import('@/types/financial').InvestmentAssetEvent | null;
  } | null>(null);
  const [editingAssetEvent, setEditingAssetEvent] = useState<{
    investment: InvestmentEntry;
    event: import('@/types/financial').InvestmentAssetEvent;
  } | null>(null);
  
  const [editingEntry, setEditingEntry] = useState<string | null>(null);
  const [rdEquityOpen, setRdEquityOpen] = useState(false);
  const [rdEquityKind, setRdEquityKind] = useState<RdEquityKind>('equity');
  const [rdEquityEditing, setRdEquityEditing] = useState<InvestmentEntry | null>(null);
  const [rdEquityAction, setRdEquityAction] = useState<{ investment: InvestmentEntry; mode: 'installment' | 'close' | 'dividend' } | null>(null);
  const [importPreview, setImportPreview] = useState<ImportedSummary | null>(null);
  
  const { toast } = useToast();
  // Only expense/savings links occupy a reminder. Investment contributions
  // are monthly history, so the same MF reminder can link many months/funds.
  const occupiedReminderIds = useMemo(() => new Set([
    ...data.expenses.map(item => item.linkedNoteId).filter((id): id is string => !!id),
    ...data.savingsTransactions.map(item => item.linked_note_id).filter((id): id is string => !!id),
  ]), [data.expenses, data.savingsTransactions]);
  const importReminderExclusions = useMemo(() => {
    const exclusions = new Map<string, ReadonlySet<string>>();
    if (!importPreview) return exclusions;
    for (const holding of importPreview.holdings) {
      exclusions.set(`${holding.type}:${holding.name}`, occupiedReminderIds);
    }
    return exclusions;
  }, [importPreview, occupiedReminderIds]);
  const [reminderTitles, setReminderTitles] = useState<Record<string, string>>({});
  useEffect(() => {
    let cancelled = false;
    void loadNotesOfflineFirst()
      .then((items: Array<{ id: string; title: string }>) => {
        if (!cancelled) setReminderTitles(Object.fromEntries(items.map((item) => [item.id, item.title])));
      })
      .catch(() => { /* history simply shows no reminder name */ });
    return () => { cancelled = true; };
  }, []);
  const [transactionFormOpen, setTransactionFormOpen] = useState(false);
  const [currentInvestment, setCurrentInvestment] = useState<{
    id: string;
    name: string;
  } | null>(null);
  const [editingTransaction, setEditingTransaction] = useState<string | null>(null);
  const [expandedInvestments, setExpandedInvestments] = useState<Set<string>>(new Set());
  const [historyYear, setHistoryYear] = useState(String(new Date().getFullYear()));
  const [historyMonth, setHistoryMonth] = useState(String(new Date().getMonth() + 1));
  const [importDialogOpen, setImportDialogOpen] = useState(false);
  const [isImporting, setIsImporting] = useState(false);
  const [importProgress, setImportProgress] = useState('');
  const [statementSource, setStatementSource] = useState<'Groww' | 'Angel One'>('Groww');
  const [importError, setImportError] = useState('');
  // Batch 4 preview safeguards: a missing statement date must be picked by
  // the user, and funds absent from the statement are marked redeemed only
  // after an explicit tick, with the amount actually received entered.
  const [statementDateMissing, setStatementDateMissing] = useState(false);
  const [confirmImportRedemptions, setConfirmImportRedemptions] = useState(false);
  const [importRedemptionAmounts, setImportRedemptionAmounts] = useState<Record<string, string>>({});
  const resetImportPreview = useCallback(() => {
    setImportPreview(null);
    setImportError('');
    setStatementDateMissing(false);
    setConfirmImportRedemptions(false);
    setImportRedemptionAmounts({});
  }, []);
  // New / Updated / Skipped / Will be marked redeemed, computed from the
  // same holdings the import will save. Last value/date per existing fund
  // come from its latest non-zero statement snapshot (consistent pair).
  const classifyForPreview = useCallback((holdings: ImportedMutualFund[], statementDate = '') =>
    classifyStatementImport(holdings, data.investments.map(investment => {
      const snapshots = data.investmentTransactions
        .filter(transaction => transaction.investment_id === investment.id && transaction.notes?.startsWith(statementSnapshotPrefix))
        .map(transaction => readStatementSnapshot(transaction, Number(investment.initial_invested || 0)))
        .sort((a, b) => a.date.localeCompare(b.date));
      const lastNonZero = [...snapshots].reverse().find(snapshot => snapshot.current > 0 || snapshot.invested > 0);
      return {
        name: investment.name,
        type: investment.type,
        notes: investment.notes,
        invested: Number(investment.invested || 0),
        current: Number(investment.current || 0),
        linkedReminderId: investment.linked_note_id || '',
        lastValue: lastNonZero?.current ?? Number(investment.current || 0),
        lastValueDate: lastNonZero?.date
          || investment.notes?.match(/Value as of (\d{4}-\d{2}-\d{2})/)?.[1]
          || snapshots[snapshots.length - 1]?.date
          || investment.date,
      };
    }), statementDate), [data.investments, data.investmentTransactions]);
  const importClassification = useMemo(
    () => (importPreview ? classifyForPreview(importPreview.holdings, importPreview.asOfDate) : null),
    [importPreview, classifyForPreview],
  );
  const importRedemptionKey = (fund: { type: string; name: string }) =>
    `${fund.type}:${fund.name.trim().toLowerCase()}`;
  const importRedemptionAmountError = (fund: { type: string; name: string }) => {
    const raw = importRedemptionAmounts[importRedemptionKey(fund)];
    if (raw === undefined || raw.trim() === '') return 'Enter the amount received (₹0 or more).';
    const amount = Number(raw);
    return Number.isFinite(amount) && amount >= 0 && amount <= 1_000_000_000
      ? '' : 'Enter the amount received between ₹0 and ₹1,000,000,000.';
  };
  const importDateError = !importPreview ? ''
    : !importPreview.asOfDate ? 'Pick the statement date to continue.'
    : importPreview.asOfDate > istToday() ? 'Statement date cannot be in the future.'
    : '';
  const importRedemptionsBlocked = Boolean(importClassification?.redeemedFunds.length)
    && confirmImportRedemptions
    && importClassification.redeemedFunds.some(fund => importRedemptionAmountError(fund));
  const [redemptionTarget, setRedemptionTarget] = useState<InvestmentEntry | null>(null);
  const [redemptionDate, setRedemptionDate] = useState(istToday());
  const [redemptionProceeds, setRedemptionProceeds] = useState('');
  const [redemptionMode, setRedemptionMode] = useState<'partial' | 'full'>('partial');
  const [redemptionInvested, setRedemptionInvested] = useState('');
  const [redemptionError, setRedemptionError] = useState('');
  const [redemptionAccountId, setRedemptionAccountId] = useState<string | null>(null);
  const [editingRedemption, setEditingRedemption] = useState<InvestmentTransaction | null>(null);
  const [editingRedemptionDate, setEditingRedemptionDate] = useState('');
  const [editingRedemptionProceeds, setEditingRedemptionProceeds] = useState('');
  const [editingRedemptionAccountId, setEditingRedemptionAccountId] = useState<string | null>(null);
  const [isRedeeming, setIsRedeeming] = useState(false);
  const [growthRange, setGrowthRange] = useState<GrowthRange>('1m');
  const [redemptionFieldError, setRedemptionFieldError] = useState<{ fieldId: string; message: string } | null>(null);
  const [isSavingEditRedemption, setIsSavingEditRedemption] = useState(false);
  const [editRedemptionError, setEditRedemptionError] = useState<{ fieldId: string; message: string } | null>(null);
  const editRedemptionLockRef = useRef(false);
  const redemptionSnapshotRef = useRef('');
  const latestRedemptionSnapshotRef = useRef('');
  const editRedemptionSnapshotRef = useRef('');
  const latestEditRedemptionSnapshotRef = useRef('');
  latestRedemptionSnapshotRef.current = JSON.stringify([redemptionDate, redemptionProceeds, redemptionMode, redemptionInvested, redemptionAccountId]);
  latestEditRedemptionSnapshotRef.current = JSON.stringify([editingRedemptionDate, editingRedemptionProceeds, editingRedemptionAccountId]);
  const isRedemptionDirty = Boolean(redemptionSnapshotRef.current) && latestRedemptionSnapshotRef.current !== redemptionSnapshotRef.current;
  const isEditRedemptionDirty = Boolean(editRedemptionSnapshotRef.current) && latestEditRedemptionSnapshotRef.current !== editRedemptionSnapshotRef.current;
  useEffect(() => {
    if (!redemptionTarget) return;
    setRedemptionFieldError(null);
    const timer = window.setTimeout(() => { redemptionSnapshotRef.current = latestRedemptionSnapshotRef.current; }, 0);
    return () => window.clearTimeout(timer);
  }, [redemptionTarget]);
  useEffect(() => {
    if (!editingRedemption) return;
    setEditRedemptionError(null);
    const timer = window.setTimeout(() => { editRedemptionSnapshotRef.current = latestEditRedemptionSnapshotRef.current; }, 0);
    return () => window.clearTimeout(timer);
  }, [editingRedemption]);
  useEffect(() => {
    if (importError) document.getElementById('import-statement-error')?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }, [importError]);
  const failRedemption = (fieldId: string, message: string) => {
    setRedemptionError('');
    setRedemptionFieldError({ fieldId, message });
    window.setTimeout(() => {
      const element = document.getElementById(fieldId);
      element?.scrollIntoView({ block: 'center', behavior: 'smooth' });
      element?.focus({ preventScroll: true });
    }, 50);
  };
  const redemptionErrorFor = (fieldId: string) => redemptionFieldError?.fieldId === fieldId
    ? <p role="alert" className="text-xs font-medium text-destructive">{redemptionFieldError.message}</p>
    : null;

  const investmentAssetMetrics = useMemo(() => {
    const metrics = new Map<string, ReturnType<typeof calculateInvestmentAssetMetrics>>();
    for (const details of data.investmentAssetDetails) {
      const investment = data.investments.find(item => item.id === details.investment_id);
      if (!investment) continue;
      const events = data.investmentAssetEvents.filter(event => event.investment_id === investment.id);
      metrics.set(investment.id, calculateInvestmentAssetMetrics(investment, details, events));
    }
    return metrics;
  }, [data.investments, data.investmentAssetDetails, data.investmentAssetEvents]);

  const todayKeyForTotals = (() => { const now = new Date(); return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`; })();
  const scheduledHoldings = data.investments.filter(investment => investment.date > todayKeyForTotals);

  /**
   * One profit definition per holding (see summarizeInvestmentProfit):
   * unrealised = current - invested still held; total = unrealised + realised.
   * Overall return % uses total invested basis incl. sold/redeemed, not per year.
   */
  const holdingProfit = useCallback((investment: InvestmentEntry) => {
    const metrics = investmentAssetMetrics.get(investment.id);
    if (metrics) {
      return summarizeInvestmentProfit({
        remainingInvestedBasis: metrics.invested,
        currentValue: metrics.currentValue,
        realizedProfitLoss: metrics.realizedProfitLoss,
        totalInvestedBasis: metrics.totalAcquisitionCost,
      });
    }
    const transactions = data.investmentTransactions.filter(
      transaction => transaction.investment_id === investment.id && transaction.date <= todayKeyForTotals,
    );
    const manualRedemptions = transactions.filter(transaction => transaction.notes?.startsWith('Manual redemption:'));
    // Fully redeemed via statement import: realised result is the amount
    // received the user entered in the preview; older imports without one
    // fall back to the last non-zero snapshot's current value (estimate).
    const snapshots = transactions
      .filter(transaction => transaction.notes?.startsWith(statementSnapshotPrefix))
      .map(transaction => readStatementSnapshot(transaction, Number(investment.initial_invested || 0)))
      .sort((a, b) => a.date.localeCompare(b.date));
    const lastNonZeroSnapshot = [...snapshots].reverse().find(snapshot => snapshot.current > 0 || snapshot.invested > 0);
    if (redeemedDateFromNotes(investment.notes) && Number(investment.invested || 0) === 0
      && Number(investment.current || 0) === 0 && manualRedemptions.length === 0 && lastNonZeroSnapshot) {
      const received = statementRedeemProceedsFromNotes(investment.notes)
        ?? statementRedeemProceedsFromNotes(snapshots[snapshots.length - 1]?.transaction?.notes)
        ?? lastNonZeroSnapshot.current;
      return summarizeInvestmentProfit({
        remainingInvestedBasis: 0,
        currentValue: 0,
        realizedProfitLoss: received - lastNonZeroSnapshot.invested,
        totalInvestedBasis: lastNonZeroSnapshot.invested,
      });
    }
    const realizedProfitLoss = manualRedemptions.reduce(
      (sum, transaction) => sum + (realizedProfitLossFromNotes(transaction.notes) ?? 0), 0,
    );
    const redeemedBasis = manualRedemptions.reduce(
      (sum, transaction) => sum + Math.max(0, -Number(transaction.amount || 0)), 0,
    );
    return summarizeInvestmentProfit({
      remainingInvestedBasis: Number(investment.invested || 0),
      currentValue: Number(investment.current || 0),
      realizedProfitLoss,
      totalInvestedBasis: Number(investment.invested || 0) + redeemedBasis
        || Number(investment.initial_invested || 0),
    });
  }, [data.investmentTransactions, investmentAssetMetrics, todayKeyForTotals]);

  /**
   * Portfolio snapshot at a date: current value, invested basis still held,
   * and net cash you have added (contributions minus withdrawal proceeds).
   * Value change over any period = net cash added + market gain/loss, so
   * contributions are never counted as growth and a redemption (cash out at
   * current value) is not counted as a loss or a second profit.
   */
  const portfolioSnapshotAt = useCallback((dateKey: string) => {
    let value = 0;
    let invested = 0;
    let netAdded = 0;
    for (const investment of data.investments) {
      if (investment.date > dateKey) continue;
      const details = data.investmentAssetDetails.find(item => item.investment_id === investment.id);
      const assetEvents = data.investmentAssetEvents.filter(event => event.investment_id === investment.id);
      if (details && assetEvents.some(event => event.date <= dateKey)) {
        const metrics = calculateInvestmentAssetMetrics(investment, details, assetEvents, dateKey);
        value += metrics.currentValue;
        invested += metrics.invested;
        netAdded += metrics.netContributions;
        continue;
      }
      const allTransactions = data.investmentTransactions.filter(item => item.investment_id === investment.id);
      const transactions = allTransactions
        .filter(item => item.date <= dateKey)
        .sort((a, b) => a.date.localeCompare(b.date));
      if (allTransactions.length === 0) {
        invested += Number(investment.invested || 0);
        value += Number(investment.current || 0);
        netAdded += Number(investment.invested || 0);
        continue;
      }
      const base = Number(investment.initial_invested || 0);
      let runningInvested = base;
      let runningValue = base;
      let runningNetAdded = base;
      for (const transaction of transactions) {
        const amount = Number(transaction.amount || 0);
        const proceeds = redemptionProceedsFromNotes(transaction.notes)
          ?? statementRedeemProceedsFromNotes(transaction.notes);
        // Statement snapshot with invested dropping = redemption inside the
        // statement; without an entered received amount, proceeds are
        // approx. the redeemed share of value then (estimate).
        const cashChange = proceeds !== undefined
          ? -proceeds
          : transaction.notes?.startsWith(statementSnapshotPrefix) && amount < 0 && runningInvested > 0
            ? amount * Math.max(0, runningValue) / runningInvested
            : amount;
        runningNetAdded += cashChange;
        runningInvested += amount;
        runningValue += amount + Number(transaction.profit_loss || 0);
      }
      invested += runningInvested;
      value += runningValue;
      netAdded += runningNetAdded;
    }
    return { value, invested, netAdded };
  }, [data.investments, data.investmentTransactions, data.investmentAssetDetails, data.investmentAssetEvents]);

  // Calculate allocation data from investments (scheduled/future holdings excluded)
  const allocationData = useMemo(() => {
    const currentHoldings = data.investments.filter(inv => inv.date <= todayKeyForTotals);
    if (currentHoldings.length === 0) return [];
    const typeMap = new Map<string, number>();
    let totalValue = 0;
    currentHoldings.forEach(inv => {
      const type = inv.type === 'Custom' && inv.customType ? inv.customType : inv.type || 'Other';
      const currentVal = Number(inv.current || 0);
      typeMap.set(type, (typeMap.get(type) || 0) + currentVal);
      totalValue += currentVal;
    });
    if (totalValue === 0) return [];
    return Array.from(typeMap.entries())
      .filter(([, value]) => value > 0)
      .map(([name, value]) => ({
        name,
        value,
        color: INVESTMENT_COLORS[name] || INVESTMENT_COLORS['Other'],
        percentage: (value / totalValue) * 100,
      }))
      .sort((a, b) => b.value - a.value);
  }, [data.investments, todayKeyForTotals]);

  // Portfolio value over time, split into money you added vs market gain/loss.
  const growthData = useMemo(() => {
    const eventDates = [
      ...data.investments.map(item => item.date),
      ...data.investmentTransactions.map(item => item.date),
      ...data.investmentAssetEvents.map(item => item.date),
    ].filter(date => date && date <= todayKeyForTotals).sort();
    if (!eventDates.length) return [];

    const today = new Date();
    today.setHours(0, 0, 0, 0);
    let startDate = new Date(today);
    if (growthRange === 'all') {
      const first = new Date(`${eventDates[0]}T00:00:00`);
      startDate = new Date(first.getFullYear(), first.getMonth(), 1);
    } else {
      const months = growthRange === '1m' ? 1 : growthRange === '3m' ? 3 : growthRange === '6m' ? 6 : 12;
      startDate.setMonth(startDate.getMonth() - months);
    }

    const dates: Date[] = [];
    if (growthRange === 'all' || growthRange === '1y') {
      const cursor = new Date(startDate.getFullYear(), startDate.getMonth(), 1);
      while (cursor <= today) {
        dates.push(new Date(cursor));
        cursor.setMonth(cursor.getMonth() + 1);
      }
    } else {
      const stepDays = growthRange === '6m' ? 7 : growthRange === '3m' ? 3 : 1;
      const cursor = new Date(startDate);
      while (cursor <= today) {
        dates.push(new Date(cursor));
        cursor.setDate(cursor.getDate() + stepDays);
      }
    }
    if (!dates.length || dates[dates.length - 1].getTime() !== today.getTime()) dates.push(today);

    let previous: { value: number; netAdded: number } | null = null;
    return dates.map((date) => {
      const dateKey = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
      const snapshot = portfolioSnapshotAt(dateKey);
      const label = growthRange === 'all' || growthRange === '1y'
        ? date.toLocaleDateString('en-IN', { month: 'short', year: '2-digit' })
        : date.toLocaleDateString('en-IN', { month: 'short', day: 'numeric' });
      const addedChange = previous ? snapshot.netAdded - previous.netAdded : 0;
      const valueChange = previous ? snapshot.value - previous.value : 0;
      const point = {
        date: label,
        value: snapshot.value,
        netAdded: snapshot.netAdded,
        change: valueChange,
        addedChange,
        marketChange: valueChange - addedChange,
      };
      previous = snapshot;
      return point;
    });
  }, [data.investments, data.investmentTransactions, data.investmentAssetEvents, growthRange, portfolioSnapshotAt, todayKeyForTotals]);

  // Average portfolio value over the chart points shown (reference line).
  const avgPortfolioValue = useMemo(() => {
    if (growthData.length === 0) return 0;
    return Math.round(growthData.reduce((sum, d) => sum + d.value, 0) / growthData.length);
  }, [growthData]);

  // Portfolio totals: scheduled (future-dated) holdings are excluded.
  const currentHoldings = data.investments.filter(investment => investment.date <= todayKeyForTotals);
  const portfolioProfit = currentHoldings.reduce((totals, investment) => {
    const summary = holdingProfit(investment);
    return {
      invested: totals.invested + summary.remainingInvestedBasis,
      current: totals.current + summary.remainingInvestedBasis + summary.unrealizedProfitLoss,
      unrealized: totals.unrealized + summary.unrealizedProfitLoss,
      realized: totals.realized + summary.realizedProfitLoss,
      total: totals.total + summary.totalProfitLoss,
      totalInvestedBasis: totals.totalInvestedBasis + summary.totalInvestedBasis,
    };
  }, { invested: 0, current: 0, unrealized: 0, realized: 0, total: 0, totalInvestedBasis: 0 });
  const totalInvested = portfolioProfit.invested;
  const totalCurrent = portfolioProfit.current;
  const totalProfitLoss = portfolioProfit.total;
  const returnPercentage = portfolioProfit.totalInvestedBasis > 0
    ? totalProfitLoss / portfolioProfit.totalInvestedBasis * 100 : 0;
  const historyYears = useMemo(() => {
    const years = new Set<number>([new Date().getFullYear()]);
    [...data.investments.map(entry => entry.date), ...data.investmentTransactions.map(entry => entry.date), ...data.investmentAssetEvents.map(entry => entry.date)]
      .forEach(date => {
        const year = Number(date?.slice(0, 4));
        if (Number.isFinite(year) && year > 1900) years.add(year);
      });
    return Array.from(years).sort((a, b) => b - a);
  }, [data.investments, data.investmentTransactions, data.investmentAssetEvents]);
  const historyMonthKey = `${historyYear}-${historyMonth.padStart(2, '0')}`;
  const selectedMonthLabel = new Date(Number(historyYear), Number(historyMonth) - 1, 1)
    .toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });
  const selectedMonthTransactions = useMemo(() => data.investmentTransactions
    .filter(transaction => transaction.date?.startsWith(historyMonthKey))
    .sort((a, b) => b.date.localeCompare(a.date)),
  [data.investmentTransactions, historyMonthKey]);
  const selectedPeriodEnd = `${historyMonthKey}-${new Date(Number(historyYear), Number(historyMonth), 0).getDate().toString().padStart(2, '0')}`;
  const previousPeriodEnd = new Date(Date.UTC(Number(historyYear), Number(historyMonth) - 1, 0)).toISOString().slice(0, 10);
  const todayKey = todayKeyForTotals;
  const selectedUpdateDate = historyMonthKey === todayKey.slice(0, 7) ? todayKey : selectedPeriodEnd;
  // Future-dated (scheduled) entries never count in current totals: for the
  // current month use today, for a future month use the month start.
  const effectivePeriodEnd = selectedPeriodEnd <= todayKey
    ? selectedPeriodEnd
    : historyMonthKey === todayKey.slice(0, 7) ? todayKey : previousPeriodEnd;
  const historicalPeriodTotals = useMemo(() => ({
    current: portfolioSnapshotAt(effectivePeriodEnd),
    previous: portfolioSnapshotAt(previousPeriodEnd),
  }), [portfolioSnapshotAt, effectivePeriodEnd, previousPeriodEnd]);
  const historicalTotals = historicalPeriodTotals.current;
  const previousHistoricalTotals = historicalPeriodTotals.previous;
  // Net cash you added this month (contributions minus withdrawal proceeds).
  const monthContributions = historicalTotals.netAdded - previousHistoricalTotals.netAdded;
  const selectedMonthAssetEvents = useMemo(() => data.investmentAssetEvents
    .filter(event => event.date?.startsWith(historyMonthKey))
    .sort((a, b) => b.date.localeCompare(a.date)),
  [data.investmentAssetEvents, historyMonthKey]);
  const monthProfitLoss = useMemo(() => {
    const detailedStartDates = new Map<string, string>();
    for (const details of data.investmentAssetDetails) {
      const firstAssetEventDate = data.investmentAssetEvents
        .filter(event => event.investment_id === details.investment_id
          && (event.event_type === 'opening' || event.event_type === 'purchase'))
        .map(event => event.date)
        .sort()[0];
      if (firstAssetEventDate) detailedStartDates.set(details.investment_id, firstAssetEventDate);
    }

    const legacyProfitLoss = selectedMonthTransactions
      .filter(transaction => {
        if (transaction.date > effectivePeriodEnd) return false; // scheduled
        const detailedStartDate = detailedStartDates.get(transaction.investment_id);
        return !detailedStartDate || transaction.date <= detailedStartDate;
      })
      .reduce((sum, transaction) => {
        // Basis/lifetime snapshots carry cumulative profit, not this month's.
        if (transaction.notes?.includes('kind=basis') || transaction.notes?.includes('lifetime gain/loss')) return sum;
        // profit_loss + realised: redemption moves unrealised -> realised,
        // so it is not counted again as new profit this month.
        return sum + legacyTransactionTotalProfitDelta(transaction);
      }, 0);

    const detailedProfitLoss = data.investmentAssetDetails.reduce((sum, details) => {
      const investment = data.investments.find(item => item.id === details.investment_id);
      if (!investment) return sum;
      const events = data.investmentAssetEvents.filter(event => event.investment_id === investment.id);
      const firstAssetEventDate = detailedStartDates.get(investment.id);
      if (!firstAssetEventDate || firstAssetEventDate > effectivePeriodEnd) return sum;

      const previousHasDetailedEvents = events.some(event => event.date <= previousPeriodEnd);
      const previousProfitLoss = previousHasDetailedEvents
        ? calculateInvestmentAssetMetrics(investment, details, events, previousPeriodEnd).totalProfitLoss
        : details.is_legacy_tracking
          ? data.investmentTransactions
            .filter(transaction => transaction.investment_id === investment.id && transaction.date <= firstAssetEventDate)
            // Baseline total profit before detailed tracking, incl. any
            // cumulative basis snapshot, so it is not counted again.
            .reduce((transactionSum, transaction) => transactionSum + legacyTransactionTotalProfitDelta(transaction), 0)
          : 0;
      const periodMetrics = calculateInvestmentAssetPeriodMetrics(
        investment,
        details,
        events,
        previousPeriodEnd,
        effectivePeriodEnd,
      );
      const periodProfitLoss = previousHasDetailedEvents
        ? periodMetrics.profitLoss
        : calculateInvestmentAssetMetrics(investment, details, events, effectivePeriodEnd).totalProfitLoss - previousProfitLoss;
      return sum + periodProfitLoss;
    }, 0);

    return legacyProfitLoss + detailedProfitLoss;
  }, [selectedMonthTransactions, data.investmentAssetDetails, data.investments, data.investmentAssetEvents, data.investmentTransactions, previousPeriodEnd, effectivePeriodEnd]);

  const handleEdit = (entryId: string) => {
    const entry = data.investments.find(item => item.id === entryId);
    if (entry && ['RD', 'Equity', 'ETF'].includes(entry.type)) {
      setRdEquityEditing(entry);
      setRdEquityKind(entry.type === 'RD' ? 'rd' : entry.type === 'ETF' ? 'etf' : 'equity');
      setRdEquityOpen(true);
      return;
    }
    setEditingEntry(entryId);
    setIsFormOpen(true);
  };

  const openAddInvestmentDialog = () => {
    setSelectedAddInvestmentType(null);
    setAddInvestmentDialogOpen(true);
  };

  const openRdEquityForm = (kind: RdEquityKind) => {
    setAddInvestmentDialogOpen(false);
    setRdEquityEditing(null);
    setRdEquityKind(kind);
    setRdEquityOpen(true);
  };

  const selectInvestmentType = (value: string) => {
    const investmentType = value as InvestmentEntry['type'];
    setSelectedAddInvestmentType(investmentType);
    if (investmentType === 'Mutual Fund') return;
    setAddInvestmentDialogOpen(false);
    if (['RD', 'Equity', 'ETF'].includes(investmentType)) {
      openRdEquityForm(investmentType === 'RD' ? 'rd' : investmentType === 'ETF' ? 'etf' : 'equity');
      return;
    }
    setAssetSetupTarget(null);
    setAssetSetupInitialType(investmentType);
    setAssetSetupOpen(true);
  };

  const selectMutualFundFromAssetForm = () => {
    setAssetSetupOpen(false);
    setAssetSetupTarget(null);
    setSelectedAddInvestmentType('Mutual Fund');
    setAddInvestmentDialogOpen(true);
  };

  const importMutualFundStatement = () => {
    setAddInvestmentDialogOpen(false);
    resetImportPreview();
    setImportDialogOpen(true);
  };

  const addMutualFundManually = () => {
    setAddInvestmentDialogOpen(false);
    setEditingEntry(null);
    setIsFormOpen(true);
  };

  const handleDelete = async (entryId: string) => {
    const entry = data.investments.find(item => item.id === entryId);
    const deleted = await deleteInvestment(entryId);
    if (deleted && entry?.linked_note_id) {
      await database.notes.delete(entry.linked_note_id).catch(() => undefined);
    }
    if (deleted) {
      toast({
        title: "Investment Deleted",
        description: "Investment entry and its transaction history have been deleted. Linked budget spending has been cleared."
      });
    }
  };

  const handleAddMoney = (investmentId: string, investmentName: string) => {
    setCurrentInvestment({ id: investmentId, name: investmentName });
    const existingMonthlyUpdate = getTransactions(investmentId).find(transaction =>
      transaction.date?.startsWith(historyMonthKey)
      && !transaction.notes?.startsWith(statementSnapshotPrefix)
      && !transaction.notes?.startsWith('Manual redemption:'));
    setEditingTransaction(existingMonthlyUpdate?.id || null);
    setTransactionFormOpen(true);
  };

  const toggleInvestmentHistory = (investmentId: string) => {
    const newExpanded = new Set(expandedInvestments);
    if (newExpanded.has(investmentId)) {
      newExpanded.delete(investmentId);
    } else {
      newExpanded.add(investmentId);
    }
    setExpandedInvestments(newExpanded);
  };

  const handleEditTransaction = (transactionId: string, investment: any) => {
    const transaction = data.investmentTransactions.find(item => item.id === transactionId);
    if (transaction?.notes?.startsWith(statementSnapshotPrefix)) {
      toast({
        variant: 'destructive',
        title: 'Statement snapshot is read-only',
        description: 'Import a corrected statement to update this historical snapshot.',
      });
      return;
    }
    setCurrentInvestment({ id: investment.id, name: investment.name });
    setEditingTransaction(transactionId);
    setTransactionFormOpen(true);
  };

  const handleDeleteTransaction = async (transactionId: string) => {
    const transaction = data.investmentTransactions.find(item => item.id === transactionId);
    if (transaction?.notes?.startsWith(statementSnapshotPrefix)) {
      toast({
        variant: 'destructive',
        title: 'Statement snapshot is read-only',
        description: 'Import a corrected statement to update this historical snapshot.',
      });
      return;
    }
    try {
      await deleteInvestmentTransaction(transactionId);
      toast({
        title: "Success",
        description: "Investment transaction deleted successfully",
      });
    } catch (error) {
      console.error('Error deleting transaction:', error);
      toast({
        title: "Error",
        description: "Failed to delete investment transaction",
        variant: "destructive",
      });
    }
  };

  // Get transactions for a specific investment
  const getInvestmentTransactions = (investmentId: string) => {
    return getTransactions(investmentId);
  };

  // Suggested actual contribution + existing reminder link per holding.
  // Reminder-to-contribution linking is unchanged: the chosen reminder is
  // saved on the contribution transaction (and the holding) at import.
  const withContributionEstimates = (holdings: ImportedMutualFund[], asOfDate: string) =>
    holdings.map(holding => {
      const investment = data.investments.find(item => item.type === holding.type && item.name.trim().toLowerCase() === holding.name.toLowerCase());
      const existingContribution = asOfDate ? data.investmentTransactions.find(transaction =>
        transaction.investment_id === investment?.id && transaction.notes === statementContributionNotes(asOfDate)) : undefined;
      const estimatedContribution = asOfDate ? estimateUnrecordedContribution(
        investment?.id,
        asOfDate,
        holding.invested,
        data.investmentTransactions,
        Number(investment?.initial_invested || 0),
      ) : 0;
      return {
        ...holding,
        // Keep a reminder/contribution the user already chose in the
        // preview (e.g. before picking a missing statement date).
        linkedReminderId: holding.linkedReminderId ?? investment?.linked_note_id ?? '',
        monthlyContribution: holding.monthlyContribution > 0
          ? holding.monthlyContribution
          : Number(existingContribution?.amount ?? estimatedContribution),
      };
    });

  const handleStatementFile = async (file?: File) => {
    if (!file) return;
    resetImportPreview();
    try {
      if (!file.name.toLowerCase().endsWith('.xlsx')) throw new Error('Choose an Excel .xlsx statement file.');
      const rows = await readFirstWorksheet(file);
      const parsed = statementSource === 'Groww' ? parseMutualFundSummary(rows) : parseAngelOneSummary(rows);
      const holdings = withContributionEstimates(parsed.holdings, parsed.asOfDate);
      setStatementDateMissing(!parsed.asOfDate);
      // Prefill each absent fund's received amount with its last value as
      // an estimate; the user edits it and ticks before it is applied.
      setImportRedemptionAmounts(Object.fromEntries(
        classifyForPreview(holdings, parsed.asOfDate).redeemedFunds.map(fund => [
          `${fund.type}:${fund.name.trim().toLowerCase()}`,
          String(Math.round(fund.lastValue * 100) / 100),
        ]),
      ));
      setImportPreview({ ...parsed, holdings });
    } catch (error) {
      setImportError(error instanceof Error ? error.message : 'Could not read this statement.');
    }
  };

  const handleStatementDatePick = (asOfDate: string) => {
    setImportPreview(current => {
      if (!current) return current;
      // First pick after a missing date: contribution suggestions could not
      // be estimated without a date, so estimate them now. Later changes
      // keep the amounts already shown/edited.
      return current.asOfDate
        ? { ...current, asOfDate }
        : { ...current, asOfDate, holdings: withContributionEstimates(current.holdings, asOfDate) };
    });
  };

  const importStatement = async () => {
    if (!importPreview || !importClassification) return;
    if (importDateError) { setImportError(importDateError); return; }
    if (importRedemptionsBlocked) {
      setImportError('Enter the amount received for each fund that will be marked redeemed.');
      return;
    }
    setIsImporting(true);
    setImportProgress('Starting import…');
    let importedCount = 0;
    let contributionCount = 0;
    // Reminders whose monthly payment this import newly records/links.
    // Same rule as everywhere: that payment marks the reminder paid
    // (monthly rolls forward) with Undo. Re-importing the same month
    // already linked does not roll it again.
    const remindersToComplete = new Set<string>();
    const noteNewMonthlyPayment = (holding: ImportedMutualFund, existingContribution?: InvestmentTransaction) => {
      if (holding.monthlyContribution > 0 && holding.linkedReminderId
        && (!existingContribution
          || Number(existingContribution.amount) <= 0
          || existingContribution.linked_note_id !== holding.linkedReminderId)) {
        remindersToComplete.add(holding.linkedReminderId);
      }
    };
    try {
      if (importPreview.holdings.some(holding => !Number.isFinite(holding.monthlyContribution)
        || holding.monthlyContribution < 0 || holding.monthlyContribution > 1_000_000_000)) {
        throw new Error('Each actual monthly contribution must be between ₹0 and ₹1,000,000,000.');
      }
      const detailedStockImport = importPreview.holdings.some(holding => holding.type === 'Stocks'
        && data.investments.some(item => item.type === holding.type && item.name.trim().toLowerCase() === holding.name.trim().toLowerCase()
          && data.investmentAssetDetails.some(details => details.investment_id === item.id)))
        || (confirmImportRedemptions && importClassification.redeemedFunds.some(fund => fund.type === 'Stocks'
          && data.investments.some(item => item.type === fund.type && item.name.trim().toLowerCase() === fund.name.trim().toLowerCase()
            && data.investmentAssetDetails.some(details => details.investment_id === item.id))));
      if (detailedStockImport) {
        throw new Error('Statement imports cannot overwrite detailed stock transactions. Use Add purchase, Sell / withdraw, or Update value on the holding instead.');
      }
      // Absent funds are marked redeemed ONLY when the preview tick is on.
      // Unticked, already-redeemed and stale-statement funds are untouched.
      const omittedImportedFunds: ImportedMutualFund[] = confirmImportRedemptions
        ? importClassification.redeemedFunds.map(fund => ({
            name: fund.name,
            units: 0,
            invested: 0,
            current: 0,
            monthlyContribution: 0,
            linkedReminderId: fund.linkedReminderId,
            type: fund.type,
            receivedAmount: Number(importRedemptionAmounts[importRedemptionKey(fund)]),
          }))
        : [];
      const statementHoldings = [...importPreview.holdings, ...omittedImportedFunds];

      for (let holdingIndex = 0; holdingIndex < statementHoldings.length; holdingIndex += 1) {
        const holding = statementHoldings[holdingIndex];
        setImportProgress(`Importing ${holdingIndex + 1} of ${statementHoldings.length}: ${holding.name}`);
        const existing = data.investments.find(item => item.type === holding.type && item.name.trim().toLowerCase() === holding.name.toLowerCase());
        const importedByStatement = isStatementImportedInvestment(existing?.notes);
        if (existing && !importedByStatement) {
          if (holding.linkedReminderId !== (existing.linked_note_id || '')) {
            await updateInvestmentEntry(existing.id, { linked_note_id: holding.linkedReminderId || null }, false);
          }
          const contributionNotes = statementContributionNotes(importPreview.asOfDate);
          const existingContribution = data.investmentTransactions.find(transaction =>
            transaction.investment_id === existing.id && transaction.notes === contributionNotes);
          if (existingContribution) {
            await updateInvestmentTransaction(existingContribution.id, {
              amount: holding.monthlyContribution,
              date: importPreview.asOfDate,
              profit_loss: 0,
              notes: contributionNotes,
              linked_note_id: holding.linkedReminderId || null,
            }, false);
          } else if (holding.monthlyContribution > 0) {
            await addInvestmentTransaction({
              investment_id: existing.id,
              amount: holding.monthlyContribution,
              date: importPreview.asOfDate,
              profit_loss: 0,
              notes: contributionNotes,
              linked_note_id: holding.linkedReminderId || null,
            }, false);
          }
          if (holding.monthlyContribution > 0) contributionCount += 1;
          noteNewMonthlyPayment(holding, existingContribution);
          continue;
        }

        let investment = existing;
        if (!investment) {
          const created = await addInvestment({
            type: holding.type,
            name: holding.name,
            initial_invested: holding.invested,
            invested: holding.invested,
            current: holding.current,
            date: importPreview.asOfDate,
            notes: `Imported from ${importPreview.source === 'Angel One' ? 'Angel One' : 'mutual fund'} statement. Value as of ${importPreview.asOfDate}. Units: ${holding.units.toFixed(3)}.`,
            linked_note_id: holding.linkedReminderId || null,
          }, false);
          if (!created) throw new Error(`Could not create ${holding.name}.`);
          investment = created;
        }

        const oldSnapshotTransactions = data.investmentTransactions
          .filter(transaction => transaction.investment_id === investment.id && transaction.notes?.startsWith(statementSnapshotPrefix));
        const contributionNotes = statementContributionNotes(importPreview.asOfDate);
        const existingContribution = data.investmentTransactions.find(transaction =>
          transaction.investment_id === investment.id && transaction.notes === contributionNotes);
        const snapshotsByDate = new Map<string, FundSnapshot>();
        oldSnapshotTransactions.forEach(transaction => snapshotsByDate.set(
          transaction.date,
          readStatementSnapshot(transaction, Number(investment.initial_invested || 0)),
        ));
        snapshotsByDate.set(importPreview.asOfDate, {
          date: importPreview.asOfDate,
          invested: holding.invested,
          current: holding.current,
          units: holding.units,
        });
        const snapshots = [...snapshotsByDate.values()].sort((a, b) => a.date.localeCompare(b.date));
        const latestSnapshot = snapshots[snapshots.length - 1];
        const latestIsRedeemed = latestSnapshot.invested === 0 && latestSnapshot.current === 0 && latestSnapshot.units === 0;
        // Amount received entered in the preview for a confirmed redemption;
        // keep an earlier entered amount if this import does not replace it.
        const receivedAmount = holding.receivedAmount
          ?? statementRedeemProceedsFromNotes(existing?.notes);
        const redeemedNote = latestIsRedeemed
          ? `\nREDEEMED: ${latestSnapshot.date}${receivedAmount !== undefined ? `; redeem-proceeds=${receivedAmount.toFixed(2)}` : ''}`
          : '';
        const manualTransactions = data.investmentTransactions.filter(transaction =>
          transaction.investment_id === investment.id
          && !transaction.notes?.startsWith(statementSnapshotPrefix)
          && transaction.id !== existingContribution?.id);
        if (holding.monthlyContribution > 0 || existingContribution) {
          manualTransactions.push({
            ...(existingContribution || {}),
            id: existingContribution?.id || `pending-${investment.id}-${importPreview.asOfDate}`,
            investment_id: investment.id,
            amount: holding.monthlyContribution,
            date: importPreview.asOfDate,
            profit_loss: 0,
            notes: contributionNotes,
          });
        }
        const manualBeforeFirst = manualTransactions.filter(transaction => transaction.date <= snapshots[0].date);
        const initialBasis = snapshots[0].invested - manualBeforeFirst.reduce((sum, transaction) => sum + Number(transaction.amount || 0), 0);

        await updateInvestmentEntry(investment.id, {
          date: snapshots[0].date,
          initial_invested: initialBasis,
          notes: `Imported from ${importPreview.source === 'Angel One' ? 'Angel One' : 'mutual fund'} statement snapshots.${redeemedNote}`,
          linked_note_id: holding.linkedReminderId || null,
        }, false);

        for (let index = 0; index < snapshots.length; index += 1) {
          const snapshot = snapshots[index];
          const previous = snapshots[index - 1];
          const manualInPeriod = manualTransactions.filter(transaction => previous
            ? transaction.date > previous.date && transaction.date <= snapshot.date
            : transaction.date <= snapshot.date);
          const investedChange = previous
            ? snapshot.invested - previous.invested - manualInPeriod.reduce((sum, transaction) => sum + Number(transaction.amount || 0), 0)
            : 0;
          const profitLoss = previous
            ? snapshot.current - previous.current - (snapshot.invested - previous.invested) - manualInPeriod.reduce((sum, transaction) => sum + Number(transaction.profit_loss || 0), 0)
            : snapshot.current - snapshot.invested - manualInPeriod.reduce((sum, transaction) => sum + Number(transaction.profit_loss || 0), 0);
          const kind = index === 0 ? 'basis' : 'period';
          // Zero snapshot = redemption. Record the entered received amount
          // and realised profit so totals use it instead of the estimate.
          // Preserve an earlier entered amount when regenerating history.
          const isZeroSnapshot = snapshot.invested === 0 && snapshot.current === 0 && snapshot.units === 0;
          const snapshotReceived = isZeroSnapshot
            ? (snapshot.date === importPreview.asOfDate ? holding.receivedAmount : undefined)
              ?? statementRedeemProceedsFromNotes(snapshot.transaction?.notes)
              ?? (snapshot.date === latestSnapshot.date ? receivedAmount : undefined)
            : undefined;
          const investedBeforeRedemption = previous
            ? previous.invested + manualInPeriod.reduce((sum, transaction) => sum + Number(transaction.amount || 0), 0)
            : Number(existing?.invested || 0);
          const redemptionTokens = snapshotReceived !== undefined
            ? `; redeem-proceeds=${snapshotReceived.toFixed(2)}; realized=${(snapshotReceived - investedBeforeRedemption).toFixed(2)}`
            : '';
          const transactionData = {
            investment_id: investment.id,
            amount: investedChange,
            profit_loss: profitLoss,
            date: snapshot.date,
            notes: `${statementSnapshotPrefix} kind=${kind}; invested=${snapshot.invested.toFixed(2)}; current=${snapshot.current.toFixed(2)}; units=${snapshot.units.toFixed(6)}${redemptionTokens}`,
          };
          const existingTransaction = snapshot.transaction || oldSnapshotTransactions.find(transaction => transaction.date === snapshot.date);
          const unchanged = existingTransaction
            && Math.abs(Number(existingTransaction.amount) - transactionData.amount) < 0.005
            && Math.abs(Number(existingTransaction.profit_loss || 0) - transactionData.profit_loss) < 0.005
            && existingTransaction.notes === transactionData.notes;
          if (unchanged) {
            // Already saved from a previous import; do not rewrite it.
          } else if (existingTransaction) {
            await updateInvestmentTransaction(existingTransaction.id, transactionData, false);
          } else {
            await addInvestmentTransaction(transactionData, false);
          }
        }
        if (existingContribution) {
          await updateInvestmentTransaction(existingContribution.id, {
            amount: holding.monthlyContribution,
            date: importPreview.asOfDate,
            profit_loss: 0,
            notes: contributionNotes,
            linked_note_id: holding.linkedReminderId || null,
          }, false);
        } else if (holding.monthlyContribution > 0) {
          await addInvestmentTransaction({
            investment_id: investment.id,
            amount: holding.monthlyContribution,
            date: importPreview.asOfDate,
            profit_loss: 0,
            notes: contributionNotes,
            linked_note_id: holding.linkedReminderId || null,
          }, false);
        }
        if (holding.monthlyContribution > 0) contributionCount += 1;
        noteNewMonthlyPayment(holding, existingContribution);
        importedCount += 1;
      }
      setImportProgress('Finishing…');
      await Promise.all([refreshInvestmentTransactions(), refreshBudgets()]);
      const monthLabel = new Date(`${importPreview.asOfDate}T00:00:00`).toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });
      const contributionLabel = `${contributionCount} actual monthly contribution${contributionCount === 1 ? '' : 's'}`;
      const redemptionLabel = omittedImportedFunds.length
        ? ` Marked redeemed as confirmed: ${omittedImportedFunds.map(fund => fund.name).join(', ')}.`
        : importClassification.redeemedFunds.length
          ? ` Not marked redeemed (tick was off): ${importClassification.redeemedFunds.map(fund => fund.name).join(', ')}.`
          : '';
      const toastDescription = importedCount
        ? `Updated ${importedCount} fund${importedCount === 1 ? '' : 's'} with the ${monthLabel} snapshot and recorded ${contributionLabel}.${redemptionLabel}`
        : contributionCount
          ? `Recorded ${contributionLabel}; existing non-imported holdings were not changed.${redemptionLabel}`
          : `Existing funds are updated when they were originally imported from a mutual fund statement.${redemptionLabel}`;
      toast({
        title: importedCount || contributionCount ? 'Statement history updated' : 'No matching funds to update',
        description: toastDescription,
      });
      setImportDialogOpen(false);
      resetImportPreview();
      for (const reminderId of remindersToComplete) {
        await completeLinkedReminder(reminderId);
      }
    } catch (error) {
      const message = typeof error === 'object' && error !== null && 'message' in error
        ? String(error.message)
        : 'Please check your connection and try again.';
      setImportError(`Import stopped${importedCount ? ` after saving ${importedCount} fund${importedCount === 1 ? '' : 's'}` : ''}: ${message}`);
    } finally {
      setIsImporting(false);
      setImportProgress('');
    }
  };

  const saveManualRedemption = async () => {
    if (!redemptionTarget || isRedeeming) return;
    const proceeds = Number(redemptionProceeds);
    setRedemptionFieldError(null);
    if (!redemptionDate) {
      failRedemption('redemption-date', 'Enter the withdrawal date.');
      return;
    }
    if (redemptionProceeds.trim() === '' || !Number.isFinite(proceeds) || proceeds < 0) {
      failRedemption('redemption-proceeds', 'Enter proceeds received (₹0 or more).');
      return;
    }
    if (!redemptionAccountId) { failRedemption('redemption-account', 'Select Received in account.'); return; }
    if (redemptionDate > istToday()) {
      failRedemption('redemption-date', 'Withdrawal date cannot be in the future.');
      return;
    }
    if (redemptionDate < redemptionTarget.date) {
      failRedemption('redemption-date', 'Withdrawal date cannot be before this investment started.');
      return;
    }
    const investmentTransactions = data.investmentTransactions.filter(transaction => transaction.investment_id === redemptionTarget.id);
    if (investmentTransactions.some(transaction => transaction.date > redemptionDate)) {
      failRedemption('redemption-date', 'Choose a withdrawal date on or after the latest recorded update for this investment.');
      return;
    }
    const transactionsToDate = investmentTransactions.filter(transaction => transaction.date <= redemptionDate);
    const investedAtRedemption = Number(redemptionTarget.initial_invested || 0)
      + transactionsToDate.reduce((sum, transaction) => sum + Number(transaction.amount || 0), 0);
    const currentAtRedemption = investedAtRedemption
      + transactionsToDate.reduce((sum, transaction) => sum + Number(transaction.profit_loss || 0), 0);
    if (currentAtRedemption <= 0) {
      setRedemptionError('This holding has no remaining value to withdraw.');
      return;
    }
    const investedPortion = redemptionMode === 'full' ? investedAtRedemption : Number(redemptionInvested);
    if (!Number.isFinite(investedPortion) || investedPortion <= 0 || investedPortion > investedAtRedemption + 0.005) {
      failRedemption(redemptionMode === 'partial' ? 'redemption-invested' : 'redemption-proceeds', `Enter invested amount redeemed up to ${formatCurrency(investedAtRedemption)}.`);
      return;
    }

    setIsRedeeming(true);
    setRedemptionError('');
    try {
      const realized = await withdrawFromInvestment(redemptionTarget.id, proceeds, redemptionDate, redemptionAccountId, investedPortion);
      if (realized === undefined) {
        setRedemptionError('The withdrawal could not be saved. Check the message above and try again.');
        return;
      }
      toast({
        title: redemptionMode === 'full' ? 'Investment redeemed' : 'Partial redeem saved',
        description: `Received ${formatCurrency(proceeds)} · Profit/Loss ${formatCurrency(realized)}.${redemptionMode === 'partial' ? ' Remaining holding stays active.' : ''}`,
      });
      setRedemptionTarget(null);
      setRedemptionProceeds('');
    } catch (error) {
      const message = typeof error === 'object' && error !== null && 'message' in error ? String(error.message) : 'Please try again.';
      setRedemptionError(message);
    } finally {
      setIsRedeeming(false);
    }
  };

  const saveEditingRedemption = async () => {
    if (!editingRedemption || editRedemptionLockRef.current) return;
    const proceeds = Number(editingRedemptionProceeds);
    const failEdit = (fieldId: string, message: string) => {
      setEditRedemptionError({ fieldId, message });
      window.setTimeout(() => {
        const element = document.getElementById(fieldId);
        element?.scrollIntoView({ block: 'center', behavior: 'smooth' });
        element?.focus({ preventScroll: true });
      }, 50);
    };
    setEditRedemptionError(null);
    if (!editingRedemptionDate) { failEdit('edit-redemption-date', 'Enter the redeem date.'); return; }
    if (editingRedemptionDate > istToday()) { failEdit('edit-redemption-date', 'Redeem date cannot be in the future.'); return; }
    if (!editingRedemptionAccountId) { failEdit('edit-redemption-account', 'Select Received in account.'); return; }
    if (editingRedemptionProceeds.trim() === '' || !Number.isFinite(proceeds) || proceeds < 0) {
      failEdit('edit-redemption-proceeds', 'Enter proceeds received (₹0 or more).');
      return;
    }
    editRedemptionLockRef.current = true;
    setIsSavingEditRedemption(true);
    try {
      const realized = proceeds + Number(editingRedemption.amount || 0);
      const saved = await updateInvestmentTransaction(editingRedemption.id, {
        date: editingRedemptionDate,
        account_id: editingRedemptionAccountId,
        notes: `Manual redemption: proceeds=${proceeds}; realized=${realized}`,
      });
      if (saved) setEditingRedemption(null);
    } finally {
      editRedemptionLockRef.current = false;
      setIsSavingEditRedemption(false);
    }
  };

  return (
    <div className="mx-auto w-full max-w-6xl space-y-2.5 p-3 pb-8 sm:space-y-3 sm:p-4 animate-fade-in sm:p-6">
      <section className="overflow-hidden rounded-[24px] p-4 text-white shadow-lg" style={cardGradient}>
        <div className="flex items-start justify-between gap-3">
          <div>
            <h1 className="text-xl font-bold tracking-tight sm:text-2xl">Investments</h1>
            <p className="mt-0.5 text-[13px] text-white/70">Invested still held {formatCurrency(totalInvested)}</p>
          </div>
          <Button data-tour="add-investment" className="h-11 shrink-0 rounded-full bg-violet-500 px-4 font-semibold text-white hover:bg-violet-400" onClick={openAddInvestmentDialog} disabled={!investmentLimitLoaded || hasReachedInvestmentLimit}>
            <Plus className="mr-1 h-4 w-4" /> Add
          </Button>
        </div>
        <p className="mt-3 text-[11px] font-semibold uppercase tracking-wider text-white/60">Current value</p>
        <p className="mt-1 text-[28px] font-extrabold leading-tight tabular-nums">{formatCurrency(totalCurrent)}</p>
        <p className="mt-2 text-[13px] text-white/80">Unrealised {formatSignedCurrency(portfolioProfit.unrealized)} · Realised {formatSignedCurrency(portfolioProfit.realized)}</p>
        <p className="mt-0.5 text-[13px] font-semibold text-white">Total profit {formatSignedCurrency(totalProfitLoss)} · Overall return {returnPercentage > 0 ? '+' : ''}{returnPercentage.toFixed(1)}% on {formatCurrency(portfolioProfit.totalInvestedBasis)} total invested (incl. sold/redeemed, not per year)</p>
        {scheduledHoldings.length > 0 && <p className="mt-1 text-[12px] text-white/70">{scheduledHoldings.length} scheduled holding{scheduledHoldings.length === 1 ? '' : 's'} not included in these totals.</p>}
      </section>

      <div className="grid grid-cols-4 gap-2" role="group" aria-label="Add Equity, ETF, RD or other investment">
        <Button type="button" className="h-11 min-w-0 px-1 text-sm" onClick={() => openRdEquityForm('equity')}
          disabled={!investmentLimitLoaded || hasReachedInvestmentLimit}>
          Equity
        </Button>
        <Button type="button" className="h-11 min-w-0 px-1 text-sm" onClick={() => openRdEquityForm('etf')}
          disabled={!investmentLimitLoaded || hasReachedInvestmentLimit}>
          ETF
        </Button>
        <Button type="button" className="h-11 min-w-0 px-1 text-sm" onClick={() => openRdEquityForm('rd')}
          disabled={!investmentLimitLoaded || hasReachedInvestmentLimit}>
          RD
        </Button>
        <Button type="button" variant="outline" className="h-11 min-w-0 px-1 text-sm" onClick={openAddInvestmentDialog}
          disabled={!investmentLimitLoaded || hasReachedInvestmentLimit}>
          Other
        </Button>
      </div>

      <MarketRatesStrip />

      <FormDialog
        open={addInvestmentDialogOpen}
        onClose={() => setAddInvestmentDialogOpen(false)}
        title="Add Investment"
        description="Tap a type. Equity, ETF and RD each open only their own form."
        size="sm"
      >
        <div className="space-y-4">
          <div className="space-y-2">
            <p className="text-sm font-medium">Equity, ETF or RD</p>
            <div className="grid grid-cols-3 gap-2" role="group" aria-label="Add Equity, ETF or RD">
              <Button type="button" className="h-12 min-w-0 px-2" onClick={() => selectInvestmentType('Equity')}>
                Equity
              </Button>
              <Button type="button" className="h-12 min-w-0 px-2" onClick={() => selectInvestmentType('ETF')}>
                ETF
              </Button>
              <Button type="button" className="h-12 min-w-0 px-2" onClick={() => selectInvestmentType('RD')}>
                RD
              </Button>
            </div>
          </div>

          <div className="space-y-2">
            <p className="text-sm font-medium">Other investments</p>
            <div className="grid grid-cols-2 gap-2">
              {([
                ['Mutual Fund', 'Mutual Fund'],
                ['Gold', 'Gold'],
                ['Silver', 'Silver'],
                ['Crypto', 'Cryptocurrency'],
                ['Real Estate', 'Real Estate'],
                ['FD', 'Fixed Deposit'],
                ['Custom', 'Custom Investment'],
                ['Stocks', 'Stocks (old)'],
              ] as const).map(([type, label]) => (
                <Button
                  key={type}
                  type="button"
                  variant={selectedAddInvestmentType === type ? 'default' : 'outline'}
                  className="h-auto min-h-12 min-w-0 whitespace-normal px-2"
                  onClick={() => selectInvestmentType(type)}
                >
                  {label}
                </Button>
              ))}
            </div>
          </div>

          {selectedAddInvestmentType === 'Mutual Fund' && (
            <div className="grid gap-2 sm:grid-cols-2">
              <Button variant="outline" className="h-auto min-h-12 whitespace-normal" onClick={importMutualFundStatement}>
                <FileUp className="mr-2 h-4 w-4 shrink-0" /> Import statement
              </Button>
              <Button className="h-auto min-h-12 whitespace-normal bg-investment text-white" onClick={addMutualFundManually}>
                <Plus className="mr-2 h-4 w-4 shrink-0" /> Add manually
              </Button>
            </div>
          )}
        </div>
      </FormDialog>

      <FormDialog
        open={importDialogOpen}
        onClose={() => { setImportDialogOpen(false); resetImportPreview(); }}
        title="Import investment statement"
        description="Upload a Groww mutual fund or Angel One holdings .xlsx summary. Personal details are not imported."
        onSave={() => importStatement()}
        saveLabel={importClassification?.redeemedFunds.length && !confirmImportRedemptions
          ? 'Import without redeeming' : 'Import funds'}
        savingLabel={importProgress || 'Importing…'}
        saveClassName="bg-investment text-white"
        saveDisabled={!importPreview || Boolean(importDateError) || importRedemptionsBlocked}
        saving={isImporting}
        dirty={Boolean(importPreview)}
        size="lg"
      >
        <div className="space-y-4">
            <div>
              <Label htmlFor="statement-source">Investment app</Label>
              <Select value={statementSource} onValueChange={value => { setStatementSource(value as 'Groww' | 'Angel One'); resetImportPreview(); }}>
                <SelectTrigger id="statement-source" className="mt-1"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="Groww">Groww</SelectItem>
                  <SelectItem value="Angel One">Angel One</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label htmlFor="mutual-fund-statement">Excel statement (.xlsx)</Label>
              <Input id="mutual-fund-statement" type="file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" className="mt-1" onChange={event => handleStatementFile(event.target.files?.[0])} />
            </div>
            {importError && <p id="import-statement-error" role="alert" className="text-sm text-destructive">{importError}</p>}
            {importPreview && importClassification && (
              <>
                <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-3 sm:grid-cols-[repeat(2,minmax(0,1fr))]">
                  <div className="min-w-0 rounded-lg border p-3">
                    <p className="text-xs text-muted-foreground">Statement date</p>
                    {statementDateMissing ? (
                      <>
                        <Label htmlFor="statement-date-pick" className="mt-1 block text-xs font-medium text-destructive">
                          Date not found in file — pick the statement date (required)
                        </Label>
                        <Input id="statement-date-pick" type="date" required max={istToday()}
                          value={importPreview.asOfDate}
                          onChange={event => handleStatementDatePick(event.target.value)}
                          className="mt-1 h-11" />
                      </>
                    ) : (
                      <p className="font-semibold">{formatDisplayDate(importPreview.asOfDate)}</p>
                    )}
                    {importDateError && <p role="alert" className="mt-1 text-xs font-medium text-destructive">{importDateError}</p>}
                  </div>
                  <div className="rounded-lg border p-3"><p className="text-xs text-muted-foreground">Holdings in statement</p><p className="font-semibold">{importPreview.holdings.length}</p></div>
                  <div className="rounded-lg border p-3"><p className="text-xs text-muted-foreground">Invested value</p><p className="font-semibold">{formatCurrency(importPreview.summaryInvested)}</p></div>
                  <div className="rounded-lg border p-3"><p className="text-xs text-muted-foreground">Current value</p><p className="font-semibold">{formatCurrency(importPreview.summaryCurrent)}</p></div>
                </div>
                <p className="text-xs text-muted-foreground">Check each section before importing. Nothing is saved yet.</p>
                {([
                  { title: 'New', holdings: importClassification.newHoldings, note: 'Will be added to your holdings.' },
                  { title: 'Updated', holdings: importClassification.updatedHoldings, note: 'Already imported before — history will update for this statement date.' },
                  { title: 'Skipped', holdings: importClassification.skippedHoldings, note: 'Added manually in the app — portfolio history is skipped; only the actual contribution and reminder link below are recorded.' },
                ] as const).map(section => (
                  <section key={section.title} aria-label={`${section.title} funds`} className="space-y-3 rounded-lg border p-3">
                    <div>
                      <h3 className="text-sm font-semibold">{section.title} ({section.holdings.length
                        + (section.title === 'Skipped'
                          ? importClassification.alreadyRedeemedFunds.length + importClassification.staleRedemptionFunds.length
                          : 0)})</h3>
                      <p className="text-xs text-muted-foreground">{section.note}</p>
                    </div>
                    {section.holdings.length === 0
                      && !(section.title === 'Skipped'
                        && (importClassification.alreadyRedeemedFunds.length || importClassification.staleRedemptionFunds.length))
                      && <p className="text-sm text-muted-foreground">None</p>}
                    {section.holdings.map(holding => (
                      <div key={`${holding.type}:${holding.name}`} className="grid gap-2 border-b pb-3 last:border-0 last:pb-0 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
                        <div className="min-w-0">
                          <p className="break-words text-sm font-medium">{holding.name}</p>
                          <p className="text-xs text-muted-foreground">{holding.units.toFixed(3)} units · {formatCurrency(holding.invested)} invested · {formatCurrency(holding.current)} current</p>
                        </div>
                        <label className="space-y-1 text-xs text-muted-foreground">
                          Actual contribution{importPreview.asOfDate ? ` on ${formatDisplayDate(importPreview.asOfDate)}` : ''} (₹)
                          <Input type="number" inputMode="decimal" min="0" max="1000000000" step="0.01" value={holding.monthlyContribution || ''}
                            aria-label={`Actual contribution for ${holding.name} in rupees`}
                            onChange={event => {
                              const monthlyContribution = event.target.value === '' ? 0 : Number(event.target.value);
                              setImportPreview(current => current ? {
                                ...current,
                                holdings: current.holdings.map(item => item.name === holding.name && item.type === holding.type
                                  ? { ...item, monthlyContribution }
                                  : item),
                              } : current);
                            }}
                            className="h-11 w-full sm:w-44" />
                        </label>
                        <div className="sm:col-span-2">
                          <ReminderCompletionField
                            value={holding.linkedReminderId || ''}
                            onChange={linkedReminderId => setImportPreview(current => current ? {
                              ...current,
                              holdings: current.holdings.map(item => item.name === holding.name && item.type === holding.type
                                ? { ...item, linkedReminderId }
                                : item),
                            } : current)}
                            refreshKey={`${importPreview.asOfDate}-${holding.type}-${holding.name}`}
                            excludedReminderIds={importReminderExclusions.get(`${holding.type}:${holding.name}`)}
                          />
                        </div>
                      </div>
                    ))}
                    {section.title === 'Skipped' && importClassification.alreadyRedeemedFunds.map(fund => (
                      <p key={`already-${fund.type}:${fund.name}`} className="text-sm">
                        <span className="font-medium">{fund.name}</span>{' '}
                        <span className="text-xs text-muted-foreground">— already marked redeemed, no change.</span>
                      </p>
                    ))}
                    {section.title === 'Skipped' && importClassification.staleRedemptionFunds.map(fund => (
                      <p key={`stale-${fund.type}:${fund.name}`} className="text-sm">
                        <span className="font-medium">{fund.name}</span>{' '}
                        <span className="text-xs text-muted-foreground">— absent here, but this statement is older than its last value on {formatDisplayDate(fund.lastValueDate)}, so it will not be marked redeemed.</span>
                      </p>
                    ))}
                  </section>
                ))}
                <section aria-label="Funds that will be marked redeemed" className="space-y-3 rounded-lg border border-amber-500/40 bg-amber-500/5 p-3">
                  <div>
                    <h3 className="text-sm font-semibold">Will be marked redeemed ({importClassification.redeemedFunds.length})</h3>
                    <p className="text-xs text-muted-foreground">Previously imported funds absent from this statement. They are marked redeemed only if you tick the confirmation below; without the tick they stay as they are and the rest still imports.</p>
                  </div>
                  {importClassification.redeemedFunds.length === 0 && <p className="text-sm text-muted-foreground">None</p>}
                  {importClassification.redeemedFunds.map(fund => {
                    const key = importRedemptionKey(fund);
                    const amountError = confirmImportRedemptions ? importRedemptionAmountError(fund) : '';
                    return (
                      <div key={key} className="grid gap-2 border-b pb-3 last:border-0 last:pb-0 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
                        <div className="min-w-0">
                          <p className="break-words text-sm font-medium">{fund.name}</p>
                          <p className="text-xs text-muted-foreground">
                            Estimate only — last value {formatCurrency(fund.lastValue)}
                            {fund.lastValueDate ? ` on ${formatDisplayDate(fund.lastValueDate)}` : ''} — enter amount received.
                          </p>
                        </div>
                        <label className="space-y-1 text-xs text-muted-foreground">
                          Amount received (₹)
                          <Input type="number" inputMode="decimal" min="0" max="1000000000" step="0.01"
                            aria-label={`Amount received for ${fund.name} in rupees`}
                            value={importRedemptionAmounts[key] ?? ''}
                            onChange={event => setImportRedemptionAmounts(current => ({ ...current, [key]: event.target.value }))}
                            className="h-11 w-full sm:w-44" />
                          {amountError && <span role="alert" className="block font-medium text-destructive">{amountError}</span>}
                        </label>
                      </div>
                    );
                  })}
                  {importClassification.redeemedFunds.length > 0 && (
                    <label className="flex min-h-11 cursor-pointer items-start gap-3 rounded-lg border bg-background/60 p-3 text-sm">
                      <Checkbox id="confirm-import-redemptions" className="mt-0.5 h-5 w-5"
                        checked={confirmImportRedemptions}
                        onCheckedChange={checked => setConfirmImportRedemptions(checked === true)} />
                      <span>
                        Yes, mark {importClassification.redeemedFunds.length === 1 ? 'this fund' : `these ${importClassification.redeemedFunds.length} funds`} redeemed:{' '}
                        <span className="font-medium">{importClassification.redeemedFunds.map(fund => fund.name).join(', ')}</span>
                      </span>
                    </label>
                  )}
                </section>
                <p className="text-xs text-muted-foreground">The contribution amount is suggested from the increase in invested value since the previous statement, excluding contributions already recorded. Check it against your SIP/payment and edit if needed. Use ₹0 if the SIP is pending; do not enter an amount already recorded with Monthly Update.</p>
              </>
            )}
        </div>
      </FormDialog>

      <Card className="border-border/80 bg-gradient-card shadow-sm">
        <CardHeader className="gap-3 px-4 pb-1 pt-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle className="flex items-center gap-2 text-base font-semibold"><CalendarDays className="h-4 w-4 shrink-0 text-investment" />Monthly history</CardTitle>
            <p className="mt-1 text-xs text-muted-foreground">Contributions and profit/loss by month.</p>
          </div>
          <div className="grid grid-cols-2 gap-2 sm:w-64">
            <div>
              <Label className="mb-1 block text-xs text-muted-foreground" htmlFor="investment-history-month">Month</Label>
              <Select value={historyMonth} onValueChange={setHistoryMonth}>
                <SelectTrigger id="investment-history-month"><SelectValue /></SelectTrigger>
                <SelectContent>{Array.from({ length: 12 }, (_, index) => index + 1).map(month => (
                  <SelectItem key={month} value={String(month)}>{new Date(2024, month - 1, 1).toLocaleDateString('en-IN', { month: 'long' })}</SelectItem>
                ))}</SelectContent>
              </Select>
            </div>
            <div>
              <Label className="mb-1 block text-xs text-muted-foreground" htmlFor="investment-history-year">Year</Label>
              <Select value={historyYear} onValueChange={setHistoryYear}>
                <SelectTrigger id="investment-history-year"><SelectValue /></SelectTrigger>
                <SelectContent>{historyYears.map(year => <SelectItem key={year} value={String(year)}>{year}</SelectItem>)}</SelectContent>
              </Select>
            </div>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
            {[
              { label: `Invested still held${effectivePeriodEnd === selectedPeriodEnd ? ` at ${selectedMonthLabel} end` : ' so far'}`, value: formatCurrency(historicalTotals.invested), icon: WalletCards },
              { label: `Portfolio value${effectivePeriodEnd === selectedPeriodEnd ? ` at ${selectedMonthLabel} end` : ' so far (excl. scheduled)'}`, value: formatCurrency(historicalTotals.value), icon: CircleDollarSign },
              { label: monthContributions < 0 ? 'You withdrew (net) this month' : 'You added (net) this month', value: formatCurrency(Math.abs(monthContributions)), icon: Wallet },
              { label: 'Market gain / loss this month', value: formatSignedCurrency(monthProfitLoss), icon: TrendingUp },
            ].map(({ label, value, icon: Icon }) => (
              <div key={label} className="rounded-xl border border-border/70 bg-background/60 p-3 sm:p-4">
                <p className="flex items-center gap-1.5 text-xs text-muted-foreground"><Icon className="h-3.5 w-3.5 text-investment" />{label}</p>
                <p className="mt-2 text-base font-semibold tabular-nums text-foreground sm:text-lg">{value}</p>
              </div>
            ))}
          </div>
          <p className="text-xs text-muted-foreground">You added is net cash in minus withdrawals — contributions are not growth. Market gain/loss is the change in total profit (unrealised + realised) that month; redeeming only moves profit from unrealised to realised, so it is not counted again. Scheduled (future-dated) entries are excluded.</p>
          {selectedMonthTransactions.length || selectedMonthAssetEvents.length ? (
            <div className="max-h-[220px] space-y-2 overflow-y-auto overscroll-contain pr-2" aria-label={`${selectedMonthLabel} investment updates`}>
              {selectedMonthTransactions.map(transaction => {
                const investment = data.investments.find(entry => entry.id === transaction.investment_id);
                return (
                  <div key={transaction.id} className="flex items-center justify-between gap-3 rounded-xl border border-border/60 bg-background/50 p-3">
                    <div className="min-w-0">
                      <p className="truncate font-medium text-foreground">{investment?.name || 'Investment'}</p>
                      <p className="text-xs text-muted-foreground">{formatDisplayDate(transaction.date)}{transaction.date > todayKey ? ' · Scheduled — not in totals' : ''}{visibleNote(transaction.notes) ? ` · ${visibleNote(transaction.notes)}` : ''}</p>
                      {transaction.account_id && <p className="text-xs text-muted-foreground">{data.accounts.find(account => account.id === transaction.account_id)?.name || 'Archived account'}</p>}
                      {transaction.linked_note_id && reminderTitles[transaction.linked_note_id] && <p className="text-xs font-medium text-primary">Linked reminder: {reminderTitles[transaction.linked_note_id]}</p>}
                    </div>
                    <div className="flex shrink-0 items-center gap-3">
                      <div className="text-right text-xs">
                        <p className="font-medium text-foreground">{transaction.notes?.startsWith('Manual redemption:') ? 'Redeemed capital' : transaction.notes?.startsWith(statementSnapshotPrefix) ? 'Invested change' : 'Contribution'} {formatCurrency(transaction.amount)}</p>
                        <p className={Number(transaction.profit_loss || 0) >= 0 ? 'text-success' : 'text-destructive'}>{realizedProfitLossFromNotes(transaction.notes) !== undefined ? 'Realized P/L' : transaction.notes?.includes('kind=basis') || transaction.notes?.includes('lifetime gain/loss') ? 'Lifetime snapshot gain/loss' : 'P/L'} {formatCurrency(realizedProfitLossFromNotes(transaction.notes) ?? Number(transaction.profit_loss || 0))}</p>
                      </div>
                      {investment && !data.investmentAssetDetails.some(details => details.investment_id === investment.id) && !transaction.notes?.startsWith(statementSnapshotPrefix) && !transaction.notes?.startsWith('Manual redemption:') && <EditDeleteMenu
                        onEdit={() => handleEditTransaction(transaction.id, investment)}
                        onDelete={() => handleDeleteTransaction(transaction.id)}
                        itemName="monthly investment update"
                        deleteTitle="Delete Monthly Update"
                        deleteDescription="Deleting this update will change this month and later portfolio totals."
                      />}
                    </div>
                  </div>
                );
              })}
              {selectedMonthAssetEvents.map(assetEvent => {
                const investment = data.investments.find(entry => entry.id === assetEvent.investment_id);
                const details = data.investmentAssetDetails.find(item => item.investment_id === assetEvent.investment_id);
                const unit = details?.unit_label || 'units';
                const quantity = Number(assetEvent.quantity || 0);
                const unitPrice = Number(assetEvent.unit_price || 0);
                const eventLabel = assetEvent.event_type === 'opening' ? 'Opening balance'
                  : assetEvent.event_type === 'purchase' ? 'Purchase'
                    : assetEvent.event_type === 'sale' ? (investment?.type === 'RD' ? 'RD closed / maturity' : 'Sale / withdrawal') : assetEvent.event_type === 'dividend' ? 'Dividend' : 'Manual valuation';
                const eventAmount = assetEvent.event_type === 'opening'
                  ? Number(assetEvent.total_value || 0)
                  : assetEvent.event_type === 'purchase'
                    ? quantity * unitPrice + assetEvent.fees + assetEvent.taxes
                    : assetEvent.event_type === 'sale'
                      ? quantity * unitPrice - assetEvent.fees - assetEvent.taxes
                      : unitPrice;
                const amountLabel = assetEvent.event_type === 'opening' ? 'Opening cost basis'
                  : assetEvent.event_type === 'purchase' ? 'Purchase cost'
                    : assetEvent.event_type === 'sale' ? 'Sale proceeds' : `Market price per ${unit}`;
                const saleProfitLoss = assetEvent.event_type === 'sale' && investment && details
                  ? calculateInvestmentAssetEventRealizedProfitLoss(
                    investment,
                    details,
                    data.investmentAssetEvents.filter(event => event.investment_id === assetEvent.investment_id),
                    assetEvent.id,
                  )
                  : null;
                return (
                  <div key={assetEvent.id} className="flex items-center justify-between gap-3 rounded-xl border border-border/60 bg-background/50 p-3">
                    <div className="min-w-0">
                      <p className="truncate font-medium text-foreground">{investment?.name || 'Investment'}</p>
                      <p className="text-xs text-muted-foreground">{formatDisplayDate(assetEvent.date)} · {eventLabel}{assetEvent.date > todayKey ? ' · Scheduled — not in totals' : ''}</p>
                      {assetEvent.event_type !== 'valuation' && <p className="text-xs text-muted-foreground">{quantity} {unit}{assetEvent.event_type !== 'opening' && ` · ${formatCurrency(unitPrice)} per ${unit}`}</p>}
                    </div>
                    <div className="shrink-0 text-right text-xs">
                      <p className="font-medium text-foreground">{amountLabel} {formatCurrency(eventAmount)}</p>
                      {saleProfitLoss !== null && <p className={saleProfitLoss >= 0 ? 'text-success' : 'text-destructive'}>Realized P/L {formatCurrency(saleProfitLoss)}</p>}
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="rounded-xl border border-dashed border-border p-4 text-center">
              <CalendarDays className="mx-auto h-7 w-7 text-muted-foreground" />
              <p className="mt-2 font-medium text-foreground">No updates for {selectedMonthLabel}</p>
              <p className="mt-1 text-sm text-muted-foreground">Choose another month or use “Monthly update” on an investment to enter this period.</p>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Charts Section */}
      <div className="grid gap-3 sm:gap-4 xl:grid-cols-2">
        {/* Where your money is Pie Chart - Modern Trade Style */}
        <Card className="relative overflow-hidden border-border bg-card shadow-card">
          <CardHeader className="flex flex-row items-center justify-between px-4 pb-1 pt-3">
            <CardTitle className="text-base font-semibold flex items-center gap-2">
              <Target className="w-5 h-5 text-investment" />
              Where your money is
            </CardTitle>
            <Badge variant="outline" className="text-xs">
              {allocationData.length} Types · share of current value
            </Badge>
          </CardHeader>
          <CardContent>
            {allocationData.length > 0 ? (
              <div className="relative flex items-center gap-4">
                <div className="relative h-40 w-40 shrink-0 sm:h-44 sm:w-44">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <defs>
                        {allocationData.map((entry, index) => (
                          <linearGradient key={`gradient-${index}`} id={`allocationGradient-${index}`} x1="0" y1="0" x2="0" y2="1">
                            <stop offset="0%" stopColor={entry.color} stopOpacity={1} />
                            <stop offset="100%" stopColor={entry.color} stopOpacity={0.7} />
                          </linearGradient>
                        ))}
                        <filter id="allocationShadow" x="-20%" y="-20%" width="140%" height="140%">
                          <feDropShadow dx="0" dy="2" stdDeviation="3" floodOpacity="0.3"/>
                        </filter>
                      </defs>
                      <Pie
                        data={allocationData}
                        cx="50%"
                        cy="50%"
                        innerRadius={48}
                        outerRadius={74}
                        paddingAngle={3}
                        dataKey="value"
                        animationDuration={900}
                        animationEasing="ease-out"
                        stroke="hsl(var(--background))"
                        strokeWidth={2}
                        filter="url(#allocationShadow)"
                      >
                        {allocationData.map((entry, index) => (
                          <Cell 
                            key={`cell-${index}`} 
                            fill={`url(#allocationGradient-${index})`}
                            className="transition-all duration-300 hover:opacity-80"
                          />
                        ))}
                      </Pie>
                      <Tooltip content={<AllocationTooltip />} />
                    </PieChart>
                  </ResponsiveContainer>
                  <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
                    <p className="text-xs text-muted-foreground">Total value</p>
                    <p className="text-lg font-bold tabular-nums text-foreground">₹{allocationData.reduce((sum, d) => sum + d.value, 0).toLocaleString('en-IN')}</p>
                  </div>
                </div>
                <div className="min-w-0 flex-1 space-y-3" aria-label="Share of each investment type">
                  {[...allocationData].sort((a, b) => b.value - a.value).map((entry) => {
                    const total = allocationData.reduce((sum, d) => sum + d.value, 0) || 1;
                    const share = (entry.value / total) * 100;
                    return (
                      <div key={entry.name}>
                        <div className="flex items-center justify-between gap-3 text-sm">
                          <span className="flex min-w-0 items-center gap-2"><span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: entry.color }} /><span className="truncate font-semibold text-foreground">{entry.name}</span></span>
                        </div>
                        <p className="mt-0.5 text-[13px] tabular-nums text-muted-foreground">₹{entry.value.toLocaleString('en-IN')} · {share.toFixed(1)}%</p>
                        <div className="mt-1.5 h-2.5 overflow-hidden rounded-full bg-muted">
                          <div className="allocation-bar allocation-bar-shine h-full rounded-full" style={{ width: `${Math.max(share, 1.5)}%`, background: entry.color }} />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            ) : (
              <div className="h-40 sm:h-48 flex items-center justify-center text-muted-foreground">
                <div className="text-center">
                  <div className="w-20 h-20 mx-auto mb-4 rounded-full bg-investment/10 flex items-center justify-center">
                    <Target className="w-10 h-10 text-investment/50" />
                  </div>
                  <p className="font-medium">No investment allocation data</p>
                  <p className="text-sm mt-1">Add investments to see portfolio breakdown</p>
                </div>
              </div>
            )}
          </CardContent>
        </Card>

        {/* How your money grew Area Chart - Modern Trade Style */}
        <Card className="bg-gradient-card border-border shadow-card overflow-hidden">
          <CardHeader className="space-y-2 px-4 pb-1 pt-3 sm:flex sm:flex-row sm:items-center sm:justify-between sm:space-y-0">
            <CardTitle className="flex items-center gap-2 text-base font-semibold">
              <TrendingUp className="w-5 h-5 text-investment" />
              How your money grew
            </CardTitle>
            <div className="grid w-full grid-cols-5 gap-1 sm:flex sm:w-auto sm:gap-2" role="group" aria-label="Portfolio growth date range">
              {([
                { id: '1m', label: '1M' },
                { id: '3m', label: '3M' },
                { id: '6m', label: '6M' },
                { id: '1y', label: '1Y' },
                { id: 'all', label: 'All' },
              ] as const).map(({ id, label }) => (
                <Button key={id} type="button" variant={growthRange === id ? 'secondary' : 'ghost'} aria-pressed={growthRange === id} onClick={() => setGrowthRange(id)} className="h-11 min-w-0 px-3 text-xs">
                  {label}
                </Button>
              ))}
            </div>
          </CardHeader>
          <CardContent className="min-w-0 px-3 pb-3 pt-1 sm:px-4">
            {growthData.length > 0 && growthData.some(d => d.value > 0) ? (<>
              {(() => {
                const first = growthData[0];
                const last = growthData[growthData.length - 1];
                const added = (last?.netAdded ?? 0) - (first?.netAdded ?? 0);
                const market = ((last?.value ?? 0) - (first?.value ?? 0)) - added;
                return (
                  <div className="mb-2 px-1 text-sm" role="status">
                    <p className="font-semibold tabular-nums text-foreground">Now {formatCurrency(last?.value ?? 0)}</p>
                    <p className="mt-0.5 tabular-nums text-muted-foreground">
                      {added < 0 ? `You withdrew (net) ${formatCurrency(Math.abs(added))}` : `You added ${formatCurrency(added)}`}
                      {' · '}
                      <span className={market >= 0 ? 'text-success' : 'text-destructive'}>Market {market >= 0 ? 'gain' : 'loss'} {formatSignedCurrency(market)}</span>
                      {' in this period'}
                    </p>
                    <p className="mt-0.5 text-[11px] text-muted-foreground">Money you add is not growth: value change = you added + market gain/loss.</p>
                  </div>
                );
              })()}
              <div className="h-40 min-w-0 sm:h-48">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={growthData} margin={{ top: 8, right: 4, left: 0, bottom: 0 }}>
                    <defs>
                      <linearGradient id="investmentGrowthGradient" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="hsl(var(--investment))" stopOpacity={0.4} />
                        <stop offset="50%" stopColor="hsl(var(--investment))" stopOpacity={0.15} />
                        <stop offset="100%" stopColor="hsl(var(--investment))" stopOpacity={0.02} />
                      </linearGradient>
                      <linearGradient id="investmentLineGradient" x1="0" y1="0" x2="1" y2="0">
                        <stop offset="0%" stopColor="hsl(var(--investment))" stopOpacity={0.8} />
                        <stop offset="50%" stopColor="hsl(var(--investment))" stopOpacity={1} />
                        <stop offset="100%" stopColor="hsl(142, 76%, 46%)" stopOpacity={1} />
                      </linearGradient>
                    </defs>
                    <XAxis 
                      dataKey="date" 
                      axisLine={false} 
                      tickLine={false}
                      tick={{ fill: 'hsl(var(--muted-foreground))', fontSize: 9 }}
                      interval="preserveStartEnd"
                    />
                    <YAxis
                      domain={[(dataMin: number) => Math.max(0, Math.floor(dataMin * 0.92)), (dataMax: number) => Math.ceil(dataMax * 1.03)]}
                      axisLine={false} 
                      tickLine={false}
                      tick={{ fill: 'hsl(var(--muted-foreground))', fontSize: 9 }}
                      tickFormatter={(value) => `₹${(value / 1000).toFixed(0)}k`}
                      width={44}
                    />
                    <Tooltip
                      content={<GrowthTooltip />}
                      cursor={{ stroke: 'hsl(var(--muted-foreground))', strokeDasharray: '4 4', strokeOpacity: 0.55 }}
                    />
                    <ReferenceLine 
                      y={avgPortfolioValue} 
                      stroke="hsl(var(--muted-foreground))" 
                      strokeDasharray="4 4"
                      strokeOpacity={0.5}
                    />
                    <Area
                      type="monotone"
                      dataKey="value"
                      stroke="url(#investmentLineGradient)"
                      strokeWidth={2.5}
                      fill="url(#investmentGrowthGradient)"
                      dot={false}
                      activeDot={{
                        r: 7,
                        fill: 'hsl(var(--investment))',
                        stroke: 'hsl(var(--background))',
                        strokeWidth: 3,
                      }}
                    />
                  </AreaChart>
                </ResponsiveContainer>
                <div className="mt-2 flex flex-wrap items-center justify-center gap-x-4 gap-y-2 text-[11px] text-muted-foreground sm:text-xs">
                  <div className="flex items-center gap-1">
                    <div className="w-6 h-0.5 bg-gradient-to-r from-investment/80 to-investment rounded" />
                    <span>Portfolio Value</span>
                  </div>
                  <div className="flex items-center gap-1">
                    <div className="w-6 h-0.5 border-t border-dashed border-muted-foreground" />
                    <span>Avg value: {formatCurrency(avgPortfolioValue)} · {growthData.length} chart points</span>
                  </div>
                </div>
                <p className="mt-2 text-center text-[11px] text-muted-foreground">Tap the chart to see value, money you added and market gain/loss on any date. Dashed line = average value.</p>
              </div>
              </>) : (
              <div className="h-40 sm:h-48 flex items-center justify-center text-muted-foreground">
                <div className="text-center">
                  <div className="w-20 h-20 mx-auto mb-4 rounded-full bg-investment/10 flex items-center justify-center">
                    <TrendingUp className="w-10 h-10 text-investment/50" />
                  </div>
                  <p className="font-medium">No growth data available</p>
                  <p className="text-sm mt-1">Add investments to see portfolio growth</p>
                </div>
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Your holdings */}
      <Card className="border-border/80 bg-gradient-card shadow-sm">
        <CardHeader className="flex flex-row items-center justify-between px-4 pb-1 pt-3">
          <CardTitle className="text-base font-semibold flex items-center gap-2">
            <DollarSign className="w-5 h-5" />
            Investment Holdings
          </CardTitle>
          <Badge variant="secondary">{data.investments.length} holdings</Badge>
        </CardHeader>
        <CardContent>
          {hasRestrictedInvestments && <div className="mb-4 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-sm text-foreground sm:p-4">
            <p className="font-semibold">Some investments are read-only on your current plan.</p>
            <p className="mt-1 text-muted-foreground">{READ_ONLY_INVESTMENTS_COPY} {PAID_PLANS_NOT_OPEN}</p>
          </div>}
          {hasReachedInvestmentLimit && !hasRestrictedInvestments && <div className="mb-4 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-sm text-foreground sm:p-4">
            <p className="font-semibold">You’ve reached your investment limit of {investmentLimit}.</p>
            <p className="mt-1 text-muted-foreground">{PAID_PLANS_NOT_OPEN} Delete an investment to free a slot for a new one. Your existing investments stay fully editable.</p>
          </div>}
          {data.investments.length > 0 ? (
            <div className="grid grid-cols-1 gap-3 xl:grid-cols-2">
              {data.investments.map((investment) => {
                const canManageInvestment = investmentLimitLoaded
                  && (investmentLimit === null || manageableInvestmentIds.has(investment.id));
                const assetDetails = data.investmentAssetDetails.find(item => item.investment_id === investment.id);
                const assetMetrics = investmentAssetMetrics.get(investment.id);
                const assetEvents = data.investmentAssetEvents
                  .filter(event => event.investment_id === investment.id)
                  .sort((a, b) => b.date.localeCompare(a.date) || (b.created_at ?? '').localeCompare(a.created_at ?? ''));
                const needsOpeningBalance = assetDetails?.is_legacy_tracking
                  && !assetEvents.some(event => event.event_type === 'opening');
                const fdEvent = assetEvents.find(event => event.annual_interest_rate !== null || event.maturity_date);
                const profitSummary = holdingProfit(investment);
                const isScheduledHolding = investment.date > todayKey;
                const quantityText = assetMetrics
                  ? assetMetrics.remainingQuantity.toLocaleString('en-IN', { maximumFractionDigits: 8 })
                  : '';
                const redemptionTransaction = data.investmentTransactions.find(transaction =>
                  transaction.investment_id === investment.id && transaction.notes?.startsWith('Manual redemption:'));
                const redemptionProceeds = redemptionTransaction
                  ? Number(redemptionTransaction.notes?.match(/proceeds=([0-9.]+)/)?.[1] || 0) : 0;
                const redemptionInvested = redemptionTransaction ? -Number(redemptionTransaction.amount || 0) : 0;
                const statementSnapshots = data.investmentTransactions
                  .filter(transaction => transaction.investment_id === investment.id && transaction.notes?.startsWith(statementSnapshotPrefix))
                  .map(transaction => readStatementSnapshot(transaction, Number(investment.initial_invested || 0)))
                  .sort((a, b) => a.date.localeCompare(b.date));
                const latestSnapshot = statementSnapshots[statementSnapshots.length - 1];
                const previousSnapshot = statementSnapshots[statementSnapshots.length - 2];
                const lastNonZeroSnapshot = [...statementSnapshots].reverse().find(snapshot => snapshot.current > 0 || snapshot.invested > 0);
                const importedFullRedeem = redeemedDateFromNotes(investment.notes) && investment.invested === 0 && investment.current === 0
                  ? lastNonZeroSnapshot || (Number(investment.initial_invested || 0) > 0 ? {
                      date: redeemedDateFromNotes(investment.notes) || investment.date,
                      invested: Number(investment.initial_invested || 0),
                      current: Number(investment.initial_invested || 0),
                      units: 0,
                    } : null)
                  : null;
                const importedPartialRedeem = !redeemedDateFromNotes(investment.notes) && latestSnapshot && previousSnapshot
                  && previousSnapshot.invested > latestSnapshot.invested && latestSnapshot.invested >= 0
                  ? {
                      invested: previousSnapshot.invested - latestSnapshot.invested,
                      amount: previousSnapshot.invested > 0
                        ? (previousSnapshot.invested - latestSnapshot.invested) / previousSnapshot.invested * previousSnapshot.current
                        : Math.max(0, previousSnapshot.current - latestSnapshot.current),
                      date: latestSnapshot.date,
                    }
                  : null;
                const saleEvents = assetEvents.filter(event => event.event_type === 'sale');
                const soldOut = !!assetMetrics && assetMetrics.remainingQuantity <= 1e-8 && saleEvents.length > 0;
                const saleProceeds = saleEvents.reduce((sum, event) =>
                  sum + Number(event.quantity || 0) * Number(event.unit_price || 0) - Number(event.fees || 0) - Number(event.taxes || 0), 0);
                const statementReceivedAmount = statementRedeemProceedsFromNotes(investment.notes)
                  ?? statementRedeemProceedsFromNotes(latestSnapshot?.transaction?.notes);
                // "Value as of" for statement-imported holdings still held:
                // latest snapshot date, else the date stored at first import.
                const valueAsOfDate = !redeemedDateFromNotes(investment.notes)
                  ? latestSnapshot?.date || investment.notes?.match(/Value as of (\d{4}-\d{2}-\d{2})/)?.[1] || ''
                  : '';
                const endedSummary = importedFullRedeem ? {
                  amountLabel: statementReceivedAmount !== undefined ? 'Redeemed amount received' : 'Redeemed amount (estimate)',
                  amount: statementReceivedAmount ?? importedFullRedeem.current,
                  invested: importedFullRedeem.invested,
                  profit: (statementReceivedAmount ?? importedFullRedeem.current) - importedFullRedeem.invested,
                  date: redeemedDateFromNotes(investment.notes) || latestSnapshot?.date || importedFullRedeem.date,
                  accountId: null,
                } : redemptionTransaction && redeemedDateFromNotes(investment.notes) ? {
                  amountLabel: 'Redeemed amount',
                  amount: redemptionProceeds,
                  invested: redemptionInvested,
                  profit: redemptionProceeds - redemptionInvested,
                  date: redemptionTransaction.date,
                  accountId: redemptionTransaction.account_id,
                } : soldOut ? {
                  amountLabel: 'Sale amount received',
                  amount: saleProceeds,
                  invested: assetMetrics?.totalAcquisitionCost || 0,
                  profit: assetMetrics?.realizedProfitLoss || 0,
                  date: saleEvents[0]?.date || '',
                  accountId: saleEvents[0]?.account_id,
                } : null;
                const isEquityLike = ['Equity', 'ETF', 'Stocks'].includes(investment.type);
                const equityAcquisitions = assetEvents.filter(event => event.event_type === 'opening' || event.event_type === 'purchase');
                const equityBoughtQty = equityAcquisitions.reduce((sum, event) => sum + Number(event.quantity || 0), 0);
                const equityGross = equityAcquisitions.reduce((sum, event) => sum + (event.event_type === 'opening'
                  ? Math.max(0, Number(event.total_value || 0) - Number(event.fees || 0) - Number(event.taxes || 0))
                  : Number(event.quantity || 0) * Number(event.unit_price || 0)), 0);
                const equityTotalCharges = equityAcquisitions.reduce((sum, event) => sum + (event.event_type === 'opening'
                  ? Math.max(0, Number(event.total_value || 0) - Number(event.quantity || 0) * Number(event.unit_price || 0))
                  : Number(event.fees || 0) + Number(event.taxes || 0)), 0);
                const equityRemainingRatio = equityBoughtQty > 0 && assetMetrics
                  ? Math.min(1, assetMetrics.remainingQuantity / equityBoughtQty) : 0;
                const equityDetailRows: [string, string][] = isEquityLike && assetMetrics ? [
                  [investment.type === 'ETF' ? 'ETF Name' : 'Stock Name', investment.name],
                  [investment.type === 'ETF' ? 'ETF Symbol' : 'Stock Symbol', assetDetails?.symbol || '—'],
                  ['Exchange', assetDetails?.exchange === 'NSE/BSE' ? 'NSE / BSE' : assetDetails?.exchange || '—'],
                  ['Quantity', quantityText || '—'],
                  ['Buy Price', equityBoughtQty > 0 ? formatCurrency(equityGross / equityBoughtQty) : '—'],
                  ['Total Investment', formatCurrency(investment.invested)],
                  ['Buy Date', equityAcquisitions[0]?.date ? formatDisplayDate(equityAcquisitions[0].date) : formatDisplayDate(investment.date)],
                  ['Current Market Price', assetMetrics.currentUnitPrice !== null
                    ? `${formatCurrency(assetMetrics.currentUnitPrice)} (${assetDetails?.price_source === 'live' ? 'Live delayed' : 'Manual'})` : '—'],
                  ['Current Market Value', formatCurrency(investment.current)],
                  ['Unrealized P&L', formatSignedCurrency(profitSummary.unrealizedProfitLoss)],
                  ['Brokerage & Charges', formatCurrency(equityTotalCharges * equityRemainingRatio)],
                  ['Demat Broker', assetDetails?.broker || '—'],
                  ['Portfolio', assetDetails?.portfolio_name || (investment.type === 'ETF' ? 'Indian ETF' : 'Indian Equity')],
                ] : [];
                const mainMetrics: { label: string; value: string; tone?: string }[] =
                  endedSummary ? [
                    { label: endedSummary.amountLabel, value: formatCurrency(endedSummary.amount) },
                    {
                      label: profitSummary.totalProfitLoss >= 0 ? 'Total profit (realised)' : 'Total loss (realised)',
                      value: `${formatSignedCurrency(profitSummary.totalProfitLoss)}${profitSummary.totalInvestedBasis > 0 ? ` (${profitSummary.overallReturnPercentage > 0 ? '+' : ''}${profitSummary.overallReturnPercentage.toFixed(1)}% overall)` : ''}`,
                      tone: profitSummary.totalProfitLoss >= 0 ? 'text-success' : 'text-destructive',
                    },
                    { label: soldOut && !redeemedDateFromNotes(investment.notes) ? 'Sold on' : 'Redeemed on', value: endedSummary.date ? formatDisplayDate(endedSummary.date) : '—' },
                  ] : investment.type === 'FD' && assetMetrics ? [
                    { label: 'Deposit', value: formatCurrency(investment.invested) },
                    { label: 'Interest', value: fdEvent?.annual_interest_rate ? `${fdEvent.annual_interest_rate}% / year` : '—' },
                    { label: 'Current value', value: formatCurrency(investment.current) },
                  ] : investment.type === 'Real Estate' && assetMetrics && assetDetails && (['Sq.ft', 'Cent', 'Acre', 'Sq.yard', 'Ground', 'Hectare'].includes(assetDetails.unit_label) || parseRealEstateDetails(investment.notes).area) ? [
                    { label: 'Invested', value: formatCurrency(investment.invested) },
                    { label: 'Area remaining', value: (() => { const prop = parseRealEstateDetails(investment.notes); const unit = prop.areaUnit || assetDetails.unit_label; const original = assetEvents.find(item => item.event_type === 'opening' || item.event_type === 'purchase')?.quantity || 0; const area = prop.area && original > 0 ? prop.area * assetMetrics.remainingQuantity / original : assetMetrics.remainingQuantity; return `${area.toLocaleString('en-IN', { maximumFractionDigits: 4 })} ${unit === 'Cent' && area !== 1 ? 'cents' : unit === 'Acre' && area !== 1 ? 'acres' : unit}`; })() },
                    { label: 'Current value', value: formatCurrency(investment.current) },
                  ] : investment.type === 'RD' && assetMetrics ? [
                    { label: 'Paid principal', value: formatCurrency(investment.invested) },
                    { label: 'Monthly', value: assetDetails?.monthly_amount ? formatCurrency(assetDetails.monthly_amount) : '—' },
                    { label: 'Maturity', value: assetDetails?.maturity_amount ? formatCurrency(assetDetails.maturity_amount) : formatCurrency(investment.current) },
                  ] : assetMetrics && ['Gold', 'Silver', 'Crypto', 'Stocks', 'Equity', 'ETF', 'Custom'].includes(investment.type) ? [
                    { label: isEquityLike ? 'Total Investment' : 'Invested', value: formatCurrency(investment.invested) },
                    {
                      label: investment.type === 'Gold' || investment.type === 'Silver' ? 'Weight'
                        : investment.type === 'Crypto' ? 'Coins'
                        : ['Stocks', 'Equity', 'ETF'].includes(investment.type) ? 'Quantity' : 'Quantity',
                      value: investment.type === 'Gold' || investment.type === 'Silver' ? `${quantityText} grams`
                        : investment.type === 'Custom' ? `${quantityText} ${assetDetails?.unit_label || ''}`.trim()
                        : quantityText,
                    },
                    { label: isEquityLike ? 'Current Market Value' : 'Current value', value: formatCurrency(investment.current) },
                  ] : [
                    { label: 'Invested still held', value: formatCurrency(investment.invested) },
                    { label: 'Current value', value: formatCurrency(investment.current) },
                  ];
                return (
                  <div 
                    key={investment.id} 
                    className="space-y-2 rounded-2xl border border-border/70 bg-background/60 p-3 shadow-sm transition-shadow hover:shadow-card"
                  >
                    {/* Main Investment Info */}
                    <div className="flex flex-col gap-3">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2 mb-2">
                          <Badge variant="outline" className="text-xs">
                            {investment.type === 'Custom' && investment.customType ? investment.customType
                              : investment.type === 'Crypto' ? 'Cryptocurrency'
                                : investment.type === 'FD' ? 'Fixed Deposit' : investment.type}
                          </Badge>
                          {valueAsOfDate && <Badge variant="secondary" className="text-xs">Value as of {formatDisplayDate(valueAsOfDate)}</Badge>}
                          {assetDetails?.purity && <Badge variant="secondary">{assetDetails.purity}</Badge>}
                          {!canManageInvestment && investmentLimitLoaded && <Badge variant="outline" className="border-amber-500/40 text-amber-700">Read-only</Badge>}
                          {isScheduledHolding && <Badge variant="outline" className="border-amber-500/40 text-amber-700 dark:text-amber-300">Scheduled — not in totals</Badge>}
                          {redeemedDateFromNotes(investment.notes) && <Badge variant="outline" className="gap-1 border-muted-foreground/30 text-muted-foreground"><CheckCircle2 className="h-3 w-3" /> Redeemed</Badge>}
                          {soldOut && !redeemedDateFromNotes(investment.notes) && <Badge variant="outline" className="gap-1 border-muted-foreground/30 text-muted-foreground"><CheckCircle2 className="h-3 w-3" /> Sold</Badge>}
                        </div>
                        <p className={`mb-2 break-words text-base font-semibold leading-snug text-foreground ${redeemedDateFromNotes(investment.notes) || soldOut ? 'text-muted-foreground line-through' : ''}`}>{investment.name}</p>
                        <div className={`grid gap-2 text-sm ${mainMetrics.length === 2 ? 'grid-cols-2' : 'grid-cols-3'}`}>
                          {mainMetrics.map(metric => (
                            <div key={metric.label} className="min-w-0">
                              <p className="text-xs text-muted-foreground">{metric.label}</p>
                              <p className={`truncate font-medium tabular-nums ${metric.tone || 'text-foreground'}`}>{metric.value}</p>
                            </div>
                          ))}
                        </div>
                        {!endedSummary && (
                          <div className="mt-2 text-[13px] leading-5">
                            <p className="tabular-nums text-muted-foreground">
                              {isEquityLike ? 'Unrealized P&L' : `Unrealised${investment.type === 'FD' ? ' (interest earned)' : ''}`} <span className={profitSummary.unrealizedProfitLoss >= 0 ? 'font-semibold text-success' : 'font-semibold text-destructive'}>{formatSignedCurrency(profitSummary.unrealizedProfitLoss)}</span>
                              {' · '}Realised <span className={profitSummary.realizedProfitLoss >= 0 ? 'font-semibold text-success' : 'font-semibold text-destructive'}>{formatSignedCurrency(profitSummary.realizedProfitLoss)}</span>
                            </p>
                            <p className="tabular-nums text-muted-foreground">
                              Total profit <span className={profitSummary.totalProfitLoss >= 0 ? 'font-semibold text-success' : 'font-semibold text-destructive'}>{formatSignedCurrency(profitSummary.totalProfitLoss)}</span>
                              {profitSummary.totalInvestedBasis > 0 && <> · Overall return {profitSummary.overallReturnPercentage > 0 ? '+' : ''}{profitSummary.overallReturnPercentage.toFixed(1)}% on {formatCurrency(profitSummary.totalInvestedBasis)} total invested (incl. sold/redeemed, not per year)</>}
                            </p>
                          </div>
                        )}
                        {endedSummary && (
                          <div className="mt-2 flex flex-wrap gap-1.5">
                            <span className="rounded-full bg-muted/70 px-2.5 py-1 text-xs text-muted-foreground">
                              Total invested basis: <span className="font-semibold tabular-nums text-foreground">{formatCurrency(profitSummary.totalInvestedBasis || endedSummary.invested)}</span> · Unrealised {formatCurrency(0)}
                            </span>
                            {endedSummary.accountId && (
                              <span className="rounded-full bg-muted/70 px-2.5 py-1 text-xs text-muted-foreground">
                                Received in: <span className="font-semibold text-foreground">{data.accounts.find(account => account.id === endedSummary.accountId)?.name || 'Archived account'}</span>
                              </span>
                            )}
                          </div>
                        )}
                        {importedPartialRedeem && !endedSummary && (
                          <div className="mt-2 flex flex-wrap gap-1.5">
                            <span className="rounded-full bg-muted/70 px-2.5 py-1 text-xs text-muted-foreground">
                              Redeemed in import: <span className="font-semibold tabular-nums text-foreground">{formatCurrency(importedPartialRedeem.amount)}</span>
                              {' '}on {formatDisplayDate(importedPartialRedeem.date)}
                            </span>
                          </div>
                        )}
                        {assetDetails && assetMetrics && !endedSummary && (() => {
                          const qty = assetMetrics.remainingQuantity;
                          const price = assetMetrics.currentUnitPrice;
                          const profitChip: { label: string; value: string }[] = [];
                          const chips: { label: string; value: string }[] =
                            investment.type === 'Gold' || investment.type === 'Silver' ? [
                              ...(assetDetails.purity ? [{ label: 'Purity', value: assetDetails.purity }] : []),
                              ...(price !== null ? [{ label: 'Rate used', value: `₹${Math.round(price).toLocaleString('en-IN')}/g` }] : []),
                              ...profitChip,
                            ] : investment.type === 'Crypto' ? [
                              ...(price !== null ? [{ label: 'Price per coin', value: formatCurrency(price) }] : []),
                              ...profitChip,
                            ] : ['Stocks', 'Equity', 'ETF'].includes(investment.type) ? [
                              ...profitChip,
                            ] : investment.type === 'RD' ? [
                              ...(assetDetails.bank_name ? [{ label: 'Bank', value: `${assetDetails.bank_name}${assetDetails.last_four ? ` ••${assetDetails.last_four}` : ''}` }] : []),
                              ...(assetDetails.annual_rate != null ? [{ label: 'Interest', value: `${assetDetails.annual_rate}% / year` }] : []),
                              ...(assetDetails.maturity_date ? [{ label: 'Matures', value: formatDisplayDate(assetDetails.maturity_date) }] : []),
                              ...(assetDetails.monthly_amount && assetDetails.tenure_months ? [{ label: 'Balance to pay', value: formatCurrency(Math.max(0, assetDetails.monthly_amount * assetDetails.tenure_months - investment.invested)) }] : []),
                              { label: 'Interest earned', value: formatCurrency(Math.max(0, investment.current - investment.invested)) },
                            ] : investment.type === 'FD' ? [
                              ...(fdEvent?.maturity_date ? [{ label: 'Maturity', value: formatDisplayDate(fdEvent.maturity_date) }] : []),
                              ...profitChip,
                            ] : investment.type === 'Real Estate' ? (() => {
                              const property = parseRealEstateDetails(investment.notes);
                              const remainingUnit = property.areaUnit || assetDetails.unit_label;
                              const originalQuantity = assetEvents.find(item => item.event_type === 'opening' || item.event_type === 'purchase')?.quantity || 0;
                              const remainingArea = property.area && originalQuantity > 0
                                ? property.area * assetMetrics.remainingQuantity / originalQuantity
                                : assetMetrics.remainingQuantity;
                              const areaSqft = remainingArea * (AREA_UNIT_TO_SQFT[remainingUnit] || 0);
                              return [
                                ...(property.propertyType ? [{ label: 'Type', value: property.propertyType }] : []),
                                ...(property.location ? [{ label: 'Location', value: property.location }] : []),
                                ...(!['Sq.ft', 'Cent', 'Acre', 'Sq.yard', 'Ground', 'Hectare'].includes(remainingUnit) && property.area && property.areaUnit ? [{
                                  label: 'Area',
                                  value: `${property.area.toLocaleString('en-IN', { maximumFractionDigits: 4 })} ${property.areaUnit}`,
                                }] : []),
                                ...(areaSqft > 0 ? [{ label: 'Current rate', value: `${formatCurrency(investment.current / areaSqft)}/sq.ft` }] : []),
                              ];
                            })() : [
                              ...(price !== null ? [{ label: 'Price per unit', value: formatCurrency(price) }] : []),
                              ...profitChip,
                            ];
                          if (isEquityLike && equityDetailRows.length > 0) {
                            return (
                              <div className="mt-2.5 overflow-hidden rounded-xl border" aria-label={`${investment.type} details`}>
                                {equityDetailRows.map(([label, value]) => (
                                  <div key={label} className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-3 border-b px-3 py-2 text-[13px] last:border-b-0">
                                    <span className="text-muted-foreground">{label}</span>
                                    <span className="min-w-0 break-words text-right font-medium tabular-nums">{value}</span>
                                  </div>
                                ))}
                              </div>
                            );
                          }
                          if (chips.length === 0 && !assetMetrics.valuationDate) return null;
                          return (
                            <div className="mt-2.5 flex flex-wrap gap-1.5" aria-label={`${investment.type} details`}>
                              {chips.map(chip => (
                                <span key={chip.label} className="rounded-full bg-muted/70 px-2.5 py-1 text-xs text-muted-foreground">
                                  {chip.label}: <span className="font-semibold tabular-nums text-foreground">{chip.value}</span>
                                </span>
                              ))}
                              {assetMetrics.valuationDate && <span className="rounded-full bg-muted/70 px-2.5 py-1 text-xs text-muted-foreground">Valued: <span className="font-semibold text-foreground">{formatDisplayDate(assetMetrics.valuationDate)}</span></span>}
                            </div>
                          );
                        })()}
                      </div>
                      <div className="flex flex-wrap items-center gap-2 border-t border-border/60 pt-3">
                        {assetDetails && canManageInvestment && investment.type === 'RD' && assetDetails.status !== 'closed' && !soldOut && <>
                          <Button className="h-11" variant="outline" onClick={() => setRdEquityAction({ investment, mode: 'installment' })}>Mark installment paid</Button>
                          <Button className="h-11" variant="outline" onClick={() => setRdEquityAction({ investment, mode: 'close' })}>Close / maturity</Button>
                        </>}
                        {assetDetails && canManageInvestment && ['Equity', 'ETF', 'Stocks'].includes(investment.type) && !soldOut && (
                          <Button className="h-11" variant="outline" onClick={() => setRdEquityAction({ investment, mode: 'dividend' })}>Add dividend</Button>
                        )}
                        {assetDetails && canManageInvestment && !redeemedDateFromNotes(investment.notes) && investment.type !== 'RD' && <>
                          <Button className="h-11" variant="outline" onClick={() => setAssetEventDialog({ investment, eventType: 'purchase' })}>
                            <Wallet className="mr-1 h-3 w-3" /> {investment.type === 'Real Estate' ? 'Add area' : 'Add purchase'}
                          </Button>
                          <Button className="h-11" variant="outline" onClick={() => setAssetEventDialog({ investment, eventType: 'valuation' })}>
                            Update value
                          </Button>
                          {investment.type === 'Real Estate' && <>
                            <Button className="h-11" variant="outline" onClick={() => setPropertyMoneyDialog({ investment, mode: 'spending' })}>
                              Add spending
                            </Button>
                            <Button className="h-11" variant="outline" onClick={() => setPropertyMoneyDialog({ investment, mode: 'rent' })}>
                              Add rent
                            </Button>
                          </>}
                        </>}
                        {assetDetails && investment.type !== 'RD' && !redeemedDateFromNotes(investment.notes) && (assetMetrics?.remainingQuantity ?? 0) > 0 && <Button
                          className="h-11"
                          variant="outline"
                          onClick={() => setAssetEventDialog({ investment, eventType: 'sale' })}
                        >
                          <CircleDollarSign className="mr-1 h-3 w-3" /> {investment.type === 'Real Estate' ? 'Sell property' : 'Sell / withdraw'}
                        </Button>}
                        {(!assetDetails && investment.type !== 'Mutual Fund' || needsOpeningBalance) && canManageInvestment && !redeemedDateFromNotes(investment.notes) && <Button
                          className="h-11"
                          variant="outline"
                          onClick={() => { setAssetSetupTarget(investment); setAssetSetupOpen(true); }}
                        >
                          {needsOpeningBalance ? 'Complete setup' : 'Set up tracking'}
                        </Button>}
                        {!assetDetails && canManageInvestment && !redeemedDateFromNotes(investment.notes) && <Button
                          onClick={() => handleAddMoney(investment.id, investment.name)}
                          className="h-11 bg-investment/10 border-investment/30 text-investment hover:bg-investment/20"
                          variant="outline"
                        >
                          <Wallet className="w-3 h-3 mr-1" /> Monthly Update
                        </Button>}
                        {!assetDetails && !redeemedDateFromNotes(investment.notes) && <Button
                          className="h-11"
                          variant="outline"
                          onClick={() => { setRedemptionTarget(investment); setRedemptionDate(istToday()); setRedemptionProceeds(''); setRedemptionMode('partial'); setRedemptionInvested(''); setRedemptionError(''); setRedemptionAccountId(getDefaultAccountId(data.accounts)); }}
                        >
                          <CircleDollarSign className="mr-1 h-3 w-3" /> Redeem
                        </Button>}
                        <Button
                          className="h-11"
                          variant="ghost"
                          onClick={() => toggleInvestmentHistory(investment.id)}
                        >
                          <History className="w-3 h-3 mr-1" />
                          {expandedInvestments.has(investment.id) ? (
                            <ChevronUp className="w-3 h-3" />
                          ) : (
                            <ChevronDown className="w-3 h-3" />
                          )}
                        </Button>
                        <EditDeleteMenu
                          onEdit={() => handleEdit(investment.id)}
                          onDelete={() => handleDelete(investment.id)}
                          canEdit={canManageInvestment}
                          itemName="investment entry"
                          deleteTitle="Delete Investment Entry"
                          deleteDescription="Are you sure you want to delete this investment entry? This action cannot be undone."
                        />
                      </div>
                    </div>

                    {/* Investment Summary */}
                    <div className="flex items-center justify-between text-sm">
                      <div className="flex items-center gap-1 text-muted-foreground">
                        <Calendar className="w-3 h-3" />
                        Started: {formatDisplayDate(investment.date)}
                      </div>
                    </div>
                    {!canManageInvestment && investmentLimitLoaded && <p className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-2 text-xs text-foreground">
                      Read-only on your current plan: editing, purchases and valuations are locked, but sales, withdrawals, history, and deletion remain available. Your oldest investments inside the limit stay fully editable. Paid plans aren’t open yet.
                    </p>}

                    {/* Transaction History */}
                    {expandedInvestments.has(investment.id) && (
                      <>
                        <Separator />
                        <div className="space-y-2">
                          <h4 className="text-sm font-medium text-muted-foreground flex items-center gap-2">
                            <History className="w-3 h-3" />
                            Transaction History
                          </h4>
                          {getInvestmentTransactions(investment.id).length > 0 || assetEvents.length > 0 ? (
                            <div className="space-y-2 max-h-32 overflow-y-auto">
                              {getInvestmentTransactions(investment.id).map((transaction) => (
                                <div key={transaction.id} className="flex items-center justify-between text-xs p-2 bg-secondary/30 rounded">
                                  <div className="flex-1">
                                    <span className="font-medium">{transaction.notes?.startsWith('Manual redemption:') ? 'Redemption' : transaction.notes?.startsWith(statementSnapshotPrefix) ? 'Statement snapshot' : 'Monthly update'}</span>
                                    <p className="text-muted-foreground">{formatDisplayDate(transaction.date)}</p>
                                    {transaction.account_id && <p className="text-muted-foreground">{data.accounts.find(account => account.id === transaction.account_id)?.name || 'Archived account'}</p>}
                                    {transaction.linked_note_id && reminderTitles[transaction.linked_note_id] && <p className="font-medium text-primary">Linked reminder: {reminderTitles[transaction.linked_note_id]}</p>}
                                    {visibleNote(transaction.notes) && (
                                      <p className="text-muted-foreground text-xs mt-1">{visibleNote(transaction.notes)}</p>
                                    )}
                                  </div>
                                  <div className="flex items-center gap-2">
                                    <div className="text-right">
                                      <span className="font-semibold text-investment">
                                        {transaction.notes?.startsWith('Manual redemption:') ? 'Redeemed capital ' : transaction.notes?.startsWith(statementSnapshotPrefix) ? 'Invested change ' : 'Contribution '}{formatCurrency(transaction.amount)}
                                      </span>
                                      {transaction.profit_loss !== undefined && transaction.profit_loss !== 0 && (
                                        <p className={`text-xs ${transaction.profit_loss >= 0 ? 'text-success' : 'text-destructive'}`}>
                                          {realizedProfitLossFromNotes(transaction.notes) !== undefined ? 'Realized P/L' : transaction.notes?.includes('kind=basis') || transaction.notes?.includes('lifetime gain/loss') ? 'Snapshot P/L' : 'P/L'}: {formatCurrency(realizedProfitLossFromNotes(transaction.notes) ?? Number(transaction.profit_loss || 0))}
                                        </p>
                                      )}
                                    </div>
                                    {canManageInvestment && !assetDetails && !transaction.notes?.startsWith(statementSnapshotPrefix) && <EditDeleteMenu
                                      canDelete={!transaction.notes?.startsWith('Manual redemption:')}
                                      onEdit={() => {
                                        if (transaction.notes?.startsWith('Manual redemption:')) {
                                          setEditingRedemption(transaction);
                                          setEditingRedemptionDate(transaction.date);
                                          setEditingRedemptionProceeds(transaction.notes.match(/proceeds=([0-9.]+)/)?.[1] || '');
                                          setEditingRedemptionAccountId(transaction.account_id ?? null);
                                        } else handleEditTransaction(transaction.id, investment);
                                      }}
                                      onDelete={() => handleDeleteTransaction(transaction.id)}
                                      itemName="transaction"
                                      deleteTitle="Delete Transaction"
                                      deleteDescription="Deleting this update will change this month and later portfolio totals."
                                    />}
                                  </div>
                                </div>
                              ))}
                              {assetEvents.map(assetEvent => {
                                const eventLabel = propertySpendingKind(assetEvent.notes)
                                  ? propertySpendingLabel(assetEvent.notes)
                                  : investment.type === 'Real Estate'
                                  ? assetEvent.event_type === 'opening' ? 'Opening balance'
                                    : assetEvent.event_type === 'purchase' ? 'Area added'
                                      : assetEvent.event_type === 'sale' ? 'Property sale' : 'Current value updated'
                                  : assetEvent.event_type === 'opening' ? 'Opening balance'
                                    : assetEvent.event_type === 'purchase' ? 'Purchase'
                                      : assetEvent.event_type === 'sale' ? 'Sale / withdrawal' : 'Manual valuation';
                                const eventTotal = propertySpendingKind(assetEvent.notes)
                                  ? assetEvent.fees
                                  : assetEvent.event_type === 'dividend'
                                  ? assetEvent.total_value ?? 0
                                  : assetEvent.event_type === 'valuation'
                                  ? assetEvent.unit_price ?? 0
                                  : assetEvent.event_type === 'opening'
                                    ? assetEvent.total_value ?? 0
                                    : (assetEvent.quantity ?? 0) * (assetEvent.unit_price ?? 0)
                                      + (assetEvent.event_type === 'purchase' ? assetEvent.fees + assetEvent.taxes : -assetEvent.fees - assetEvent.taxes);
                                const realizedOnSale = assetDetails
                                  ? calculateInvestmentAssetEventRealizedProfitLoss(investment, assetDetails, assetEvents, assetEvent.id)
                                  : null;
                                return (
                                  <div key={assetEvent.id} className="flex items-start justify-between gap-3 rounded bg-secondary/30 p-2 text-xs">
                                    <div className="min-w-0">
                                      <span className="font-medium">{eventLabel}</span>
                                      <p className="text-muted-foreground">{formatDisplayDate(assetEvent.date)}</p>
                                      {assetEvent.quantity !== null && assetEvent.quantity > 0 && (() => {
                                        const prop = investment.type === 'Real Estate' ? parseRealEstateDetails(investment.notes) : {};
                                        const original = assetEvents.find(item => item.event_type === 'opening' || item.event_type === 'purchase')?.quantity || 0;
                                        const scale = prop.area && original > 0 ? prop.area / original : 1;
                                        const unit = prop.areaUnit || assetDetails?.unit_label;
                                        return <p className="text-muted-foreground">{(assetEvent.quantity * scale).toLocaleString('en-IN', { maximumFractionDigits: 4 })} {unit} × {formatCurrency((assetEvent.unit_price ?? 0) / scale)}{investment.type === 'Real Estate' ? ` per ${unit}` : ''}</p>;
                                      })()}
                                      {assetEvent.event_type === 'valuation' && <p className="text-muted-foreground">{investment.type === 'Real Estate' ? `Property value: ${formatCurrency(assetEvent.unit_price ?? 0)}` : `${investment.type === 'FD' ? 'Value' : 'Price'} per ${investment.type === 'FD' ? '₹1 principal' : assetDetails?.unit_label}: ${formatCurrency(assetEvent.unit_price ?? 0)}`}</p>}
                                      {investment.type === 'FD' && assetEvent.annual_interest_rate !== null && <p className="text-muted-foreground">{assetEvent.annual_interest_rate}% · {humanizeEnum(assetEvent.compounding_frequency)} · matures {assetEvent.maturity_date}</p>}
                                      {!propertySpendingKind(assetEvent.notes) && (assetEvent.fees > 0 || assetEvent.taxes > 0) && <p className="text-muted-foreground">{investment.type === 'Real Estate' ? `Charges ${formatCurrency(assetEvent.fees + assetEvent.taxes)}` : `Fees ${formatCurrency(assetEvent.fees)} · taxes ${formatCurrency(assetEvent.taxes)}`}</p>}
                                      {realizedOnSale !== null && <p className={realizedOnSale >= 0 ? 'text-success' : 'text-destructive'}>{realizedOnSale >= 0 ? 'Sale profit' : 'Sale loss'} {formatCurrency(realizedOnSale)}</p>}
                                      {assetEvent.account_id && <p className="text-muted-foreground">{assetEvent.event_type === 'sale' || assetEvent.event_type === 'dividend' ? 'Received in' : 'Paid from'}: {data.accounts.find(account => account.id === assetEvent.account_id)?.name || 'Archived account'}</p>}
                                      {visibleNote(assetEvent.notes) && <p className="mt-1 text-muted-foreground">{visibleNote(assetEvent.notes)}</p>}
                                    </div>
                                    <div className="flex shrink-0 items-start gap-1">
                                      <span className="font-semibold text-investment">{formatCurrency(eventTotal)}</span>
                                      {canManageInvestment && (
                                        <EditDeleteMenu
                                          onEdit={() => propertySpendingKind(assetEvent.notes)
                                            ? setPropertyMoneyDialog({ investment, mode: 'spending', editingEvent: assetEvent })
                                            : setEditingAssetEvent({ investment, event: assetEvent })}
                                          onDelete={() => { void deleteInvestmentAssetEvent(assetEvent.id); }}
                                          canDelete={assetEvent.event_type !== 'opening'}
                                          itemName="transaction"
                                          deleteTitle="Delete Transaction"
                                          deleteDescription="Deleting this transaction will recalculate invested, current value and profit/loss."
                                        />
                                      )}
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          ) : (
                            <p className="text-xs text-muted-foreground">No additional transactions yet</p>
                          )}
                        </div>
                      </>
                    )}
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="py-12 text-center text-muted-foreground">
              <DollarSign className="w-16 h-16 mx-auto mb-4 opacity-50" />
              <h3 className="text-lg font-medium mb-2">No Investments</h3>
              <p className="text-sm mb-4">Start building your portfolio by adding your first investment</p>
              <Button onClick={openAddInvestmentDialog} className="bg-investment text-white" disabled={!investmentLimitLoaded || hasReachedInvestmentLimit}>
                <Plus className="w-4 h-4 mr-2" />
                Add Investment
              </Button>
            </div>
          )}
        </CardContent>
      </Card>
      
      <AIInsightsCard title="AI investment tips" focus="investments" autoGenerate isDataLoading={isFinancialLoading} />
      <RdEquityInvestmentForm open={rdEquityOpen} onClose={() => { setRdEquityOpen(false); setRdEquityEditing(null); }}
        initialKind={rdEquityKind} editing={rdEquityEditing} />
      {rdEquityAction && <RdEquityActionForm open onClose={() => setRdEquityAction(null)}
        investment={rdEquityAction.investment} mode={rdEquityAction.mode} />}
      <InvestmentForm
        open={isFormOpen} 
        onClose={() => {
          setIsFormOpen(false);
          setEditingEntry(null);
        }}
        editingId={editingEntry}
      />
      <InvestmentAssetSetupForm
        open={assetSetupOpen}
        onClose={() => {
          setAssetSetupOpen(false);
          setAssetSetupTarget(null);
        }}
        onSelectMutualFund={selectMutualFundFromAssetForm}
        existingInvestment={assetSetupTarget}
        initialType={assetSetupInitialType}
      />
      {assetEventDialog && <InvestmentAssetEventForm
        open
        onClose={() => setAssetEventDialog(null)}
        investment={assetEventDialog.investment}
        eventType={assetEventDialog.eventType}
      />}
      {propertyMoneyDialog && <PropertyMoneyForm
        open
        onClose={() => setPropertyMoneyDialog(null)}
        investment={propertyMoneyDialog.investment}
        mode={propertyMoneyDialog.mode}
        editingEvent={propertyMoneyDialog.editingEvent}
      />}
      {editingAssetEvent && <InvestmentAssetEventForm
        open
        onClose={() => setEditingAssetEvent(null)}
        investment={editingAssetEvent.investment}
        eventType={editingAssetEvent.event.event_type}
        editingEvent={editingAssetEvent.event}
      />}

      <FormDialog
        open={!!redemptionTarget}
        onClose={() => setRedemptionTarget(null)}
        title="Redeem investment"
        description={`${redemptionTarget?.name ?? ''} · Invested ${formatCurrency(redemptionTarget?.invested || 0)} · Current value ${formatCurrency(redemptionTarget?.current || 0)}`}
        onSave={() => saveManualRedemption()}
        saveLabel={redemptionMode === 'full' ? 'Save full redeem' : 'Save partial redeem'}
        saveClassName="bg-investment text-white"
        saving={isRedeeming}
        dirty={isRedemptionDirty}
        size="sm"
      >
        <div className="space-y-4">
            <div className="grid grid-cols-2 gap-2" role="group" aria-label="Redeem type">
              <Button type="button" className="h-11" variant={redemptionMode === 'partial' ? 'default' : 'outline'} onClick={() => setRedemptionMode('partial')}>Partial redeem</Button>
              <Button type="button" className="h-11" variant={redemptionMode === 'full' ? 'default' : 'outline'} onClick={() => { setRedemptionMode('full'); setRedemptionInvested(String(redemptionTarget?.invested || '')); setRedemptionProceeds(String(redemptionTarget?.current || '')); }}>Full redeem</Button>
            </div>
            <div className="space-y-2">
              <Label htmlFor="redemption-date">Redeem date</Label>
              <Input id="redemption-date" type="date" max={istToday()} value={redemptionDate} onChange={event => setRedemptionDate(event.target.value)} />
              {redemptionErrorFor('redemption-date')}
            </div>
            <div className="space-y-2">
              <Label htmlFor="redemption-proceeds">Amount received (₹)</Label>
              <Input id="redemption-proceeds" className="h-12 text-base" type="number" min="0" step="0.01" inputMode="decimal" placeholder="e.g. 5000" value={redemptionProceeds} onChange={event => {
                setRedemptionProceeds(event.target.value);
                if (redemptionMode === 'partial' && redemptionTarget && redemptionTarget.current > 0) {
                  const received = Number(event.target.value);
                  if (received > 0) setRedemptionInvested(String(Math.round(Math.min(redemptionTarget.invested, received * redemptionTarget.invested / redemptionTarget.current))));
                }
              }} />
            </div>
            {redemptionErrorFor('redemption-proceeds')}
            {redemptionMode === 'partial' && <div className="space-y-2">
              <Label htmlFor="redemption-invested">Invested amount redeemed (₹)</Label>
              <Input id="redemption-invested" className="h-12 text-base" type="number" min="0" step="0.01" inputMode="decimal" placeholder="Auto-calculated, you can change" value={redemptionInvested} onChange={event => setRedemptionInvested(event.target.value)} />
              <p className="text-xs text-muted-foreground">Remaining invested and current value will reduce. Holding stays active.</p>
              {redemptionErrorFor('redemption-invested')}
            </div>}
            <AccountPicker id="redemption-account" accounts={data.accounts} value={redemptionAccountId} onChange={setRedemptionAccountId} label="Received in account (required)" required showWhenEmpty />
            {redemptionError && <p role="alert" className="text-sm text-destructive">{redemptionError}</p>}
        </div>
      </FormDialog>
      
      <FormDialog
        open={!!editingRedemption}
        onClose={() => setEditingRedemption(null)}
        title="Edit redeem"
        description="Link the account where redeem money was received."
        onSave={() => saveEditingRedemption()}
        saveLabel="Save changes"
        saveClassName="bg-investment text-white"
        saving={isSavingEditRedemption}
        dirty={isEditRedemptionDirty}
        size="sm"
      >
        <div className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="edit-redemption-date">Redeem date</Label>
              <Input id="edit-redemption-date" type="date" max={istToday()} value={editingRedemptionDate} onChange={event => setEditingRedemptionDate(event.target.value)} />
              {editRedemptionError?.fieldId === 'edit-redemption-date' && <p role="alert" className="text-xs font-medium text-destructive">{editRedemptionError.message}</p>}
            </div>
            <div className="space-y-2">
              <Label htmlFor="edit-redemption-proceeds">Proceeds received (₹)</Label>
              <Input id="edit-redemption-proceeds" type="number" inputMode="decimal" min="0" step="0.01" value={editingRedemptionProceeds} onChange={event => setEditingRedemptionProceeds(event.target.value)} />
              {editRedemptionError?.fieldId === 'edit-redemption-proceeds' && <p role="alert" className="text-xs font-medium text-destructive">{editRedemptionError.message}</p>}
            </div>
            <AccountPicker id="edit-redemption-account" accounts={data.accounts} value={editingRedemptionAccountId} onChange={setEditingRedemptionAccountId} label="Received in account (required)" required showWhenEmpty />
        </div>
      </FormDialog>

      {/* Investment Transaction Form */}
      {currentInvestment && (
        <InvestmentTransactionForm
          open={transactionFormOpen}
          onClose={() => {
            setTransactionFormOpen(false);
            setCurrentInvestment(null);
            setEditingTransaction(null);
          }}
          investmentId={currentInvestment.id}
          investmentName={currentInvestment.name}
          initialDate={selectedUpdateDate}
          editingId={editingTransaction}
        />
      )}
    </div>
  );
};
