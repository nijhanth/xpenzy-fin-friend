import { supabase } from '@/integrations/supabase/client';
import { callIdempotentRpc, type IdempotentRpcOptions } from '@/lib/idempotentRpc';
import { assertExportComplete, getBackupCounts, linksThatWouldBeStripped } from '@/lib/backupIntegrity';
import { IncomeEntry, ExpenseEntry, SavingsGoal, InvestmentEntry, InvestmentAssetDetails, InvestmentAssetEvent, BudgetCategory, InvestmentTransaction, SavingsTransaction, FinancialAccount, AccountTransfer, AccountHistoryEvent, LendBorrowEntry, LendBorrowPayment } from '@/types/financial';
import { isMissingHistorySchemaError } from '@/lib/accountHistory';

// Local session first: auth.getUser() is a network call that hangs/fails
// offline and stalls every save. The stored session carries the user id;
// RLS still validates the access token on the actual request.
export const currentUserId = async (): Promise<string | undefined> => {
  try {
    const { data } = await supabase.auth.getSession();
    if (data.session?.user?.id) return data.session.user.id;
  } catch { /* fall through */ }
  const { data } = await supabase.auth.getUser();
  return data.user?.id;
};

const isMissingAccountSchemaError = (error: unknown) =>
  typeof error === 'object'
  && error !== null
  && 'code' in error
  && (error.code === '42P01' || error.code === 'PGRST205');

// Income CRUD operations
export const incomeService = {
  async getAll(): Promise<IncomeEntry[]> {
    const { data, error } = await supabase
      .from('income_entries')
      .select('*')
      .order('date', { ascending: false });
    
    if (error) throw error;
    return data?.map(item => ({
      id: item.id,
      amount: item.amount,
      date: item.date,
      accountId: item.account_id ?? null,
      category: item.category as any,
      paymentMode: item.payment_mode as any,
      notes: item.notes,
      customCategory: item.custom_category
    })) || [];
  },

  async create(income: Omit<IncomeEntry, 'id'> & { id?: string }): Promise<IncomeEntry> {
    const { data, error } = await supabase
      .from('income_entries')
      .insert([{
        ...(income.id ? { id: income.id } : {}),
        amount: income.amount,
        date: income.date,
        account_id: income.accountId ?? null,
        category: income.category,
        payment_mode: income.paymentMode,
        notes: income.notes,
        custom_category: income.customCategory,
        user_id: await currentUserId()
      }])
      .select()
      .single();
    
    if (error) throw error;
    return {
      id: data.id,
      amount: data.amount,
      date: data.date,
      accountId: data.account_id ?? null,
      category: data.category as any,
      paymentMode: data.payment_mode as any,
      notes: data.notes,
      customCategory: data.custom_category
    };
  },

  async update(id: string, income: Partial<Omit<IncomeEntry, 'id'>>): Promise<IncomeEntry> {
    const { data, error } = await supabase
      .from('income_entries')
      .update({
        amount: income.amount,
        date: income.date,
        account_id: income.accountId,
        category: income.category,
        payment_mode: income.paymentMode,
        notes: income.notes,
        custom_category: income.customCategory
      })
      .eq('id', id)
      .select()
      .single();
    
    if (error) throw error;
    return {
      id: data.id,
      amount: data.amount,
      date: data.date,
      accountId: data.account_id ?? null,
      category: data.category as any,
      paymentMode: data.payment_mode as any,
      notes: data.notes,
      customCategory: data.custom_category
    };
  },

  async delete(id: string): Promise<void> {
    const { error } = await supabase
      .from('income_entries')
      .delete()
      .eq('id', id);
    
    if (error) throw error;
  }
};

// Expense CRUD operations
export const expenseService = {
  async getAll(): Promise<ExpenseEntry[]> {
    const { data, error } = await supabase
      .from('expense_entries')
      .select('*')
      .order('date', { ascending: false });
    
    if (error) throw error;
    return data?.map(item => ({
      id: item.id,
      amount: item.amount,
      date: item.date,
      accountId: item.account_id ?? null,
      category: item.category as any,
      subcategory: item.subcategory,
      paymentMode: item.payment_mode as any,
      notes: item.notes,
      customCategory: item.custom_category,
      goalId: (item as any).goal_id ?? null,
      linkedNoteId: (item as any).linked_note_id ?? null
    })) || [];
  },

  async create(expense: Omit<ExpenseEntry, 'id'> & { id?: string }): Promise<ExpenseEntry> {
    const expenseRow = {
      ...(expense.id ? { id: expense.id } : {}),
      amount: expense.amount,
      date: expense.date,
      account_id: expense.accountId ?? null,
      category: expense.category,
      subcategory: expense.subcategory,
      payment_mode: expense.paymentMode,
      notes: expense.notes,
      custom_category: expense.customCategory,
      user_id: await currentUserId(),
      ...(expense.goalId ? { goal_id: expense.goalId } : {}),
      linked_note_id: expense.linkedNoteId ?? null
    };
    const { data, error } = await supabase
      .from('expense_entries')
      .insert([expenseRow] as any)
      .select()
      .single();
    
    if (error) throw error;
    return {
      id: data.id,
      amount: data.amount,
      date: data.date,
      accountId: data.account_id ?? null,
      category: data.category as any,
      subcategory: data.subcategory,
      paymentMode: data.payment_mode as any,
      notes: data.notes,
      customCategory: data.custom_category,
      goalId: (data as any).goal_id ?? null,
      linkedNoteId: (data as any).linked_note_id ?? null
    };
  },

  async update(id: string, expense: Partial<Omit<ExpenseEntry, 'id'>>): Promise<ExpenseEntry> {
    const updatePayload: any = {
      amount: expense.amount,
      date: expense.date,
      category: expense.category,
      subcategory: expense.subcategory,
      payment_mode: expense.paymentMode,
      notes: expense.notes,
      custom_category: expense.customCategory
    };
    if (expense.accountId !== undefined) {
      updatePayload.account_id = expense.accountId;
    }
    if (expense.goalId !== undefined) {
      updatePayload.goal_id = expense.goalId;
    }
    if (expense.linkedNoteId !== undefined) {
      updatePayload.linked_note_id = expense.linkedNoteId;
    }
    const { data, error } = await supabase
      .from('expense_entries')
      .update(updatePayload)
      .eq('id', id)
      .select()
      .single();
    
    if (error) throw error;
    return {
      id: data.id,
      amount: data.amount,
      date: data.date,
      accountId: data.account_id ?? null,
      category: data.category as any,
      subcategory: data.subcategory,
      paymentMode: data.payment_mode as any,
      notes: data.notes,
      customCategory: data.custom_category,
      goalId: (data as any).goal_id ?? null,
      linkedNoteId: (data as any).linked_note_id ?? null
    };
  },

  async delete(id: string): Promise<void> {
    const { error } = await supabase
      .from('expense_entries')
      .delete()
      .eq('id', id);
    
    if (error) throw error;
  },

  async unlinkReminder(reminderId: string): Promise<void> {
    const { error } = await supabase
      .from('expense_entries')
      .update({ linked_note_id: null })
      .eq('linked_note_id', reminderId);

    if (error) throw error;
  }
};

// Savings CRUD operations
export const savingsService = {
  async getAll(): Promise<SavingsGoal[]> {
    const { data, error } = await supabase
      .from('savings_goals')
      .select('*')
      .order('date', { ascending: false });
    
    if (error) throw error;
    return (data as any[])?.map(d => ({ ...d, status: (d.status as 'active' | 'completed') ?? 'active' })) || [];
  },

  async create(savings: Omit<SavingsGoal, 'id'> & { id?: string }): Promise<SavingsGoal> {
    const { data, error } = await supabase
      .from('savings_goals')
      .insert([{
        ...(savings.id ? { id: savings.id } : {}),
        name: savings.name,
        target: savings.target,
        current: savings.current,
        date: savings.date,
        notes: savings.notes,
        ...(savings.kept_account_id !== undefined ? { kept_account_id: savings.kept_account_id } : {}),
        user_id: await currentUserId()
      }])
      .select()
      .single();
    
    if (error) throw error;
    return data as SavingsGoal;
  },

  async update(id: string, savings: Partial<Omit<SavingsGoal, 'id'>>): Promise<SavingsGoal> {
    const { data, error } = await supabase
      .from('savings_goals')
      .update(savings as any)
      .eq('id', id)
      .select()
      .single();
    
    if (error) throw error;
    return data as SavingsGoal;
  },

  async delete(id: string): Promise<void> {
    const { error } = await supabase
      .from('savings_goals')
      .delete()
      .eq('id', id);
    
    if (error) throw error;
  }
};

// Investment CRUD operations
export const investmentService = {
  async getAll(): Promise<InvestmentEntry[]> {
    const { data, error } = await supabase
      .from('investment_entries')
      .select('*')
      .order('date', { ascending: false });
    
    if (error) throw error;
    return data?.map(item => ({
      id: item.id,
      type: item.type as any,
      name: item.name,
      initial_invested: item.initial_invested,
      invested: item.invested,
      current: item.current,
      date: item.date,
      notes: item.notes,
      customType: item.custom_type,
      linked_note_id: item.linked_note_id ?? null,
      created_at: item.created_at
    })) || [];
  },

  async create(investment: Omit<InvestmentEntry, 'id'> & { id?: string }): Promise<InvestmentEntry> {
    const { data, error } = await supabase
      .from('investment_entries')
      .insert([{
        ...(investment.id ? { id: investment.id } : {}),
        type: investment.type,
        name: investment.name,
        initial_invested: investment.initial_invested,
        invested: investment.invested,
        current: investment.current,
        date: investment.date,
        notes: investment.notes,
        custom_type: investment.customType,
        linked_note_id: investment.linked_note_id ?? null,
        user_id: await currentUserId()
      }])
      .select()
      .single();
    
    if (error) throw error;
    return {
      id: data.id,
      type: data.type as any,
      name: data.name,
      initial_invested: data.initial_invested,
      invested: data.invested,
      current: data.current,
      date: data.date,
      notes: data.notes,
      customType: data.custom_type,
      linked_note_id: data.linked_note_id ?? null,
      created_at: data.created_at
    };
  },

  async update(id: string, investment: Partial<Omit<InvestmentEntry, 'id'>>): Promise<InvestmentEntry> {
    const { data, error } = await supabase
      .from('investment_entries')
      .update({
        type: investment.type,
        name: investment.name,
        initial_invested: investment.initial_invested,
        invested: investment.invested,
        current: investment.current,
        date: investment.date,
        notes: investment.notes,
        custom_type: investment.customType,
        linked_note_id: investment.linked_note_id
      })
      .eq('id', id)
      .select()
      .single();
    
    if (error) throw error;
    return {
      id: data.id,
      type: data.type as any,
      name: data.name,
      initial_invested: data.initial_invested,
      invested: data.invested,
      current: data.current,
      date: data.date,
      notes: data.notes,
      customType: data.custom_type,
      linked_note_id: data.linked_note_id ?? null,
      created_at: data.created_at
    };
  },

  async delete(id: string): Promise<void> {
    const { error } = await supabase
      .from('investment_entries')
      .delete()
      .eq('id', id);
    
    if (error) throw error;
  }
};

// Budget CRUD operations
export const budgetService = {
  async getAll(): Promise<BudgetCategory[]> {
    const { data: user } = await supabase.auth.getUser();
    if (!user.user) throw new Error('Not authenticated');

    const { data, error } = await supabase
      .from('budget_categories')
      .select('*')
      .eq('user_id', user.user.id)
      .order('created_at', { ascending: false });
    
    if (error) throw error;
    return data?.map(item => ({
      id: item.id,
      category: item.category,
      limit_amount: item.limit_amount,
      current: (item as any).current || 0,
      period: item.period as 'monthly' | 'weekly' | 'yearly',
      icon: (item as any).icon || '💰',
      user_id: item.user_id,
      start_date: (item as any).start_date,
      end_date: (item as any).end_date,
      year: (item as any).year,
      month: (item as any).month,
      week: (item as any).week,
      linked_type: (item as any).linked_type as 'expenses' | 'savings' | 'investment' | undefined,
      linked_id: (item as any).linked_id
    })) || [];
  },

  async create(budget: Omit<BudgetCategory, 'id'> & { id?: string }): Promise<BudgetCategory> {
    const userId = await currentUserId();
    if (!userId) throw new Error('Not authenticated');

    const { data, error } = await supabase
      .from('budget_categories')
      .insert([{
        ...(budget.id ? { id: budget.id } : {}),
        category: budget.category,
        limit_amount: budget.limit_amount,
        current: budget.current || 0,
        period: budget.period,
        icon: budget.icon || '💰',
        start_date: budget.start_date,
        end_date: budget.end_date,
        year: budget.year,
        month: budget.month,
        week: budget.week,
        linked_type: budget.linked_type || 'expenses',
        linked_id: budget.linked_id,
        user_id: userId
      }])
      .select()
      .single();

    if (error) {
      const missingTrackingColumn = error.code === 'PGRST204'
        && /could not find the '(?:current|icon|start_date|end_date|year|month|week|linked_type|linked_id)' column of 'budget_categories' in the schema cache/i.test(error.message);
      if (!missingTrackingColumn) throw error;

      const legacyResult = await supabase
        .from('budget_categories')
        .insert([{
          category: budget.category,
          limit_amount: budget.limit_amount,
          period: budget.period,
          user_id: userId
        }])
        .select()
        .single();
      if (legacyResult.error) throw legacyResult.error;

      return {
        id: legacyResult.data.id,
        category: legacyResult.data.category,
        limit_amount: legacyResult.data.limit_amount,
        current: 0,
        period: legacyResult.data.period as 'monthly' | 'weekly' | 'yearly',
        icon: '💰',
        user_id: legacyResult.data.user_id
      };
    }

    return {
      id: data.id,
      category: data.category,
      limit_amount: data.limit_amount,
      current: (data as any).current || 0,
      period: data.period as 'monthly' | 'weekly' | 'yearly',
      icon: (data as any).icon || '💰',
      user_id: data.user_id,
      start_date: (data as any).start_date,
      end_date: (data as any).end_date,
      year: (data as any).year,
      month: (data as any).month,
      week: (data as any).week,
      linked_type: (data as any).linked_type as 'expenses' | 'savings' | 'investment' | undefined,
      linked_id: (data as any).linked_id
    };
  },

  async update(id: string, budget: Partial<Omit<BudgetCategory, 'id'>>): Promise<BudgetCategory> {
    const { data, error } = await supabase
      .from('budget_categories')
      .update({
        category: budget.category,
        limit_amount: budget.limit_amount,
        current: budget.current,
        period: budget.period,
        icon: budget.icon,
        start_date: budget.start_date,
        end_date: budget.end_date,
        year: budget.year,
        month: budget.month,
        week: budget.week,
        linked_type: budget.linked_type,
        linked_id: budget.linked_id
      })
      .eq('id', id)
      .select()
      .single();
    
    if (error) throw error;
    return {
      id: data.id,
      category: data.category,
      limit_amount: data.limit_amount,
      current: (data as any).current || 0,
      period: data.period as 'monthly' | 'weekly' | 'yearly',
      icon: (data as any).icon || '💰',
      user_id: data.user_id,
      start_date: (data as any).start_date,
      end_date: (data as any).end_date,
      year: (data as any).year,
      month: (data as any).month,
      week: (data as any).week,
      linked_type: (data as any).linked_type as 'expenses' | 'savings' | 'investment' | undefined,
      linked_id: (data as any).linked_id
    };
  },

  async delete(id: string): Promise<void> {
    const { error } = await supabase
      .from('budget_categories')
      .delete()
      .eq('id', id);
    
    if (error) throw error;
  },

  async resetInvestmentBudgets(investmentIds: string[]): Promise<void> {
    if (investmentIds.length === 0) return;

    const { error } = await supabase
      .from('budget_categories')
      .update({ current: 0 })
      .eq('linked_type', 'investment')
      .in('linked_id', investmentIds);

    if (error) throw error;
  }
};

// Investment Transactions Service
export const investmentTransactionService = {
  async getAll(): Promise<InvestmentTransaction[]> {
    const { data: user } = await supabase.auth.getUser();
    if (!user.user) throw new Error('Not authenticated');

    const { data, error } = await supabase
      .from('investment_transactions')
      .select('*')
      .eq('user_id', user.user.id)
      .order('date', { ascending: false });

    if (error) throw error;
    return data || [];
  },

  async create(transaction: Omit<InvestmentTransaction, 'id'> & { id?: string }): Promise<InvestmentTransaction> {
    const { data: user } = await supabase.auth.getUser();
    if (!user.user) throw new Error('Not authenticated');

    const { data, error } = await supabase
      .from('investment_transactions')
      .insert([{ ...transaction, user_id: user.user.id } as any])
      .select()
      .single();

    if (error) throw error;
    return data;
  },

  async update(id: string, transaction: Partial<Omit<InvestmentTransaction, 'id'>>): Promise<InvestmentTransaction> {
    const { data, error } = await supabase
      .from('investment_transactions')
      .update(transaction)
      .eq('id', id)
      .select()
      .single();

    if (error) throw error;
    return data;
  },

  async delete(id: string): Promise<void> {
    const { error } = await supabase
      .from('investment_transactions')
      .delete()
      .eq('id', id);

    if (error) throw error;
  },

  async deleteByInvestmentId(investmentId: string): Promise<void> {
    const { error } = await supabase
      .from('investment_transactions')
      .delete()
      .eq('investment_id', investmentId);

    if (error) throw error;
  },

  async getByInvestmentId(investmentId: string): Promise<InvestmentTransaction[]> {
    const { data: user } = await supabase.auth.getUser();
    if (!user.user) throw new Error('Not authenticated');

    const { data, error } = await supabase
      .from('investment_transactions')
      .select('*')
      .eq('investment_id', investmentId)
      .eq('user_id', user.user.id)
      .order('date', { ascending: false });

    if (error) throw error;
    return data || [];
  }
};

export const investmentAssetDetailsService = {
  async getAll(): Promise<InvestmentAssetDetails[]> {
    const { data: user } = await supabase.auth.getUser();
    if (!user.user) throw new Error('Not authenticated');
    const { data, error } = await supabase
      .from('investment_asset_details')
      .select('*')
      .eq('user_id', user.user.id);
    if (error) throw error;
    return data || [];
  },

  async update(investmentId: string, fields: Partial<Omit<InvestmentAssetDetails, 'investment_id' | 'user_id'>>): Promise<void> {
    const { error } = await supabase.rpc('update_investment_asset_metadata', {
      target_investment_id: investmentId,
      target_metadata: fields,
    } as any);
    if (error) throw error;
  },

  async create(details: Omit<InvestmentAssetDetails, 'user_id'>): Promise<void> {
    const { error } = await supabase.rpc('create_investment_asset_details', {
      target_investment_id: details.investment_id,
      target_unit_label: details.unit_label,
      target_purity: details.purity,
      target_is_legacy_tracking: details.is_legacy_tracking,
    });
    if (error) throw error;
    const { investment_id, unit_label, purity, is_legacy_tracking, ...metadata } = details as InvestmentAssetDetails;
    if (Object.values(metadata).some(value => value !== undefined && value !== null)) {
      await investmentAssetDetailsService.update(investment_id, metadata);
    }
  },
};

export type InvestmentAssetEventInput = Omit<InvestmentAssetEvent, 'id' | 'user_id' | 'created_at'>;

export const investmentAssetEventService = {
  async getAll(): Promise<InvestmentAssetEvent[]> {
    const { data: user } = await supabase.auth.getUser();
    if (!user.user) throw new Error('Not authenticated');
    const { data, error } = await supabase
      .from('investment_asset_events')
      .select('*')
      .eq('user_id', user.user.id)
      .order('date', { ascending: true })
      .order('created_at', { ascending: true });
    if (error) throw error;
    return data || [];
  },

  async create(
    event: InvestmentAssetEventInput,
    investedAfter: number,
    currentAfter: number,
    operationId?: string,
    options: IdempotentRpcOptions<string> = {},
  ): Promise<InvestmentAssetEvent> {
    const args = {
      target_investment_id: event.investment_id,
      target_event_type: event.event_type,
      target_date: event.date,
      target_quantity: event.quantity,
      target_unit_price: event.unit_price,
      target_total_value: event.total_value,
      target_fees: event.fees,
      target_taxes: event.taxes,
      target_annual_interest_rate: event.annual_interest_rate,
      target_compounding_frequency: event.compounding_frequency,
      target_maturity_date: event.maturity_date,
      target_notes: event.notes,
      target_invested_after: investedAfter,
      target_current_after: currentAfter,
      target_account_id: event.account_id ?? null,
    };
    // With an operation id the wrapper returns the original event id on
    // retry instead of recording the sale/purchase twice. Without one
    // (legacy callers) the original RPC is used unchanged.
    const id = operationId
      ? await callIdempotentRpc<string>('record_investment_asset_event', args, operationId, options)
      : await (async () => {
        const { data, error } = await supabase.rpc('record_investment_asset_event', args as any);
        if (error) throw error;
        return data as string;
      })();
    const { data, error: fetchError } = await supabase
      .from('investment_asset_events')
      .select('*')
      .eq('id', id)
      .single();
    if (fetchError) throw fetchError;
    return data;
  },

  async update(eventId: string, event: InvestmentAssetEventInput, investedAfter: number, currentAfter: number): Promise<void> {
    const { error } = await (supabase.rpc as any)('update_investment_asset_event', {
      target_event_id: eventId,
      target_date: event.date,
      target_quantity: event.quantity,
      target_unit_price: event.unit_price,
      target_fees: event.fees,
      target_taxes: event.taxes,
      target_notes: event.notes,
      target_invested_after: investedAfter,
      target_current_after: currentAfter,
      target_account_id: event.account_id ?? null,
      target_total_value: event.total_value ?? null,
    });
    if (error) throw error;
    const { error: metadataError } = await supabase
      .from('investment_asset_events')
      .update({
        annual_interest_rate: event.annual_interest_rate,
        compounding_frequency: event.compounding_frequency,
        maturity_date: event.maturity_date,
      })
      .eq('id', eventId);
    if (metadataError) throw metadataError;
  },

  async delete(eventId: string): Promise<void> {
    const { error } = await (supabase.rpc as any)('delete_investment_asset_event', {
      target_event_id: eventId,
    });
    if (error) throw error;
  },
};

// Savings Transactions Service
export const savingsTransactionService = {
  async getAll(): Promise<SavingsTransaction[]> {
    const { data: user } = await supabase.auth.getUser();
    if (!user.user) throw new Error('Not authenticated');

    const { data, error } = await supabase
      .from('savings_transactions')
      .select('*')
      .eq('user_id', user.user.id)
      .order('date', { ascending: false });

    if (error) throw error;
    return data || [];
  },

  async create(transaction: Omit<SavingsTransaction, 'id'> & { id?: string }): Promise<SavingsTransaction> {
    const { data: user } = await supabase.auth.getUser();
    if (!user.user) throw new Error('Not authenticated');

    const { data, error } = await supabase
      .from('savings_transactions')
      .insert([{ ...transaction, user_id: user.user.id } as any])
      .select()
      .single();

    if (error) throw error;
    return data;
  },

  async update(id: string, transaction: Partial<Omit<SavingsTransaction, 'id'>>): Promise<SavingsTransaction> {
    const { data, error } = await supabase
      .from('savings_transactions')
      .update(transaction as any)
      .eq('id', id)
      .select()
      .single();

    if (error) throw error;
    return data;
  },

  async delete(id: string): Promise<void> {
    const { error } = await supabase
      .from('savings_transactions')
      .delete()
      .eq('id', id);

    if (error) throw error;
  },

  async getBySavingsGoalId(savingsGoalId: string): Promise<SavingsTransaction[]> {
    const { data: user } = await supabase.auth.getUser();
    if (!user.user) throw new Error('Not authenticated');

    const { data, error } = await supabase
      .from('savings_transactions')
      .select('*')
      .eq('savings_goal_id', savingsGoalId)
      .eq('user_id', user.user.id)
      .order('date', { ascending: false });

    if (error) throw error;
    return data || [];
  }
};

const mapFinancialAccount = (account: any): FinancialAccount => ({
  id: account.id,
  name: account.name,
  bankName: account.bank_name,
  accountType: account.account_type as FinancialAccount['accountType'],
  branchName: account.branch_name,
  ifscCode: account.ifsc_code,
  lastFour: account.last_four,
  openingBalance: Number(account.opening_balance || 0),
  openingBalanceDate: account.opening_balance_date,
  isActive: account.is_active,
  isDefault: account.is_default,
  createdAt: account.created_at ?? null,
});

export interface AccountChangeOptions {
  reason?: string | null;
  clientEventId?: string | null;
}

export const financialAccountService = {
  async getAll(): Promise<FinancialAccount[]> {
    const { data: user } = await supabase.auth.getUser();
    if (!user.user) throw new Error('Not authenticated');
    const { data, error } = await supabase
      .from('financial_accounts')
      .select('*')
      .eq('user_id', user.user.id)
      .order('created_at', { ascending: true });
    if (error) throw error;
    return (data || []).map(mapFinancialAccount);
  },

  async create(account: Omit<FinancialAccount, 'id'> & { id?: string }): Promise<FinancialAccount> {
    const { data: user } = await supabase.auth.getUser();
    if (!user.user) throw new Error('Not authenticated');
    const { data, error } = await supabase.from('financial_accounts').insert({
      ...(account.id ? { id: account.id } : {}),
      user_id: user.user.id,
      name: account.name.trim(),
      bank_name: account.bankName.trim(),
      account_type: account.accountType,
      branch_name: account.branchName?.trim() || null,
      ifsc_code: account.ifscCode?.trim().toUpperCase() || null,
      last_four: account.lastFour?.trim() || null,
      opening_balance: account.openingBalance,
      opening_balance_date: account.openingBalanceDate,
      is_active: account.isActive,
      is_default: account.isDefault,
    }).select().single();
    if (error) throw error;
    return mapFinancialAccount(data);
  },

  async setDefault(id: string | null, clientEventId?: string | null): Promise<void> {
    const { error } = await supabase.rpc('set_default_financial_account', {
      p_account_id: id,
      p_client_event_id: clientEventId ?? null,
    });
    if (!error) return;
    // Pre-history-migration database: the old one-argument function is
    // still there. Retry exactly as before; history stays local.
    if (isMissingHistorySchemaError(error)) {
      const retry = await supabase.rpc('set_default_financial_account', {
        p_account_id: id,
      });
      if (retry.error) throw retry.error;
      return;
    }
    throw error;
  },

  async update(
    id: string,
    account: Omit<FinancialAccount, 'id'>,
    options: AccountChangeOptions = {},
  ): Promise<FinancialAccount> {
    const payload = {
      name: account.name.trim(),
      bank_name: account.bankName.trim(),
      account_type: account.accountType,
      branch_name: account.branchName?.trim() || null,
      ifsc_code: account.ifscCode?.trim().toUpperCase() || null,
      last_four: account.lastFour?.trim() || null,
      opening_balance: account.openingBalance,
      opening_balance_date: account.openingBalanceDate,
      is_active: account.isActive,
    };
    // RPC carries the optional reason + client event id into the
    // history trigger. Before the migration runs it does not exist:
    // fall back to the direct update the app always used.
    const rpc = await (supabase.rpc as any)('update_financial_account', {
      p_account_id: id,
      p_account: payload,
      p_reason: options.reason?.trim() || null,
      p_client_event_id: options.clientEventId ?? null,
    });
    if (!rpc.error && rpc.data) return mapFinancialAccount(rpc.data);
    if (rpc.error && !isMissingHistorySchemaError(rpc.error)) throw rpc.error;
    const { data, error } = await supabase.from('financial_accounts')
      .update(payload).eq('id', id).select().single();
    if (error) throw error;
    return mapFinancialAccount(data);
  },

  /**
   * Delete an account: the server archives it when entries are linked
   * (entries/history stay, amount leaves totals, Restore works) and
   * hard-deletes only when nothing links to it. Before the migration
   * there is no safe hard delete, so fall back to archiving.
   */
  async deleteAccount(
    id: string,
    options: AccountChangeOptions = {},
  ): Promise<'archived' | 'deleted'> {
    const rpc = await (supabase.rpc as any)('delete_financial_account', {
      p_account_id: id,
      p_reason: options.reason?.trim() || null,
      p_client_event_id: options.clientEventId ?? null,
    });
    if (!rpc.error) return rpc.data === 'deleted' ? 'deleted' : 'archived';
    if (!isMissingHistorySchemaError(rpc.error)) throw rpc.error;
    const { data, error } = await supabase.from('financial_accounts')
      .update({ is_active: false, is_default: false })
      .eq('id', id).select('id');
    if (error) throw error;
    return data?.length ? 'archived' : 'deleted';
  },
};

export const accountHistoryService = {
  /**
   * Server history, newest first. `available:false` means the history
   * migration has not run yet — the caller shows the local/synthesized
   * copy instead of crashing or showing an empty timeline.
   */
  async getAll(limit = 500): Promise<{ events: AccountHistoryEvent[]; available: boolean }> {
    const userId = await currentUserId();
    if (!userId) throw new Error('Not authenticated');
    const { data, error } = await (supabase.from as any)('account_history')
      .select('*')
      .eq('user_id', userId)
      .order('created_at', { ascending: false })
      .limit(limit);
    if (error) {
      if (isMissingHistorySchemaError(error)) return { events: [], available: false };
      throw error;
    }
    return {
      available: true,
      events: (data || []).map((row: any) => ({
        id: row.id,
        accountId: row.account_id ?? null,
        accountName: row.account_name,
        bankName: row.bank_name ?? null,
        lastFour: row.last_four ?? null,
        eventType: row.event_type,
        category: row.category,
        details: row.details || {},
        reason: row.reason ?? null,
        clientEventId: row.client_event_id ?? null,
        source: row.source === 'backfill' ? 'backfill' : 'app',
        createdAt: row.created_at,
      })),
    };
  },
};

export const accountTransferService = {
  async getAll(): Promise<AccountTransfer[]> {
    const { data: user } = await supabase.auth.getUser();
    if (!user.user) throw new Error('Not authenticated');
    const { data, error } = await supabase.from('account_transfers').select('*')
      .eq('user_id', user.user.id).order('date', { ascending: false });
    if (error) throw error;
    return data || [];
  },

  async create(transfer: Omit<AccountTransfer, 'id'> & { id?: string }): Promise<AccountTransfer> {
    const { data: user } = await supabase.auth.getUser();
    if (!user.user) throw new Error('Not authenticated');
    const { data, error } = await supabase.from('account_transfers').insert({
      ...transfer,
      user_id: user.user.id,
      savings_goal_id: transfer.savings_goal_id || null,
    }).select().single();
    if (error) throw error;
    return data;
  },

  async delete(id: string): Promise<void> {
    const { error } = await supabase.from('account_transfers').delete().eq('id', id);
    if (error) throw error;
  },
};


export const lendBorrowService = {
  async getAll(): Promise<{entries:LendBorrowEntry[];payments:LendBorrowPayment[]}> {
    const userId=await currentUserId(); if(!userId) throw new Error('Not authenticated');
    const [entries,payments]=await Promise.all([
      (supabase.from as any)('lend_borrow_entries').select('*').eq('user_id',userId).order('due_date',{ascending:true,nullsFirst:false}),
      (supabase.from as any)('lend_borrow_payments').select('*').eq('user_id',userId).order('payment_date',{ascending:false}),
    ]);
    if(entries.error||payments.error){
      const e=entries.error||payments.error;
      if(isMissingAccountSchemaError(e)) return {entries:[],payments:[]};
      throw e;
    }
    return {entries:(entries.data||[]).map((r:any)=>({...r,principal:Number(r.principal)})),payments:(payments.data||[]).map((r:any)=>({...r,amount:Number(r.amount)}))};
  },
  async save(operationId:string,entryId:string|null,v:any):Promise<string>{
    const {data,error}=await (supabase.rpc as any)('save_lend_borrow',{p_operation_id:operationId,p_entry_id:entryId,p_direction:v.direction,p_person_name:v.person_name,p_principal:v.principal,p_account_id:v.account_id,p_entry_date:v.entry_date,p_due_date:v.due_date||null,p_note:v.note||null,p_reminder_enabled:v.reminder_enabled});
    if(error) throw error; return data;
  },
  async recordPayment(operationId:string,entryId:string,v:any):Promise<string>{
    const {data,error}=await (supabase.rpc as any)('record_lend_borrow_payment',{p_operation_id:operationId,p_entry_id:entryId,p_amount:v.amount,p_account_id:v.account_id,p_payment_date:v.payment_date,p_note:v.note||null});
    if(error) throw error; return data;
  },
  async remove(operationId:string,entryId:string){const {error}=await (supabase.rpc as any)('delete_lend_borrow',{p_operation_id:operationId,p_entry_id:entryId});if(error)throw error;},
  async removePayment(operationId:string,paymentId:string){const {error}=await (supabase.rpc as any)('delete_lend_borrow_payment',{p_operation_id:operationId,p_payment_id:paymentId});if(error)throw error;},
};

// Notes Service
const notesService = {
  async getAll(): Promise<any[]> {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) throw new Error('User not authenticated');

    const { data, error } = await supabase
      .from('notes')
      .select('*')
      .eq('user_id', user.id)
      .order('due_date', { ascending: true });

    if (error) throw error;
    return data || [];
  },

  async create(note: any): Promise<any> {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) throw new Error('User not authenticated');

    // One-time reminders omit the repeat columns entirely, so creating
    // them also works on a database where the repeat-monthly migration
    // has not run yet (the columns default to one-time).
    const payload = { ...note };
    if (payload.repeat_monthly !== true) {
      delete payload.repeat_monthly;
      delete payload.repeat_anchor_day;
    }
    const { data, error } = await supabase
      .from('notes')
      .insert([{ ...payload, user_id: user.id }])
      .select()
      .single();

    if (error) throw error;
    return data;
  },

  async update(id: string, note: any): Promise<any> {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) throw new Error('User not authenticated');

    const { data, error } = await supabase
      .from('notes')
      .update(note)
      .eq('id', id)
      .eq('user_id', user.id)
      .select()
      .single();

    if (error) throw error;
    return data;
  },

  async delete(id: string): Promise<void> {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) throw new Error('User not authenticated');

    const { error } = await supabase
      .from('notes')
      .delete()
      .eq('id', id)
      .eq('user_id', user.id);

    if (error) throw error;
  },

  async markComplete(id: string, isCompleted: boolean): Promise<any> {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) throw new Error('User not authenticated');

    const { data, error } = await supabase
      .from('notes')
      .update({ is_completed: isCompleted })
      .eq('id', id)
      .eq('user_id', user.id)
      .select()
      .single();

    if (error) throw error;
    return data;
  }
};

// User Preferences Service
const userPreferencesService = {
  async get(): Promise<any> {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) throw new Error('User not authenticated');

    const { data, error } = await supabase
      .from('user_preferences')
      .select('*')
      .eq('user_id', user.id)
      .single();

    if (error && error.code !== 'PGRST116') throw error;
    return data;
  },

  async upsert(preferences: any): Promise<any> {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) throw new Error('User not authenticated');

    const { data, error } = await supabase
      .from('user_preferences')
      .upsert(
        { ...preferences, user_id: user.id },
        { onConflict: 'user_id' }
      )
      .select()
      .single();

    if (error) throw error;
    return data;
  }
};

// Profile Service
const profileService = {
  async update(displayName: string): Promise<any> {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) throw new Error('User not authenticated');

    const { data, error } = await supabase
      .from('profiles')
      .update({ display_name: displayName })
      .eq('user_id', user.id)
      .select()
      .single();

    if (error) throw error;
    return data;
  }
};

// Data Export Service
const dataExportService = {
  /**
   * Read EVERY part of the user's data for a backup file.
   * Integrity rule: if any table read fails, this throws and NO backup
   * file is produced — a partial file must never be reported as success.
   * `pendingOfflineCount` = changes still only on this phone (not yet
   * synced); they cannot be in the file, so the count is stamped into it
   * and the caller must warn the user before calling this.
   */
  async exportAllData(pendingOfflineCount = 0): Promise<any> {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) throw new Error('User not authenticated');

    const [expenses, income, investments, investmentTransactions, investmentAssetDetails, investmentAssetEvents, savings, savingsTransactions, budgets, notes, preferences, profile, aiChatHistory, aiMemories, accounts, transfers, lendBorrowEntries, lendBorrowPayments] = await Promise.all([
      supabase.from('expense_entries').select('*').eq('user_id', user.id),
      supabase.from('income_entries').select('*').eq('user_id', user.id),
      supabase.from('investment_entries').select('*').eq('user_id', user.id),
      supabase.from('investment_transactions').select('*').eq('user_id', user.id),
      supabase.from('investment_asset_details').select('*').eq('user_id', user.id),
      supabase.from('investment_asset_events').select('*').eq('user_id', user.id),
      supabase.from('savings_goals').select('*').eq('user_id', user.id),
      supabase.from('savings_transactions').select('*').eq('user_id', user.id),
      supabase.from('budget_categories').select('*').eq('user_id', user.id),
      supabase.from('notes').select('*').eq('user_id', user.id),
      supabase.from('user_preferences').select('*').eq('user_id', user.id).single(),
      supabase.from('profiles').select('*').eq('user_id', user.id).single(),
      supabase.from('ai_chat_messages').select('role, content, created_at').eq('user_id', user.id).order('created_at', { ascending: true }),
      supabase.from('ai_user_memories').select('memory, created_at').eq('user_id', user.id).order('created_at', { ascending: true }),
      supabase.from('financial_accounts').select('*').eq('user_id', user.id),
      supabase.from('account_transfers').select('*').eq('user_id', user.id),
      (supabase.from as any)('lend_borrow_entries').select('*').eq('user_id', user.id),
      (supabase.from as any)('lend_borrow_payments').select('*').eq('user_id', user.id),
    ]);
    // Any failed read fails the whole backup. The only exception is a
    // single-record section (profile/settings) that simply does not
    // exist yet for this user (PGRST116 = no row), which is genuinely
    // empty, not missing data.
    assertExportComplete([
      { label: 'Expenses', error: expenses.error, data: expenses.data, isList: true },
      { label: 'Income', error: income.error, data: income.data, isList: true },
      { label: 'Investments', error: investments.error, data: investments.data, isList: true },
      { label: 'Investment entries', error: investmentTransactions.error, data: investmentTransactions.data, isList: true },
      { label: 'Investment details', error: investmentAssetDetails.error, data: investmentAssetDetails.data, isList: true },
      { label: 'Investment history', error: investmentAssetEvents.error, data: investmentAssetEvents.data, isList: true },
      { label: 'Savings goals', error: savings.error, data: savings.data, isList: true },
      { label: 'Savings entries', error: savingsTransactions.error, data: savingsTransactions.data, isList: true },
      { label: 'Budgets', error: budgets.error, data: budgets.data, isList: true },
      { label: 'Reminders', error: notes.error, data: notes.data, isList: true },
      { label: 'App settings', error: preferences.error, data: preferences.data, allowNoRow: true },
      { label: 'Profile', error: profile.error, data: profile.data, allowNoRow: true },
      { label: 'AI chat history', error: aiChatHistory.error, data: aiChatHistory.data, isList: true },
      { label: 'AI memories', error: aiMemories.error, data: aiMemories.data, isList: true },
      { label: 'Accounts', error: accounts.error, data: accounts.data, isList: true },
      { label: 'Account transfers', error: transfers.error, data: transfers.data, isList: true },
      { label: 'Lend & Borrow', error: lendBorrowEntries.error, data: lendBorrowEntries.data, isList: true },
      { label: 'Lend & Borrow history', error: lendBorrowPayments.error, data: lendBorrowPayments.data, isList: true },
    ]);

    const backup: any = {
      backupVersion: 2,
      user: { id: user.id, email: user.email },
      profile: profile.data || null,
      preferences: preferences.data || null,
      aiChatHistory: aiChatHistory.data,
      aiMemories: aiMemories.data,
      expenses: expenses.data,
      income: income.data,
      investments: investments.data,
      investmentTransactions: investmentTransactions.data,
      investmentAssetDetails: investmentAssetDetails.data,
      investmentAssetEvents: investmentAssetEvents.data,
      savings: savings.data,
      savingsTransactions: savingsTransactions.data,
      budgets: budgets.data,
      notes: notes.data,
      accounts: accounts.data,
      transfers: transfers.data,
      lendBorrowEntries: lendBorrowEntries.data,
      lendBorrowPayments: lendBorrowPayments.data,
      // Changes that were still only on the phone when this file was
      // made. Restore preview warns about them; they are NOT in here.
      excludedPendingOfflineCount: Math.max(0, pendingOfflineCount || 0),
      exportedAt: new Date().toISOString(),
    };
    backup.counts = getBackupCounts(backup);
    return backup;
  },

  /**
   * Restore a backup into the signed-in account. Returns per-table
   * counts plus honesty counters the UI must surface:
   *  - `<table>_failed`: rows that could not be saved at all
   *  - `<table>_unlinked`: rows saved only after dropping a link
   *    (account/goal/investment/…) that pointed at a record not in
   *    this backup — saved, but NOT linked. Never silent success.
   *  - `_unlinkedRows` / `_unlinkedLinks`: totals across tables
   *  - `_firstError`: first failure message, for support
   * Profile name and app settings replace the current ones; login,
   * password and subscription are never touched by a restore.
   */
  async restoreBackup(backup: any): Promise<Record<string, number>> {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) throw new Error('User not authenticated');
    if (!backup || typeof backup !== 'object') throw new Error('Invalid backup file');
    const idMap = new Map<string, string>();
    const counts: Record<string, number> = { _unlinkedRows: 0, _unlinkedLinks: 0 };
    const noteFailure = (table: string, message: string) => {
      counts[`${table}_failed`] = (counts[`${table}_failed`] || 0) + 1;
      if (!counts._firstError) (counts as any)._firstError = `${table}: ${message}`;
    };
    const clean = (row: any) => {
      const { id, user_id, created_at, updated_at, ...rest } = row || {};
      for (const key of Object.keys(rest)) {
        if (typeof rest[key] === 'string' && idMap.has(rest[key])) rest[key] = idMap.get(rest[key]);
      }
      return { ...rest, user_id: user.id };
    };
    const insertRows = async (table: string, rows: any[], mapIds = false) => {
      const list = Array.isArray(rows) ? rows : [];
      let done = 0;
      for (const row of list) {
        const payload = clean(row);
        let result = await (supabase.from(table as any) as any).insert(payload).select('id').single();
        let strippedLinks: string[] = [];
        if (result.error) {
          // Retry without link columns that point at records this
          // backup did not restore (e.g. an account deleted before the
          // backup, or an older backup without accounts). The row is
          // still saved, but it loses that link — count it openly.
          strippedLinks = linksThatWouldBeStripped(row, idMap);
          const retry = { ...payload };
          for (const key of Object.keys(retry)) {
            if (key.endsWith('_id') && key !== 'user_id' && !(typeof row?.[key] === 'string' && idMap.has(row[key]))) delete retry[key];
          }
          result = await (supabase.from(table as any) as any).insert(retry).select('id').single();
        }
        if (result.error) {
          console.error(`Restore skipped ${table} row:`, result.error.message);
          noteFailure(table, result.error.message);
          continue;
        }
        if (strippedLinks.length) {
          counts[`${table}_unlinked`] = (counts[`${table}_unlinked`] || 0) + 1;
          counts._unlinkedRows += 1;
          counts._unlinkedLinks += strippedLinks.length;
        }
        if (mapIds && row?.id && result.data?.id) idMap.set(row.id, result.data.id);
        done += 1;
      }
      counts[table] = done;
    };
    await insertRows('financial_accounts', backup.accounts, true);
    await insertRows('savings_goals', backup.savings, true);
    await insertRows('investment_entries', backup.investments, true);
    await insertRows('notes', backup.notes, true);
    await insertRows('expense_entries', backup.expenses);
    await insertRows('income_entries', backup.income);
    await insertRows('budget_categories', backup.budgets);
    await insertRows('savings_transactions', backup.savingsTransactions);
    await insertRows('investment_transactions', backup.investmentTransactions);
    await insertRows('investment_asset_details', backup.investmentAssetDetails);
    await insertRows('investment_asset_events', backup.investmentAssetEvents);
    await insertRows('account_transfers', backup.transfers);
    await insertRows('lend_borrow_entries', backup.lendBorrowEntries, true);
    await insertRows('lend_borrow_payments', backup.lendBorrowPayments);

    // Profile name: replace the signed-in account's display name only.
    // The login email is never overwritten from a backup file.
    counts.profiles = 0;
    const displayName = typeof backup.profile?.display_name === 'string' ? backup.profile.display_name.trim() : '';
    if (displayName) {
      const updated = await supabase.from('profiles')
        .update({ display_name: displayName }).eq('user_id', user.id).select('id');
      if (updated.error) {
        noteFailure('profiles', updated.error.message);
      } else if (updated.data?.length) {
        counts.profiles = 1;
      } else {
        const inserted = await supabase.from('profiles')
          .insert({ user_id: user.id, display_name: displayName }).select('id');
        if (inserted.error) noteFailure('profiles', inserted.error.message);
        else counts.profiles = 1;
      }
    }

    // App settings: upsert the backed-up preferences onto this account.
    // If the file carries a column this app version does not know, retry
    // with only the known settings fields instead of losing them all.
    counts.user_preferences = 0;
    if (backup.preferences && typeof backup.preferences === 'object') {
      const { id, user_id, created_at, updated_at, ...settings } = backup.preferences;
      let result = await supabase.from('user_preferences')
        .upsert({ ...settings, user_id: user.id } as any, { onConflict: 'user_id' }).select('id');
      if (result.error) {
        const known: Record<string, unknown> = {};
        for (const key of ['ai_memory_enabled', 'budget_alerts', 'language', 'push_notifications', 'theme', 'weekly_reports', 'card_styles']) {
          if (key in settings) known[key] = settings[key];
        }
        result = await supabase.from('user_preferences')
          .upsert({ ...known, user_id: user.id } as any, { onConflict: 'user_id' }).select('id');
      }
      if (result.error) noteFailure('user_preferences', result.error.message);
      else counts.user_preferences = 1;
    }

    // AI chat history and memories: added back as new rows (same
    // duplicate warning as entries — restoring twice doubles them).
    counts.ai_chat_messages = 0;
    if (Array.isArray(backup.aiChatHistory)) {
      for (const row of backup.aiChatHistory) {
        if (!row || typeof row.content !== 'string' || typeof row.role !== 'string') {
          noteFailure('ai_chat_messages', 'Row missing role/content');
          continue;
        }
        const { error } = await supabase.from('ai_chat_messages').insert({
          user_id: user.id,
          role: row.role,
          content: row.content,
          ...(typeof row.created_at === 'string' ? { created_at: row.created_at } : {}),
        });
        if (error) noteFailure('ai_chat_messages', error.message);
        else counts.ai_chat_messages += 1;
      }
    }
    counts.ai_user_memories = 0;
    if (Array.isArray(backup.aiMemories)) {
      for (const row of backup.aiMemories) {
        if (!row || typeof row.memory !== 'string' || !row.memory.trim()) {
          noteFailure('ai_user_memories', 'Row missing memory text');
          continue;
        }
        const { error } = await supabase.from('ai_user_memories').insert({
          user_id: user.id,
          memory: row.memory,
          ...(typeof row.created_at === 'string' ? { created_at: row.created_at } : {}),
        });
        if (error) noteFailure('ai_user_memories', error.message);
        else counts.ai_user_memories += 1;
      }
    }
    return counts;
  },

  async resetAllData(): Promise<void> {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) throw new Error('User not authenticated');

    const deleteOwnedRows = async <T extends { error: { message: string } | null }>(query: PromiseLike<T>) => {
      const { error } = await query;
      if (error) throw error;
    };

    const transfersResult = await supabase.from('account_transfers').delete().eq('user_id', user.id);
    if (transfersResult.error && !isMissingAccountSchemaError(transfersResult.error)) throw transfersResult.error;

    await deleteOwnedRows(supabase.from('investment_transactions').delete().eq('user_id', user.id));
    await deleteOwnedRows(supabase.from('savings_transactions').delete().eq('user_id', user.id));
    await deleteOwnedRows(supabase.from('expense_entries').delete().eq('user_id', user.id));
    await deleteOwnedRows(supabase.from('income_entries').delete().eq('user_id', user.id));
    await deleteOwnedRows(supabase.from('investment_entries').delete().eq('user_id', user.id));
    await deleteOwnedRows(supabase.from('savings_goals').delete().eq('user_id', user.id));
    await deleteOwnedRows(supabase.from('budget_categories').delete().eq('user_id', user.id));
    await deleteOwnedRows((supabase.from as any)('lend_borrow_entries').delete().eq('user_id', user.id));
    await deleteOwnedRows(supabase.from('notes').delete().eq('user_id', user.id));
    await deleteOwnedRows(supabase.from('ai_chat_messages').delete().eq('user_id', user.id));
    await deleteOwnedRows(supabase.from('ai_user_memories').delete().eq('user_id', user.id));

    const accountsResult = await supabase.from('financial_accounts').delete().eq('user_id', user.id);
    if (accountsResult.error && !isMissingAccountSchemaError(accountsResult.error)) throw accountsResult.error;

    // The delete above recorded history rows; a reset starts clean.
    // Best effort: pre-migration databases have no history to clear.
    try { await (supabase.rpc as any)('clear_account_history'); } catch { /* no history table yet */ }
  }
};

export const database = {
  income: incomeService,
  expenses: expenseService,
  savings: savingsService,
  investments: investmentService,
  investmentTransactions: investmentTransactionService,
  investmentAssetDetails: investmentAssetDetailsService,
  investmentAssetEvents: investmentAssetEventService,
  savingsTransactions: savingsTransactionService,
  budgets: budgetService,
  notes: notesService,
  userPreferences: userPreferencesService,
  profile: profileService,
  dataExport: dataExportService,
};
