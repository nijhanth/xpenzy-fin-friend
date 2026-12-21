import { supabase } from '@/integrations/supabase/client';
import { callIdempotentRpc, type IdempotentRpcOptions } from '@/lib/idempotentRpc';
import { IncomeEntry, ExpenseEntry, SavingsGoal, InvestmentEntry, InvestmentAssetDetails, InvestmentAssetEvent, BudgetCategory, InvestmentTransaction, SavingsTransaction, FinancialAccount, AccountTransfer } from '@/types/financial';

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
      .update(savings)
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
      .insert([{ ...transaction, user_id: user.user.id }])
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

  async update(investmentId: string, fields: Partial<Pick<InvestmentAssetDetails, 'unit_label' | 'purity'>>): Promise<void> {
    const { error } = await supabase
      .from('investment_asset_details')
      .update(fields)
      .eq('investment_id', investmentId);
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
      .insert([{ ...transaction, user_id: user.user.id }])
      .select()
      .single();

    if (error) throw error;
    return data;
  },

  async update(id: string, transaction: Partial<Omit<SavingsTransaction, 'id'>>): Promise<SavingsTransaction> {
    const { data, error } = await supabase
      .from('savings_transactions')
      .update(transaction)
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
    return (data || []).map(account => ({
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
    }));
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
    return {
      id: data.id,
      name: data.name,
      bankName: data.bank_name,
      accountType: data.account_type as FinancialAccount['accountType'],
      branchName: data.branch_name,
      ifscCode: data.ifsc_code,
      lastFour: data.last_four,
      openingBalance: Number(data.opening_balance || 0),
      openingBalanceDate: data.opening_balance_date,
      isActive: data.is_active,
      isDefault: data.is_default,
    };
  },

  async setDefault(id: string | null): Promise<void> {
    const { error } = await supabase.rpc('set_default_financial_account', {
      p_account_id: id,
    });
    if (error) throw error;
  },

  async update(id: string, account: Omit<FinancialAccount, 'id'>): Promise<FinancialAccount> {
    const { data, error } = await supabase.from('financial_accounts').update({
      name: account.name.trim(),
      bank_name: account.bankName.trim(),
      account_type: account.accountType,
      branch_name: account.branchName?.trim() || null,
      ifsc_code: account.ifscCode?.trim().toUpperCase() || null,
      last_four: account.lastFour?.trim() || null,
      opening_balance: account.openingBalance,
      opening_balance_date: account.openingBalanceDate,
      is_active: account.isActive,
    }).eq('id', id).select().single();
    if (error) throw error;
    return {
      id: data.id,
      name: data.name,
      bankName: data.bank_name,
      accountType: data.account_type as FinancialAccount['accountType'],
      branchName: data.branch_name,
      ifscCode: data.ifsc_code,
      lastFour: data.last_four,
      openingBalance: Number(data.opening_balance || 0),
      openingBalanceDate: data.opening_balance_date,
      isActive: data.is_active,
      isDefault: data.is_default,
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

    const { data, error } = await supabase
      .from('notes')
      .insert([{ ...note, user_id: user.id }])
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
  async exportAllData(): Promise<any> {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) throw new Error('User not authenticated');

    const [expenses, income, investments, investmentTransactions, investmentAssetDetails, investmentAssetEvents, savings, savingsTransactions, budgets, notes, preferences, profile, aiChatHistory, aiMemories, accounts, transfers] = await Promise.all([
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
    ]);
    if (aiChatHistory.error) throw aiChatHistory.error;
    if (aiMemories.error) throw aiMemories.error;
    if (investmentAssetDetails.error) throw investmentAssetDetails.error;
    if (investmentAssetEvents.error) throw investmentAssetEvents.error;
    if (accounts.error && !isMissingAccountSchemaError(accounts.error)) throw accounts.error;
    if (transfers.error && !isMissingAccountSchemaError(transfers.error)) throw transfers.error;
    if (accounts.error || transfers.error) {
      console.warn('Account data was omitted from export because the account migration is not applied.');
    }

    return {
      user: { id: user.id, email: user.email },
      profile: profile.data,
      preferences: preferences.data,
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
      accounts: accounts.data || [],
      transfers: transfers.data || [],
      exportedAt: new Date().toISOString(),
    };
  },

  async restoreBackup(backup: any): Promise<Record<string, number>> {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) throw new Error('User not authenticated');
    if (!backup || typeof backup !== 'object') throw new Error('Invalid backup file');
    const idMap = new Map<string, string>();
    const counts: Record<string, number> = {};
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
        if (result.error) {
          const retry = { ...payload };
          for (const key of Object.keys(retry)) {
            if (key.endsWith('_id') && key !== 'user_id' && !(typeof row?.[key] === 'string' && idMap.has(row[key]))) delete retry[key];
          }
          result = await (supabase.from(table as any) as any).insert(retry).select('id').single();
        }
        if (result.error) {
          console.error(`Restore skipped ${table} row:`, result.error.message);
          counts[`${table}_failed`] = (counts[`${table}_failed`] || 0) + 1;
          if (!counts._firstError) (counts as any)._firstError = `${table}: ${result.error.message}`;
          continue;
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
    await deleteOwnedRows(supabase.from('notes').delete().eq('user_id', user.id));
    await deleteOwnedRows(supabase.from('ai_chat_messages').delete().eq('user_id', user.id));
    await deleteOwnedRows(supabase.from('ai_user_memories').delete().eq('user_id', user.id));

    const accountsResult = await supabase.from('financial_accounts').delete().eq('user_id', user.id);
    if (accountsResult.error && !isMissingAccountSchemaError(accountsResult.error)) throw accountsResult.error;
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
