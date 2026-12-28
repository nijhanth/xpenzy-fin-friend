
export interface IncomeEntry {
  id: string;
  amount: number;
  date: string;
  accountId?: string | null;
  category: 'Salary' | 'Freelance' | 'Gift' | 'Investment' | 'Business' | 'Custom';
  paymentMode: 'Cash' | 'UPI' | 'Card' | 'Bank Transfer' | 'Net Banking';
  notes: string;
  customCategory?: string;
}

export type OverspendSourceKind = 'account' | 'credit_card' | 'borrowed' | 'savings_goal' | 'investment';
export interface OverspendAllocation {
  kind: OverspendSourceKind;
  amount: number;
  accountId?: string;
  goalId?: string;
  /** For a savings-goal source whose kept account is not recorded on the goal. */
  keptAccountId?: string;
  investmentId?: string;
  personName?: string;
}

export interface ExpenseEntry {
  id: string;
  amount: number;
  date: string;
  accountId?: string | null;
  category: string; // Changed to string to allow budget categories
  subcategory: string;
  paymentMode: 'Cash' | 'UPI' | 'Card' | 'Bank Transfer' | 'Net Banking';
  notes: string;
  customCategory?: string;
  goalId?: string | null;
  linkedNoteId?: string | null;
  /** Transient save instruction; persisted as linked source records. */
  overspendAllocations?: OverspendAllocation[];
}

export interface SavingsGoal {
  id: string;
  created_at?: string;
  name: string;
  target: number;
  current: number;
  date: string;
  notes: string;
  used_amount?: number;
  status?: 'active' | 'completed';
  completed_date?: string | null;
  /** Account where this goal's money is kept (allocation inside that account). */
  kept_account_id?: string | null;
}

export interface InvestmentEntry {
  id: string;
  type: 'Mutual Fund' | 'Stocks' | 'Equity' | 'ETF' | 'RD' | 'FD' | 'Crypto' | 'Gold' | 'Silver' | 'Real Estate' | 'Custom';
  name: string;
  initial_invested: number;
  invested: number;
  current: number;
  date: string;
  notes: string;
  customType?: string;
  linked_note_id?: string | null;
  created_at?: string | null;
}

export type InvestmentAssetEventType = 'opening' | 'purchase' | 'sale' | 'valuation' | 'dividend';
export type InvestmentCompoundingFrequency = 'daily' | 'monthly' | 'quarterly' | 'semiannual' | 'annual' | 'at_maturity';

export interface InvestmentAssetDetails {
  investment_id: string;
  user_id: string;
  unit_label: string;
  purity: string | null;
  is_legacy_tracking: boolean;
  asset_kind?: 'equity' | 'etf' | 'rd' | null;
  symbol?: string | null;
  exchange?: string | null;
  broker?: string | null;
  portfolio_name?: string | null;
  price_source?: 'live' | 'manual' | null;
  bank_name?: string | null;
  last_four?: string | null;
  monthly_amount?: number | null;
  tenure_months?: number | null;
  annual_rate?: number | null;
  maturity_date?: string | null;
  maturity_amount?: number | null;
  status?: 'active' | 'closed' | null;
  default_account_id?: string | null;
}

export interface InvestmentAssetEvent {
  id: string;
  investment_id: string;
  user_id: string;
  event_type: InvestmentAssetEventType;
  date: string;
  quantity: number | null;
  unit_price: number | null;
  total_value: number | null;
  fees: number;
  taxes: number;
  annual_interest_rate: number | null;
  compounding_frequency: InvestmentCompoundingFrequency | null;
  maturity_date: string | null;
  notes: string | null;
  account_id?: string | null;
  created_at?: string;
}

export interface InvestmentTransaction {
  id: string;
  investment_id: string;
  amount: number;
  date: string;
  notes?: string;
  user_id?: string;
  profit_loss?: number;
  linked_note_id?: string | null;
  account_id?: string | null;
}

export interface SavingsTransaction {
  id: string;
  savings_goal_id: string;
  amount: number;
  date: string;
  notes?: string;
  user_id?: string;
  linked_note_id?: string | null;
  /** Legacy source / kept account (kept for compatibility). */
  account_id?: string | null;
  from_account_id?: string | null;
  destination_account_id?: string | null;
  account_transfer_id?: string | null;
}

export type FinancialAccountType = 'savings' | 'current' | 'salary' | 'cash' | 'wallet' | 'other';

export interface FinancialAccount {
  id: string;
  name: string;
  bankName: string;
  accountType: FinancialAccountType;
  branchName?: string | null;
  ifscCode?: string | null;
  lastFour?: string | null;
  openingBalance: number;
  openingBalanceDate: string;
  isActive: boolean;
  isDefault: boolean;
  /** Server created_at when known (history backfill display). */
  createdAt?: string | null;
}

export type AccountHistoryCategory = 'balance' | 'edit' | 'deleted';

export type AccountHistoryEventType =
  | 'created' | 'balance_changed' | 'edited' | 'archived' | 'deleted'
  | 'restored' | 'default_set' | 'default_removed';

export interface AccountHistoryChange {
  field: string;
  label: string;
  oldValue: string | number | boolean | null;
  newValue: string | number | boolean | null;
}

export interface AccountHistoryDetails {
  changes?: AccountHistoryChange[];
  openingBalance?: { oldValue: number | null; newValue: number | null };
  openingBalanceDate?: { oldValue: string | null; newValue: string | null };
  restart?: boolean;
  linkedEntries?: number | null;
  hardDeleted?: boolean;
  backfilled?: boolean;
  snapshot?: Record<string, unknown>;
}

/** One row of the common account history (all accounts, one timeline). */
export interface AccountHistoryEvent {
  id: string;
  accountId: string | null;
  accountName: string;
  bankName?: string | null;
  lastFour?: string | null;
  eventType: AccountHistoryEventType;
  category: AccountHistoryCategory;
  details: AccountHistoryDetails;
  reason?: string | null;
  clientEventId?: string | null;
  source: 'app' | 'backfill' | 'local' | 'synthesized';
  createdAt: string;
  /** Local copy not yet matched by a server row (offline / pre-migration). */
  pending?: boolean;
}

export interface AccountTransfer {
  id: string;
  from_account_id: string;
  to_account_id: string;
  savings_goal_id?: string | null;
  amount: number;
  date: string;
  notes: string;
}

export interface BudgetCategory {
  id: string;
  category: string;
  limit_amount: number;
  current?: number;
  period: 'monthly' | 'weekly' | 'yearly';
  icon?: string;
  user_id?: string;
  start_date?: string;
  end_date?: string;
  year?: number;
  month?: number;
  week?: number;
  linked_type?: 'expenses' | 'savings' | 'investment';
  linked_id?: string;
}

export interface LendBorrowEntry {
  id:string; direction:'lend'|'borrow'; person_name:string; principal:number;
  account_id:string; entry_date:string; due_date:string|null; note:string|null;
  reminder_enabled:boolean; reminder_id:string|null; created_at?:string; updated_at?:string;
}
export interface LendBorrowPayment {
  id:string; entry_id:string; amount:number; account_id:string;
  payment_date:string; note:string|null; operation_id?:string|null; created_at?:string;
}
export interface FinancialData {
  income: IncomeEntry[];
  expenses: ExpenseEntry[];
  savings: SavingsGoal[];
  investments: InvestmentEntry[];
  investmentTransactions: InvestmentTransaction[];
  investmentAssetDetails: InvestmentAssetDetails[];
  investmentAssetEvents: InvestmentAssetEvent[];
  savingsTransactions: SavingsTransaction[];
  budgets: BudgetCategory[];
  accounts: FinancialAccount[];
  transfers: AccountTransfer[];
  lendBorrowEntries?: LendBorrowEntry[];
  lendBorrowPayments?: LendBorrowPayment[];
}
