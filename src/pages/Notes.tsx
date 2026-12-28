import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, Bell, BellRing, CalendarClock, Check, CircleCheck, Clock3, FileText, Plus, Repeat, Search, TrendingUp, Wallet } from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { database, expenseService } from '@/lib/database';
import { useFinancial } from '@/contexts/FinancialContext';
import { toast } from 'sonner';
import { NoteForm } from '@/components/forms/NoteForm';
import { EditDeleteMenu } from '@/components/ui/edit-delete-menu';
import { formatDisplayDate } from '@/lib/dateFormat';
import { AIInsightsCard } from '@/components/ai/AIInsights';
import { SubscriptionBrandIcon } from '@/components/ui/subscription-brand-icon';
import { findSubscriptionBrand } from '@/lib/subscriptionBrands';
import { getOnline, isNetworkError } from '@/lib/connectivity';
import { enqueueOp, newClientId, tempIdFor, isTempId } from '@/lib/offlineQueue';
import { loadCachedNotes, saveCachedNotes, applyNoteQueue } from '@/lib/notesCache';
import { daysOverdue, isMonthlyRepeat, reminderDirection, summarizeReminderMoney } from '@/lib/reminderRepeat';
import { applyReminderCompletion, toastReminderCompletion, REMINDERS_CHANGED_EVENT } from '@/lib/reminderCompletion';
import {
  clearPendingReminderFocus, hasSeenReminderPulse, markReminderPulseSeen,
  OPEN_REMINDER_EVENT, readPendingReminderFocus, reminderAttention,
  reminderIdFromSearch, sortRemindersForAttention,
  type PendingReminderFocus,
} from '@/lib/reminderHighlight';
import {
  dedupeReminderCards, findAutoDuplicate, visibleReminderId, type DisplayReminder,
} from '@/lib/recurringReminderMerge';
import { deleteRecurringRuleById, loadRecurringRules, repairRecurringReminders, restorePreviousRecurringOccurrenceById, skipRecurringOccurrenceById } from '@/lib/recurringExpenseService';
import { bringBackDateForRule } from '@/lib/recurringExpenses';
import { buildCompletedHistory, type CompletedHistoryEntry, type HistoryRule } from '@/lib/completedReminderHistory';
import { requestOpenRecurring } from '@/lib/recurringNavigation';

type Note = {
  id: string;
  title: string;
  amount: number | string;
  due_date: string;
  category: string;
  priority: 'low' | 'medium' | 'high';
  is_completed: boolean;
  reminder?: string | null;
  notes?: string | null;
  repeat_monthly?: boolean | null;
  repeat_anchor_day?: number | null;
  recurring_rule_id?: string | null;
  recurring_merged_manual?: boolean | null;
  recurring_keep_both?: boolean | null;
  updated_at?: string;
};

type NotesFilter = 'all' | 'upcoming' | 'overdue' | 'completed';
type ReminderDateFilter = 'all' | 'today' | 'next7days' | 'thisMonth' | 'custom';

const currency = (amount: number | string) => new Intl.NumberFormat('en-IN', {
  style: 'currency', currency: 'INR', maximumFractionDigits: 0,
}).format(Number(amount) || 0);

const localDate = (value: string) => new Date(`${value?.slice(0, 10)}T00:00:00`);
const startOfToday = () => {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return today;
};

const priorityStyles: Record<Note['priority'], string> = {
  high: 'border-rose-500/20 bg-rose-500/10 text-rose-700 dark:text-rose-300',
  medium: 'border-amber-500/20 bg-amber-500/10 text-amber-700 dark:text-amber-300',
  low: 'border-emerald-500/20 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300',
};

const filterOptions: Array<{ id: NotesFilter; label: string }> = [
  { id: 'all', label: 'All reminders' },
  { id: 'upcoming', label: 'Upcoming' },
  { id: 'overdue', label: 'Overdue' },
  { id: 'completed', label: 'Completed' },
];

type LinkType = 'expense' | 'savings' | 'investment' | 'investment-holding';

const linkTypeOptions: Array<{ id: LinkType; label: string; hint: string }> = [
  { id: 'expense', label: 'Expense', hint: 'Linking this expense marks the reminder paid.' },
  { id: 'savings', label: 'Savings deposit', hint: 'Linking this deposit marks the reminder paid.' },
  { id: 'investment', label: 'SIP payment (monthly)', hint: "One month's payment into a fund. Linking it marks the reminder paid, and every linked month stays in history." },
  { id: 'investment-holding', label: 'Fund itself', hint: 'The whole fund. This only connects the fund — it does not mark the reminder paid.' },
];

// MF / SIP reminders should open on Investment contribution, not Expense.
const isInvestmentReminder = (note: Pick<Note, 'title' | 'notes' | 'category'>) => {
  const text = `${note.category || ''} ${note.title || ''} ${note.notes || ''}`.toLowerCase();
  return /\binvestment\b|mutual\s*fund|\bmf\b|\bsip\b|auto[- ]?debit.*(fund|invest|sip)|(?:fund|invest|sip).*auto[- ]?debit/.test(text);
};

// Only real money-in contributions: no ₹0 statement snapshots, no redemptions.
const isRealContribution = (item: { amount: number | string; notes?: string | null }) => {
  const notes = String(item.notes || '');
  return Number(item.amount) > 0
    && !notes.startsWith('Statement snapshot:')
    && !notes.startsWith('Manual redemption:');
};

const contributionSource = (notes?: string | null) =>
  String(notes || '').startsWith('Statement contribution:') ? 'From statement' : 'Monthly payment';

export const Notes = () => {
  const [notes, setNotes] = useState<Note[]>(() => applyNoteQueue(loadCachedNotes()) as Note[]);
  const [loading, setLoading] = useState(true);
  const [showAddDialog, setShowAddDialog] = useState(false);
  const [editingNote, setEditingNote] = useState<Note | null>(null);
  const [reopeningNote, setReopeningNote] = useState<Note | null>(null);
  const [linkingNote, setLinkingNote] = useState<Note | null>(null);
  const [linkingType, setLinkingType] = useState<LinkType>('expense');
  const [expenseSearch, setExpenseSearch] = useState('');
  const [selectedExpenseId, setSelectedExpenseId] = useState('');
  const [linkingExpense, setLinkingExpense] = useState(false);
  const [reopening, setReopening] = useState(false);
  const [expandedHistoryIds, setExpandedHistoryIds] = useState<Set<string>>(new Set());
  const [activeFilter, setActiveFilter] = useState<NotesFilter>('all');
  const [selectedCategory, setSelectedCategory] = useState('all');
  const [dateFilter, setDateFilter] = useState<ReminderDateFilter>('all');
  const [customDateFrom, setCustomDateFrom] = useState('');
  const [customDateTo, setCustomDateTo] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [focusReminderId, setFocusReminderId] = useState<string | null>(() =>
    reminderIdFromSearch(window.location.search) ?? readPendingReminderFocus()?.reminderId ?? null);
  const [focusFromAlert, setFocusFromAlert] = useState<boolean>(() =>
    Boolean(reminderIdFromSearch(window.location.search) || readPendingReminderFocus()?.fromAlert));
  const [pulseReminderId, setPulseReminderId] = useState<string | null>(null);
  const [deleteAutoNote, setDeleteAutoNote] = useState<DisplayReminder<Note> | null>(null);
  const [deletingAuto, setDeletingAuto] = useState(false);
  const [closeAutoNote, setCloseAutoNote] = useState<DisplayReminder<Note> | null>(null);
  const [closingAuto, setClosingAuto] = useState(false);
  // ruleId -> skipped date that can come back (Netflix Jan closed -> Feb).
  const [bringBackByRule, setBringBackByRule] = useState<Record<string, string>>({});
  const [recurringRules, setRecurringRules] = useState<HistoryRule[]>([]);
  const [restoringRuleId, setRestoringRuleId] = useState<string | null>(null);
  const [pendingManualDuplicate, setPendingManualDuplicate] = useState<{ data: any; auto: Note } | null>(null);
  const repairRanRef = useRef(false);
  const cardRefs = useRef(new Map<string, HTMLElement>());
  const scrolledFocusRef = useRef<string | null>(null);
  const plainPulseDoneRef = useRef(false);
  const { data: financialData, refreshExpenses, updateExpense, updateSavingsTransaction, updateInvestmentTransaction, updateInvestmentEntry } = useFinancial();

  const loadBringBackDates = useCallback(async () => {
    try {
      const { rules } = await loadRecurringRules();
      const map: Record<string, string> = {};
      for (const rule of rules) {
        const bringBack = bringBackDateForRule(rule);
        if (bringBack) map[rule.id] = bringBack;
      }
      setBringBackByRule(map);
      setRecurringRules(rules.map((rule) => ({
        id: rule.id, lastRunDate: rule.lastRunDate, nextDate: rule.nextDate, amount: rule.amount,
      })));
    } catch { /* card simply shows no Bring back button */ }
  }, []);

  const loadNotes = useCallback(async (showLoading = false) => {
    if (!getOnline()) {
      setNotes(applyNoteQueue(loadCachedNotes()) as Note[]);
      await loadBringBackDates();
      setLoading(false);
      return;
    }
    try {
      if (showLoading) setLoading(true);
      if (!repairRanRef.current) {
        repairRanRef.current = true;
        // Merge manual+auto duplicates already saved (Netflix x2).
        await repairRecurringReminders().catch(() => undefined);
      }
      const data = await database.notes.getAll();
      const merged = applyNoteQueue(data as any) as Note[];
      setNotes(merged);
      await loadBringBackDates();
      saveCachedNotes(merged as any);
    } catch (error: any) {
      const cached = applyNoteQueue(loadCachedNotes()) as Note[];
      if (cached.length) setNotes(cached);
      else toast.error('Could not load reminders', { description: error.message });
    } finally {
      if (showLoading) setLoading(false);
    }
  }, [loadBringBackDates]);

  useEffect(() => {
    saveCachedNotes(notes as any);
  }, [notes]);

  useEffect(() => {
    const onSynced = () => { void loadNotes(); };
    window.addEventListener('xpenzy:offline-synced', onSynced);
    // Pending sync list edit/discard of a reminder: reload so the list
    // matches what is still queued.
    window.addEventListener('xpenzy:pending-sync-changed', onSynced);
    // A payment saved elsewhere (e.g. quick-add expense) marked a
    // reminder paid, or its Undo was tapped.
    window.addEventListener(REMINDERS_CHANGED_EVENT, onSynced);
    return () => {
      window.removeEventListener('xpenzy:offline-synced', onSynced);
      window.removeEventListener('xpenzy:pending-sync-changed', onSynced);
      window.removeEventListener(REMINDERS_CHANGED_EVENT, onSynced);
    };
  }, [loadNotes]);

  useEffect(() => {
    void loadNotes(true);
  }, [loadNotes]);

  // Notification/badge tap while Reminders is already open.
  useEffect(() => {
    const onOpenReminder = (event: Event) => {
      const detail = (event as CustomEvent<PendingReminderFocus>).detail;
      setFocusReminderId(detail?.reminderId ?? null);
      setFocusFromAlert(true);
      scrolledFocusRef.current = null;
      setActiveFilter('all');
      setSelectedCategory('all');
      setDateFilter('all');
      setSearchQuery('');
    };
    window.addEventListener(OPEN_REMINDER_EVENT, onOpenReminder);
    return () => window.removeEventListener(OPEN_REMINDER_EVENT, onOpenReminder);
  }, []);

  const handleAddNote = async (noteData: any) => {
    const auto = findAutoDuplicate(notes, {
      title: noteData.title, amount: noteData.amount, dueDate: noteData.due_date,
    });
    if (auto && !noteData.recurring_keep_both) {
      setPendingManualDuplicate({ data: noteData, auto });
      return;
    }
    await saveManualNote(noteData);
  };

  const saveManualNote = async (noteData: any) => {
    const queueLocal = () => {
      const clientId = newClientId(); const tempId = tempIdFor(clientId);
      enqueueOp({ entity: 'note', action: 'create', tempId, clientId, payload: noteData });
      setNotes((prev) => [{ ...noteData, id: tempId }, ...prev]);
      toast.success('Saved offline', { description: 'Reminder saved on this device. It will sync when internet returns.' });
      setShowAddDialog(false);
    };
    if (!getOnline()) { queueLocal(); return; }
    try {
      try {
        await database.notes.create(noteData);
      } catch (createError: any) {
        if (!noteData.recurring_keep_both || !/recurring_keep_both/i.test(String(createError?.message || ''))) throw createError;
        const { recurring_keep_both: _flag, ...withoutFlag } = noteData;
        await database.notes.create(withoutFlag);
      }
      toast.success('Reminder added');
      setShowAddDialog(false);
      await loadNotes();
    } catch (error: any) {
      if (isNetworkError(error)) queueLocal();
      else toast.error('Could not add reminder', { description: error.message });
    }
  };

  const handleUpdateNote = async (noteData: any) => {
    if (!editingNote) return;
    const queueLocal = () => {
      enqueueOp({ entity: 'note', action: 'update', targetId: editingNote.id, payload: noteData, before: { ...editingNote } as any });
      setNotes((prev) => prev.map((n) => n.id === editingNote.id ? { ...n, ...noteData } : n));
      toast.success('Saved offline', { description: 'Reminder change will sync when internet returns.' });
      setEditingNote(null);
    };
    if (!getOnline() || isTempId(editingNote.id)) { queueLocal(); return; }
    try {
      await database.notes.update(editingNote.id, noteData);
      toast.success('Reminder updated');
      setEditingNote(null);
      await loadNotes();
    } catch (error: any) {
      if (isNetworkError(error)) queueLocal();
      else toast.error('Could not update reminder', { description: error.message });
    }
  };

  const handleDeleteNote = async (id: string) => {
    const queueLocal = () => {
      enqueueOp({ entity: 'note', action: 'delete', targetId: id, before: notes.find((n) => n.id === id) as any });
      setNotes((prev) => prev.filter((n) => n.id !== id));
      toast.success('Saved offline', { description: 'Reminder delete will sync when internet returns.' });
    };
    if (!getOnline() || isTempId(id)) { queueLocal(); return; }
    try {
      await database.notes.delete(id);
      toast.success('Reminder deleted');
      await loadNotes();
    } catch (error: any) {
      if (isNetworkError(error)) queueLocal();
      else toast.error('Could not delete reminder', { description: error.message });
    }
  };

  const handleDeleteAutoRecurring = async (keepManual: boolean) => {
    if (!deleteAutoNote?.recurring_rule_id || deletingAuto) return;
    setDeletingAuto(true);
    try {
      await deleteRecurringRuleById(deleteAutoNote.recurring_rule_id, keepManual);
      toast.success(keepManual ? 'Recurring deleted, manual reminder kept' : 'Recurring and reminder deleted', {
        description: keepManual
          ? `“${deleteAutoNote.title}” stays as a Manual reminder. It will no longer auto-add.`
          : `“${deleteAutoNote.title}” will no longer auto-add. Expenses already added stay.`,
      });
      setDeleteAutoNote(null);
      await loadNotes();
    } catch (error: any) {
      toast.error('Could not delete recurring expense', { description: error.message });
    } finally {
      setDeletingAuto(false);
    }
  };

  const handleBringBackAuto = async (note: DisplayReminder<Note>) => {
    if (!note.recurring_rule_id || restoringRuleId) return;
    setRestoringRuleId(note.recurring_rule_id);
    try {
      const saved = await restorePreviousRecurringOccurrenceById(
        note.recurring_rule_id,
        note.due_date?.slice(0, 10),
      );
      toast.success(`“${saved.name}” brought back`, {
        description: `Due ${formatDisplayDate(saved.nextDate)} again. It will auto-add on that date.`,
      });
      await loadNotes();
    } catch (error: any) {
      toast.error('Could not bring it back', { description: error.message });
    } finally {
      setRestoringRuleId(null);
    }
  };

  const handleCloseAutoThisMonth = async () => {
    if (!closeAutoNote?.recurring_rule_id || closingAuto) return;
    const closedNote = closeAutoNote;
    setClosingAuto(true);
    try {
      const saved = await skipRecurringOccurrenceById(
        closedNote.recurring_rule_id,
        closedNote.due_date?.slice(0, 10),
      );
      toast.success(`“${saved.name}” closed for this time`, {
        description: `No expense auto-added for ${formatDisplayDate(closedNote.due_date)}. Next date: ${formatDisplayDate(saved.nextDate)}. Closed by mistake? Tap Undo, or Bring back on the card later.`,
        duration: 10000,
        action: {
          label: 'Undo',
          onClick: () => {
            void restorePreviousRecurringOccurrenceById(saved.id, saved.nextDate)
              .then(async (restored) => {
                toast.success(`“${restored.name}” brought back`, {
                  description: `Due ${formatDisplayDate(restored.nextDate)} again.`,
                });
                await loadNotes();
              })
              .catch((error: any) => toast.error('Could not undo', { description: error.message }));
          },
        },
      });
      setCloseAutoNote(null);
      await loadNotes();
    } catch (error: any) {
      toast.error('Could not close this month', { description: error.message });
    } finally {
      setClosingAuto(false);
    }
  };

  const [completingIds, setCompletingIds] = useState<Set<string>>(new Set());

  // Same rule as saving a linked payment: one-time reminders complete,
  // monthly reminders roll to next month, toast offers Undo.
  const handleMarkComplete = async (note: Note) => {
    if (note.is_completed) {
      setReopeningNote(note);
      return;
    }
    if (completingIds.has(note.id)) return;
    setCompletingIds((prev) => new Set(prev).add(note.id));
    try {
      const result = await applyReminderCompletion(note.id);
      if (result.status === 'completed') {
        toastReminderCompletion(result);
        if (focusReminderId === note.id) { setFocusReminderId(null); setFocusFromAlert(false); }
        setPulseReminderId((current) => (current === note.id ? null : current));
      }
      await loadNotes();
    } catch (error: any) {
      toast.error('Could not update reminder', { description: error.message });
    } finally {
      setCompletingIds((prev) => {
        const next = new Set(prev);
        next.delete(note.id);
        return next;
      });
    }
  };

  const linkedExpenses = reopeningNote
    ? financialData.expenses.filter((expense) => expense.linkedNoteId === reopeningNote.id)
    : [];
  const linkedSavingsTransactions = reopeningNote
    ? financialData.savingsTransactions.filter((transaction) => transaction.linked_note_id === reopeningNote.id)
    : [];
  const linkedInvestmentTransactions = reopeningNote
    ? financialData.investmentTransactions.filter((transaction) => transaction.linked_note_id === reopeningNote.id)
    : [];
  const linkedInvestmentEntries = reopeningNote
    ? financialData.investments.filter((investment) => investment.linked_note_id === reopeningNote.id)
    : [];
  const expenseCandidates = linkingNote
    ? financialData.expenses.filter((expense) => !expense.linkedNoteId || expense.linkedNoteId === linkingNote.id)
    : [];
  const filteredExpenseCandidates = expenseCandidates.filter((expense) => {
    const query = expenseSearch.trim().toLowerCase();
    return !query || [expense.category, expense.subcategory, expense.notes, expense.paymentMode, expense.date]
      .some((value) => String(value || '').toLowerCase().includes(query));
  });
  const savingsCandidates = linkingNote ? financialData.savingsTransactions.filter((item) => !item.linked_note_id || item.linked_note_id === linkingNote.id) : [];
  const filteredSavingsCandidates = savingsCandidates.filter((item) => {
    const goalName = financialData.savings.find((goal) => goal.id === item.savings_goal_id)?.name || '';
    const query = expenseSearch.trim().toLowerCase();
    return !query || [goalName, item.notes, item.date, item.amount].some((value) => String(value || '').toLowerCase().includes(query));
  });
  // All real contributions, newest first. Ones linked to another reminder stay
  // visible (disabled, labelled) so the user understands why they cannot pick them.
  const investmentCandidates = linkingNote
    ? financialData.investmentTransactions
        .filter(isRealContribution)
        .slice()
        .sort((a, b) => String(b.date).localeCompare(String(a.date)) || Number(b.amount) - Number(a.amount))
    : [];
  const filteredInvestmentCandidates = investmentCandidates.filter((item) => {
    const investmentName = financialData.investments.find((investment) => investment.id === item.investment_id)?.name || '';
    const linkedTitle = item.linked_note_id ? notes.find((note) => note.id === item.linked_note_id)?.title || '' : '';
    const query = expenseSearch.trim().toLowerCase();
    return !query || [investmentName, item.notes, item.date, item.amount, linkedTitle].some((value) => String(value || '').toLowerCase().includes(query));
  });
  const investmentHoldingCandidates = linkingNote ? financialData.investments.filter((item) => !item.linked_note_id || item.linked_note_id === linkingNote.id) : [];
  const filteredInvestmentHoldingCandidates = investmentHoldingCandidates.filter((item) => {
    const query = expenseSearch.trim().toLowerCase();
    return !query || [item.name, item.type, item.notes, item.date].some((value) => String(value || '').toLowerCase().includes(query));
  });

  // Best unlinked contribution for this reminder: same amount, fund name in
  // title/notes, date near due date. Already-linked months stay as history,
  // so a fresh month is preferred over re-selecting an old linked one.
  const bestContributionMatch = (note: Note) => {
    const noteAmount = Number(note.amount) || 0;
    const noteText = `${note.title} ${note.notes || ''}`.toLowerCase();
    const dueTime = localDate(note.due_date).getTime();
    const scored = financialData.investmentTransactions
      .filter(isRealContribution)
      .filter((item) => !item.linked_note_id || item.linked_note_id === note.id)
      .map((item) => {
        const fundName = financialData.investments.find((investment) => investment.id === item.investment_id)?.name || '';
        let score = 0;
        if (!item.linked_note_id) score += 40;
        if (noteAmount > 0 && Math.abs(Number(item.amount) - noteAmount) < 0.01) score += 50;
        const nameWords = fundName.toLowerCase().split(/[^a-z0-9]+/).filter((word) => word.length > 3);
        if (nameWords.some((word) => noteText.includes(word))) score += 25;
        const daysApart = Math.abs(localDate(item.date).getTime() - dueTime) / 86400000;
        if (Number.isFinite(daysApart)) score += Math.max(0, 20 - Math.min(20, daysApart));
        return { item, score };
      })
      .sort((a, b) => b.score - a.score || String(b.item.date).localeCompare(String(a.item.date)));
    return scored[0] && scored[0].score >= 40 ? scored[0].item : undefined;
  };

  const preselectForType = (note: Note, type: LinkType) => {
    if (type === 'expense') return financialData.expenses.find((expense) => expense.linkedNoteId === note.id)?.id || '';
    if (type === 'savings') return financialData.savingsTransactions.find((transaction) => transaction.linked_note_id === note.id)?.id || '';
    if (type === 'investment') return bestContributionMatch(note)?.id || '';
    return financialData.investments.find((investment) => investment.linked_note_id === note.id)?.id || '';
  };

  const selectLinkType = (type: LinkType) => {
    setLinkingType(type);
    setSelectedExpenseId(linkingNote ? preselectForType(linkingNote, type) : '');
  };

  const openExpenseLinker = (note: Note) => {
    const hasInvestmentLink = financialData.investmentTransactions.some((transaction) => transaction.linked_note_id === note.id)
      || financialData.investments.some((investment) => investment.linked_note_id === note.id);
    const hasExpenseLink = financialData.expenses.some((expense) => expense.linkedNoteId === note.id);
    const hasSavingsLink = financialData.savingsTransactions.some((transaction) => transaction.linked_note_id === note.id);
    const initialType: LinkType = isInvestmentReminder(note) || (hasInvestmentLink && !hasExpenseLink && !hasSavingsLink)
      ? 'investment'
      : hasExpenseLink ? 'expense' : hasSavingsLink ? 'savings' : 'expense';
    setLinkingNote(note);
    setLinkingType(initialType);
    setSelectedExpenseId(preselectForType(note, initialType));
    setExpenseSearch('');
  };

  const handleLinkSelectedExpense = async () => {
    if (!linkingNote || linkingExpense) return;
    if (!selectedExpenseId) {
      toast.error('Pick an entry first', { description: 'Tap one entry in the list, then tap Link.' });
      return;
    }
    if (linkingType === 'investment' && financialData.investmentTransactions.some((item) => item.id === selectedExpenseId && item.linked_note_id && item.linked_note_id !== linkingNote.id)) {
      toast.error('Already linked', { description: 'That monthly payment is linked to another reminder. Pick a different month.' });
      return;
    }
    // Was this exact entry already linked to this reminder? Re-linking it
    // must not mark the reminder paid again (a monthly reminder would
    // roll a second month for the same payment).
    const wasAlreadyLinked =
      (linkingType === 'expense' && financialData.expenses.some((item) => item.id === selectedExpenseId && item.linkedNoteId === linkingNote.id))
      || (linkingType === 'savings' && financialData.savingsTransactions.some((item) => item.id === selectedExpenseId && item.linked_note_id === linkingNote.id))
      || (linkingType === 'investment' && financialData.investmentTransactions.some((item) => item.id === selectedExpenseId && item.linked_note_id === linkingNote.id))
      || (linkingType === 'investment-holding' && financialData.investments.some((item) => item.id === selectedExpenseId && item.linked_note_id === linkingNote.id));
    setLinkingExpense(true);
    try {
      for (const item of financialData.expenses.filter((entry) => entry.linkedNoteId === linkingNote.id)) {
        if (linkingType === 'expense' && item.id === selectedExpenseId) continue;
        const unlinked = await updateExpense(item.id, { linkedNoteId: null });
        if (!unlinked) return;
      }
      for (const item of financialData.savingsTransactions.filter((entry) => entry.linked_note_id === linkingNote.id)) {
        if (linkingType === 'savings' && item.id === selectedExpenseId) continue;
        if (await updateSavingsTransaction(item.id, { linked_note_id: null }, false) === false) return;
      }
      // Investment contributions are monthly history: linking a new month
      // must never unlink previous months (or any other link type switch).
      for (const item of financialData.investments.filter((entry) => entry.linked_note_id === linkingNote.id)) {
        if (linkingType === 'investment-holding' && item.id === selectedExpenseId) continue;
        await updateInvestmentEntry(item.id, { linked_note_id: null }, false);
      }

      let description = '';
      if (linkingType === 'expense') {
        const selected = financialData.expenses.find((entry) => entry.id === selectedExpenseId);
        if (!selected) return;
        if (selected.linkedNoteId !== linkingNote.id) {
          const linked = await updateExpense(selected.id, { linkedNoteId: linkingNote.id });
          if (!linked) return;
        }
        description = `${selected.category} - ${currency(selected.amount)} - ${formatDisplayDate(selected.date)}`;
        if (getOnline()) await refreshExpenses();
      } else if (linkingType === 'savings') {
        const selected = financialData.savingsTransactions.find((entry) => entry.id === selectedExpenseId);
        if (!selected) return;
        if (await updateSavingsTransaction(selected.id, { linked_note_id: linkingNote.id }, false) === false) return;
        description = `Savings deposit - ${currency(selected.amount)} - ${formatDisplayDate(selected.date)}`;
      } else if (linkingType === 'investment') {
        const selected = financialData.investmentTransactions.find((entry) => entry.id === selectedExpenseId);
        if (!selected || (selected.linked_note_id && selected.linked_note_id !== linkingNote.id)) return;
        if (await updateInvestmentTransaction(selected.id, { linked_note_id: linkingNote.id }, false) === false) return;
        description = `SIP payment - ${currency(selected.amount)} - ${formatDisplayDate(selected.date)}`;
      } else {
        const selected = financialData.investments.find((entry) => entry.id === selectedExpenseId);
        if (!selected) return;
        await updateInvestmentEntry(selected.id, { linked_note_id: linkingNote.id }, false);
        description = `${selected.name} - ${selected.type} - ${formatDisplayDate(selected.date)}`;
      }

      setLinkingNote(null);
      // One completion rule: newly linking a payment marks the reminder
      // paid (monthly rolls to next month) with Undo. Linking the fund
      // itself only connects the fund; it is not a payment.
      if (linkingType === 'investment-holding') {
        toast.success('Fund linked', {
          description: `${description}. This does not mark the reminder paid — link the SIP payment (monthly) when you pay.`,
        });
      } else if (wasAlreadyLinked) {
        toast.success('Already linked', {
          description: `${description}. This payment was already linked, so the reminder was not changed.`,
        });
      } else {
        try {
          const result = await applyReminderCompletion(linkingNote.id);
          if (result.status === 'completed') {
            toastReminderCompletion(result, `Linked — ${linkingNote.title} marked paid`);
          } else {
            toast.success('Transaction linked', {
              description: `${description}. The reminder was already complete.`,
            });
          }
          await loadNotes();
        } catch (error: any) {
          toast.error('Linked, but the reminder could not be marked paid', {
            description: error.message || 'Please mark it paid from its card.',
          });
        }
      }
    } catch (error: any) {
      toast.error('Could not link transaction', { description: error.message });
    } finally {
      setLinkingExpense(false);
    }
  };
  const confirmReopenReminder = async () => {
    if (!reopeningNote || reopening) return;
    setReopening(true);
    try {
      if (!getOnline() || isTempId(reopeningNote.id)) {
        for (const expense of financialData.expenses.filter((e) => e.linkedNoteId === reopeningNote.id)) {
          await updateExpense(expense.id, { linkedNoteId: null });
        }
        for (const transaction of financialData.savingsTransactions.filter((t) => t.linked_note_id === reopeningNote.id)) {
          await updateSavingsTransaction(transaction.id, { linked_note_id: null }, false);
        }
        for (const investment of financialData.investments.filter((i) => i.linked_note_id === reopeningNote.id)) {
          await updateInvestmentEntry(investment.id, { linked_note_id: null }, false);
        }
        enqueueOp({ entity: 'note', action: 'update', targetId: reopeningNote.id, payload: { is_completed: false }, before: { ...reopeningNote } as any });
        setNotes((prev) => prev.map((n) => n.id === reopeningNote.id ? { ...n, is_completed: false } : n));
        toast.success('Saved offline', { description: 'Reminder reopen will sync when internet returns.' });
        setReopeningNote(null);
        return;
      }
      await expenseService.unlinkReminder(reopeningNote.id);
      const unlinkResults = await Promise.all([
        ...financialData.savingsTransactions
          .filter((transaction) => transaction.linked_note_id === reopeningNote.id)
          .map((transaction) => updateSavingsTransaction(transaction.id, { linked_note_id: null }, false)),
        // Investment contribution history is kept on reopen so a recurring
        // MF reminder can link next month without losing previous months.
        ...financialData.investments
          .filter((investment) => investment.linked_note_id === reopeningNote.id)
          .map((investment) => updateInvestmentEntry(investment.id, { linked_note_id: null }, false)),
      ]);
      if (unlinkResults.some((result) => result === false)) throw new Error('Some transaction links could not be cleared. Please try again.');
      await database.notes.markComplete(reopeningNote.id, false);
      await Promise.all([refreshExpenses(), loadNotes()]);
      toast.success('Reminder reopened', {
        description: linkedExpenses.length || linkedSavingsTransactions.length || linkedInvestmentTransactions.length || linkedInvestmentEntries.length
          ? 'Expense and savings links cleared. Monthly SIP payment history is kept.'
          : 'You can link this reminder to a future expense.',
      });
      setReopeningNote(null);
    } catch (error: any) {
      toast.error('Could not reopen reminder', { description: error.message });
    } finally {
      setReopening(false);
    }
  };

  const today = startOfToday();
  // One card per bill: a manual duplicate hides behind its auto card
  // until the database merge removes it, so counts never double.
  const displayNotes = useMemo(() => dedupeReminderCards(notes), [notes]);
  const visibleFocusId = visibleReminderId(notes, focusReminderId);
  const notesByDueDate = useMemo(() => [...displayNotes].sort((a, b) => a.due_date.localeCompare(b.due_date)), [displayNotes]);
  const activeNotes = notesByDueDate.filter((note) => !note.is_completed);
  const overdueNotes = activeNotes.filter((note) => localDate(note.due_date) < today);
  const dueSoonNotes = activeNotes.filter((note) => {
    const dueDate = localDate(note.due_date);
    const daysAway = Math.round((dueDate.getTime() - today.getTime()) / 86400000);
    return daysAway >= 0 && daysAway <= 7;
  });
  const completedNotes = displayNotes.filter((note) => note.is_completed);
  const todayKey = [today.getFullYear(), String(today.getMonth() + 1).padStart(2, '0'), String(today.getDate()).padStart(2, '0')].join('-');
  const next7DaysEnd = new Date(today);
  next7DaysEnd.setDate(next7DaysEnd.getDate() + 7);
  const next7DaysEndKey = [next7DaysEnd.getFullYear(), String(next7DaysEnd.getMonth() + 1).padStart(2, '0'), String(next7DaysEnd.getDate()).padStart(2, '0')].join('-');
  const monthLabel = today.toLocaleDateString('en-IN', { month: 'short', year: 'numeric' });
  // Paid months of monthly/auto reminders (Netflix December): the card
  // rolled to next month, so history is derived for Completed only.
  const completedHistory = useMemo(() => buildCompletedHistory(
    displayNotes,
    recurringRules,
    [
      ...financialData.expenses.filter((e) => e.linkedNoteId).map((e) => ({ noteId: e.linkedNoteId as string, date: e.date, amount: e.amount })),
      ...financialData.savingsTransactions.filter((t) => t.linked_note_id).map((t) => ({ noteId: t.linked_note_id as string, date: t.date, amount: t.amount })),
      ...financialData.investmentTransactions.filter((t) => t.linked_note_id).map((t) => ({ noteId: t.linked_note_id as string, date: t.date, amount: t.amount })),
    ],
    todayKey,
  ), [displayNotes, recurringRules, financialData, todayKey]);
  const categories = useMemo(() => [...new Set(displayNotes.map((note) => note.category).filter(Boolean))].sort(), [displayNotes]);

  const filteredNotes = sortRemindersForAttention(notesByDueDate.filter((note) => {
    const dueDate = localDate(note.due_date);
    const matchesStatus = activeFilter === 'all'
      || (activeFilter === 'completed' && note.is_completed)
      || (activeFilter === 'overdue' && !note.is_completed && dueDate < today)
      || (activeFilter === 'upcoming' && !note.is_completed && dueDate >= today);
    const matchesCategory = selectedCategory === 'all' || note.category === selectedCategory;
    const dueDateKey = note.due_date.slice(0, 10);
    const matchesDate = dateFilter === 'all'
      || (dateFilter === 'today' && dueDateKey === todayKey)
      || (dateFilter === 'next7days' && dueDateKey >= todayKey && dueDateKey <= next7DaysEndKey)
      || (dateFilter === 'thisMonth' && dueDate.getFullYear() === today.getFullYear() && dueDate.getMonth() === today.getMonth())
      || (dateFilter === 'custom'
        && (!customDateFrom || dueDateKey >= customDateFrom)
        && (!customDateTo || dueDateKey <= customDateTo)
        && !(customDateFrom && customDateTo && customDateFrom > customDateTo));
    const query = searchQuery.trim().toLowerCase();
    const matchesSearch = !query || [note.title, note.category, note.notes || ''].some((value) => value.toLowerCase().includes(query));
    return matchesStatus && matchesCategory && matchesDate && matchesSearch;
  }), todayKey, visibleFocusId);
  const visibleHistory = activeFilter !== 'completed' ? [] : completedHistory.filter((entry) => {
    const paid = localDate(entry.paidDate);
    const matchesCategory = selectedCategory === 'all' || entry.category === selectedCategory;
    const matchesDate = dateFilter === 'all'
      || (dateFilter === 'today' && entry.paidDate === todayKey)
      || (dateFilter === 'next7days' && entry.paidDate >= todayKey && entry.paidDate <= next7DaysEndKey)
      || (dateFilter === 'thisMonth' && paid.getFullYear() === today.getFullYear() && paid.getMonth() === today.getMonth())
      || (dateFilter === 'custom'
        && (!customDateFrom || entry.paidDate >= customDateFrom)
        && (!customDateTo || entry.paidDate <= customDateTo));
    const query = searchQuery.trim().toLowerCase();
    const matchesSearch = !query || [entry.title, entry.category].some((value) => value.toLowerCase().includes(query));
    return matchesCategory && matchesDate && matchesSearch;
  });
  // Hero totals follow the selected filters (status/category/date/
  // search), so changing a filter updates the amounts. To pay and
  // To receive stay separate; big = current month + overdue within
  // the filter, small = future. Completed shows paid/received totals
  // including derived paid-month history.
  const reminderMoney = summarizeReminderMoney(
    [
      ...filteredNotes,
      ...(activeFilter === 'completed'
        ? visibleHistory.map((entry) => ({
            title: entry.title, category: entry.category, amount: entry.amount,
            due_date: entry.paidDate, is_completed: true,
          }))
        : []),
    ],
    todayKey,
    { includeCompleted: activeFilter === 'completed' },
  );
  const heroFilterLabel = [
    filterOptions.find((option) => option.id === activeFilter)?.label,
    selectedCategory !== 'all' ? selectedCategory : null,
    dateFilter === 'today' ? 'Due today'
      : dateFilter === 'next7days' ? 'Next 7 days'
      : dateFilter === 'thisMonth' ? 'This month'
      : dateFilter === 'custom' ? 'Custom dates' : null,
    searchQuery.trim() ? `“${searchQuery.trim()}”` : null,
  ].filter(Boolean).join(' · ');
  const hasActiveFilters = activeFilter !== 'all'
    || selectedCategory !== 'all'
    || dateFilter !== 'all'
    || Boolean(searchQuery.trim());

  const clearFilters = () => {
    setActiveFilter('all');
    setSelectedCategory('all');
    setDateFilter('all');
    setCustomDateFrom('');
    setCustomDateTo('');
    setSearchQuery('');
  };

  const getDueLabel = (note: Note) => {
    const dueDate = localDate(note.due_date);
    if (note.is_completed) return { label: 'Completed', className: 'text-muted-foreground', icon: CircleCheck };
    if (dueDate < today) {
      const late = daysOverdue(note.due_date, todayKey);
      return {
        label: `Overdue · due ${formatDisplayDate(note.due_date)} · ${late} ${late === 1 ? 'day' : 'days'} late`,
        className: 'text-rose-600 dark:text-rose-400',
        icon: AlertCircle,
      };
    }
    if (dueDate.getTime() === today.getTime()) return { label: 'Due now · today', className: 'text-amber-600 dark:text-amber-400', icon: Clock3 };
    return { label: `Due ${formatDisplayDate(note.due_date)}`, className: 'text-muted-foreground', icon: CalendarClock };
  };

  const attentionNotes = sortRemindersForAttention(
    displayNotes.filter((note) => reminderAttention(note, todayKey) !== null), todayKey, visibleFocusId);
  const attentionFiltered = filteredNotes.filter((note) => reminderAttention(note, todayKey) !== null);
  const otherFiltered = filteredNotes.filter((note) => reminderAttention(note, todayKey) === null);
  const focusNote = visibleFocusId ? displayNotes.find((note) => note.id === visibleFocusId) : undefined;
  const scrollTarget = focusNote && !focusNote.is_completed
    ? focusNote
    : focusFromAlert ? attentionNotes[0] : undefined;

  const startPulse = useCallback((note: Note) => {
    if (reminderAttention(note, todayKey) === null || hasSeenReminderPulse(note)) return undefined;
    setPulseReminderId(note.id);
    // Not tied to effect cleanup: list re-renders must not cancel the
    // seen-marking, or the pulse class would stick. Touching the card
    // also marks seen immediately.
    window.setTimeout(() => {
      markReminderPulseSeen(note);
      setPulseReminderId((current) => (current === note.id ? null : current));
    }, 2600);
    return undefined;
  }, [todayKey]);

  // Land on the notified/due card: scroll it into view and pulse once.
  useEffect(() => {
    if (loading || !scrollTarget) return undefined;
    const scrollKey = `${scrollTarget.id}|${scrollTarget.due_date}`;
    if (scrolledFocusRef.current === scrollKey) return undefined;
    const element = cardRefs.current.get(scrollTarget.id);
    if (!element) return undefined; // filtered out or not rendered yet
    scrolledFocusRef.current = scrollKey;
    clearPendingReminderFocus();
    if (reminderIdFromSearch(window.location.search)) {
      window.history.replaceState(null, '', '/app');
    }
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const frame = window.requestAnimationFrame(() => {
      element.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'center' });
    });
    startPulse(scrollTarget);
    return () => { window.cancelAnimationFrame(frame); };
  }, [loading, scrollTarget, filteredNotes, startPulse]);

  // Plain visit (no notification tap): first due card pulses once so it
  // is obvious which one the badge means. Seen state stops repeats.
  useEffect(() => {
    if (loading || focusFromAlert || plainPulseDoneRef.current) return undefined;
    const first = attentionNotes[0];
    if (!first) return undefined;
    plainPulseDoneRef.current = true;
    return startPulse(first);
  }, [loading, focusFromAlert, attentionNotes, startPulse]);

  const jumpToReminder = (note: Note) => {
    clearFilters();
    setFocusReminderId(note.id);
    setFocusFromAlert(true);
    scrolledFocusRef.current = null;
  };

  if (loading) {
    return <div className="flex min-h-[60vh] items-center justify-center text-primary"><span className="h-8 w-8 animate-spin rounded-full border-2 border-current border-r-transparent" aria-label="Loading reminders" /></div>;
  }

  const renderHistoryCard = (entry: CompletedHistoryEntry) => (
    <Card key={entry.key} className="overflow-hidden rounded-[24px] border-border/70 opacity-70 shadow-sm" aria-label={`${entry.title}, completed`}>
      <CardContent className="p-3.5 sm:p-5">
        <div className="flex items-start gap-3">
          {findSubscriptionBrand(entry.title)
            ? <span className="relative shrink-0 opacity-70 saturate-50">
                <SubscriptionBrandIcon title={entry.title} />
                <span className="absolute -right-1 -top-1 flex h-5 w-5 items-center justify-center rounded-full bg-emerald-500 text-white shadow-sm ring-2 ring-white dark:ring-zinc-900"><Check className="h-3 w-3" strokeWidth={3} /></span>
              </span>
            : <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-muted text-muted-foreground"><Check className="h-5 w-5" /></span>}
          <div className="min-w-0 flex-1">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <h2 className="break-words text-[17px] font-bold text-foreground line-through">{entry.title}</h2>
                <div className="mt-2 flex flex-wrap items-center gap-1.5">
                  <Badge variant="outline" className="text-[10px]">{entry.category}</Badge>
                  <Badge variant="outline" className="gap-1 border-emerald-500/40 bg-emerald-500/10 text-[10px] font-bold text-emerald-700 dark:text-emerald-300"><Check className="h-3 w-3" />Paid</Badge>
                  <Badge variant="outline" className="gap-1 text-[10px]"><Repeat className="h-3 w-3" />{entry.source === 'auto' ? 'Auto recurring' : 'Repeats monthly'}</Badge>
                </div>
              </div>
              <p className="shrink-0 pt-1 text-sm font-bold tabular-nums text-foreground sm:text-base">{currency(entry.amount)}</p>
            </div>
            <div className="mt-4 border-t border-border/60 pt-3 text-xs">
              <span className="inline-flex flex-wrap items-center gap-1.5 font-medium text-muted-foreground">
                <CircleCheck className="h-3.5 w-3.5" />
                Completed · paid {formatDisplayDate(entry.paidDate)} · next due {formatDisplayDate(entry.nextDueDate)}
              </span>
            </div>
          </div>
        </div>
      </CardContent>
    </Card>
  );

  const renderNoteCard = (note: DisplayReminder<Note>) => {
              const due = getDueLabel(note);
              const DueIcon = due.icon;
              const noteLinkedExpenses = financialData.expenses.filter((expense) => expense.linkedNoteId === note.id);
              const noteLinkedSavings = financialData.savingsTransactions.filter((transaction) => transaction.linked_note_id === note.id);
              const noteLinkedInvestments = financialData.investmentTransactions.filter((transaction) => transaction.linked_note_id === note.id).slice().sort((a, b) => String(b.date).localeCompare(String(a.date)));
              const noteLinkedInvestmentEntries = financialData.investments.filter((investment) => investment.linked_note_id === note.id);
              const hasLinkedTransactions = noteLinkedExpenses.length + noteLinkedSavings.length + noteLinkedInvestments.length + noteLinkedInvestmentEntries.length > 0;
              const attention = reminderAttention(note, todayKey);
              const isFocus = visibleFocusId === note.id && !note.is_completed;
              return (
                <Card
                  key={note.id}
                  ref={(element: HTMLDivElement | null) => {
                    if (element) cardRefs.current.set(note.id, element);
                    else cardRefs.current.delete(note.id);
                  }}
                  data-reminder-id={note.id}
                  aria-label={attention ? `${note.title}, ${attention === 'overdue' ? 'overdue' : attention === 'due-today' ? 'due now' : 'due tomorrow'}` : note.title}
                  onPointerDownCapture={() => {
                    if (pulseReminderId === note.id) {
                      markReminderPulseSeen(note);
                      setPulseReminderId(null);
                    }
                  }}
                  className={`scroll-mt-24 overflow-hidden rounded-[24px] shadow-sm transition-shadow hover:shadow-md ${note.is_completed ? 'border-border/70 opacity-70' : attention === 'overdue' ? 'border-2 border-rose-500/70 bg-rose-500/[0.04] ring-2 ring-rose-500/20' : attention ? 'border-2 border-amber-500/70 bg-amber-500/[0.05] ring-2 ring-amber-500/20' : 'border-emerald-600/25 bg-gradient-to-br from-white via-emerald-50/80 to-teal-50/60 shadow-[0_10px_28px_-16px_rgba(4,120,87,0.45)] dark:from-emerald-950/60 dark:via-card dark:to-teal-950/40'} ${isFocus ? 'ring-4 ring-primary/30' : ''} ${pulseReminderId === note.id ? 'reminder-focus-pulse' : ''}`}
                >
                  <CardContent className="p-3.5 sm:p-5">
                    <div className="flex items-start gap-3">
                      {findSubscriptionBrand(note.title)
                        ? <span className={`relative shrink-0 ${note.is_completed ? 'opacity-70 saturate-50' : ''}`}>
                            <SubscriptionBrandIcon title={note.title} />
                            {note.is_completed && <span className="absolute -right-1 -top-1 flex h-5 w-5 items-center justify-center rounded-full bg-emerald-500 text-white shadow-sm ring-2 ring-white dark:ring-zinc-900"><Check className="h-3 w-3" strokeWidth={3} /></span>}
                          </span>
                        : <span className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl ${note.is_completed ? 'bg-muted text-muted-foreground' : attention === 'overdue' ? 'bg-rose-500/10 text-rose-600' : attention ? 'bg-amber-500/10 text-amber-600' : 'bg-gradient-to-br from-emerald-600 to-teal-600 text-white shadow-sm ring-1 ring-amber-300/40'}`}>
                            {note.is_completed ? <Check className="h-5 w-5" /> : <FileText className="h-5 w-5" />}
                          </span>}
                      <div className="min-w-0 flex-1">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <h2 className={`break-words text-[17px] font-bold text-foreground ${note.is_completed ? 'line-through' : ''}`}>{note.title}</h2>
                            <div className="mt-2 flex flex-wrap items-center gap-1.5">
                              {attention === 'overdue' && (
                                <Badge className="gap-1 bg-rose-600 text-[10px] font-bold text-white hover:bg-rose-600"><BellRing className="h-3 w-3" />Overdue</Badge>
                              )}
                              {attention === 'due-today' && (
                                <Badge className="gap-1 bg-amber-500 text-[10px] font-bold text-white hover:bg-amber-500"><BellRing className="h-3 w-3" />Due now</Badge>
                              )}
                              {attention === 'due-tomorrow' && (
                                <Badge variant="outline" className="gap-1 border-amber-500/50 bg-amber-500/10 text-[10px] font-bold text-amber-700 dark:text-amber-300"><BellRing className="h-3 w-3" />Due tomorrow</Badge>
                              )}
                              {isFocus && focusFromAlert && (
                                <Badge variant="outline" className="border-primary/50 bg-primary/10 text-[10px] font-bold text-primary">Notified</Badge>
                              )}
                              <Badge variant="outline" className="text-[10px]">{note.category}</Badge>
                              <Badge className={`border text-[10px] capitalize ${priorityStyles[note.priority] || priorityStyles.medium}`}>{note.priority || 'medium'} priority</Badge>
                              {isMonthlyRepeat(note) && (
                                <Badge variant="outline" className="gap-1 text-[10px]"><Repeat className="h-3 w-3" />Repeats monthly</Badge>
                              )}
                              {note.recurring_rule_id ? (
                                <Badge variant="outline" className="gap-1 border-primary/40 bg-primary/10 text-[10px] font-bold text-primary"><Repeat className="h-3 w-3" />Auto recurring{(note.recurring_merged_manual || note.duplicateManualIds?.length) ? ' · merged' : ''}</Badge>
                              ) : (
                                <Badge variant="outline" className="text-[10px]">Manual reminder</Badge>
                              )}
                            </div>
                          </div>
                          <div className="flex shrink-0 items-start gap-1">
                            <p className="pt-1 text-sm font-bold tabular-nums text-foreground sm:text-base">{currency(note.amount)}</p>
                            {!note.recurring_rule_id && (
                              <EditDeleteMenu onEdit={() => setEditingNote(note)} onDelete={() => handleDeleteNote(note.id)} itemName="reminder"
                                deleteTitle="Delete this reminder?"
                                deleteDescription={`“${note.title}” · ${currency(note.amount)} · due ${formatDisplayDate(note.due_date)} · ${note.category}. Only this Manual reminder is deleted — any recurring expense stays. This cannot be undone.`} />
                            )}
                          </div>
                        </div>
                        {note.notes && <p className="mt-3 whitespace-pre-wrap break-words text-sm text-muted-foreground">{note.notes}</p>}
                        {hasLinkedTransactions && (
                          <div className="mt-3 space-y-1 rounded-lg bg-muted/50 px-3 py-2">
                            {noteLinkedExpenses.map((expense) => (
                              <p key={expense.id} className="flex flex-wrap items-center gap-x-1.5 text-xs text-muted-foreground">
                                <Wallet className="h-3.5 w-3.5 shrink-0" />
                                <span>Linked expense:</span>
                                <span className="font-medium text-foreground">{expense.category}</span>
                                <span>- {currency(expense.amount)} - {formatDisplayDate(expense.date)}</span>
                              </p>
                            ))}
                            {noteLinkedSavings.map((transaction) => (
                              <p key={transaction.id} className="flex flex-wrap items-center gap-x-1.5 text-xs text-muted-foreground">
                                <Wallet className="h-3.5 w-3.5 shrink-0" />
                                <span>Linked savings:</span>
                                <span className="font-medium text-foreground">{financialData.savings.find((goal) => goal.id === transaction.savings_goal_id)?.name || 'Savings goal'}</span>
                                <span>· {currency(transaction.amount)} · {formatDisplayDate(transaction.date)}</span>
                              </p>
                            ))}
                            {noteLinkedInvestments.length > 0 && (
                              <p className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
                                <TrendingUp className="h-3.5 w-3.5 shrink-0" />
                                Monthly payments linked ({noteLinkedInvestments.length} {noteLinkedInvestments.length === 1 ? 'month' : 'months'})
                              </p>
                            )}
                            {(expandedHistoryIds.has(note.id) ? noteLinkedInvestments : noteLinkedInvestments.slice(0, 3)).map((transaction) => (
                              <p key={transaction.id} className="flex flex-wrap items-center gap-x-1.5 text-xs text-muted-foreground">
                                <Wallet className="h-3.5 w-3.5 shrink-0" />
                                <span className="font-medium text-foreground">{financialData.investments.find((investment) => investment.id === transaction.investment_id)?.name || 'Investment'}</span>
                                <span>· {currency(transaction.amount)} · {formatDisplayDate(transaction.date)}</span>
                              </p>
                            ))}
                            {noteLinkedInvestments.length > 3 && (
                              <button type="button" className="min-h-8 text-xs font-semibold text-primary" onClick={() => setExpandedHistoryIds((current) => {
                                const next = new Set(current);
                                if (next.has(note.id)) next.delete(note.id); else next.add(note.id);
                                return next;
                              })}>
                                {expandedHistoryIds.has(note.id) ? 'Show less' : `Show all ${noteLinkedInvestments.length} months`}
                              </button>
                            )}
                            {noteLinkedInvestmentEntries.map((investment) => (
                              <p key={investment.id} className="flex flex-wrap items-center gap-x-1.5 text-xs text-muted-foreground">
                                <Wallet className="h-3.5 w-3.5 shrink-0" />
                                <span>Linked fund:</span>
                                <span className="font-medium text-foreground">{investment.name}</span>
                                <span>- {investment.type} - {formatDisplayDate(investment.date)}</span>
                              </p>
                            ))}
                          </div>
                        )}
                        <div className="mt-4 flex flex-col gap-3 border-t border-border/60 pt-3 sm:flex-row sm:items-center sm:justify-between">
                          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs">
                            <span className={`inline-flex items-center gap-1.5 font-medium ${due.className}`}><DueIcon className="h-3.5 w-3.5" />{due.label}</span>
                            {note.reminder && <span className="inline-flex items-center gap-1.5 text-muted-foreground"><Clock3 className="h-3.5 w-3.5" />{note.reminder}</span>}
                          </div>
                          {note.recurring_rule_id ? (
                            <div className="space-y-2">
                              <p className="text-xs text-muted-foreground">Auto-adds on {formatDisplayDate(note.due_date)}, then moves to the next date by itself. No need to mark it paid.</p>
                              {note.recurring_rule_id && bringBackByRule[note.recurring_rule_id] && (
                                <p className="text-xs font-medium text-amber-700 dark:text-amber-300">
                                  {formatDisplayDate(bringBackByRule[note.recurring_rule_id])} was closed/skipped and will not auto-add. Closed by mistake? Bring it back.
                                </p>
                              )}
                              <div className="grid grid-cols-2 gap-2 sm:flex">
                                <Button variant="outline" onClick={() => requestOpenRecurring(note.recurring_rule_id)} className="min-h-11 w-full px-2 text-xs sm:w-auto sm:px-3 sm:text-sm">
                                  View recurring
                                </Button>
                                {!note.is_completed && note.recurring_rule_id && bringBackByRule[note.recurring_rule_id] && (
                                  <Button
                                    variant="secondary"
                                    onClick={() => handleBringBackAuto(note)}
                                    disabled={restoringRuleId === note.recurring_rule_id}
                                    aria-busy={restoringRuleId === note.recurring_rule_id}
                                    className="min-h-11 w-full px-2 text-xs sm:w-auto sm:px-3 sm:text-sm"
                                  >
                                    {restoringRuleId === note.recurring_rule_id
                                      ? 'Bringing back…'
                                      : `Bring back ${formatDisplayDate(bringBackByRule[note.recurring_rule_id])}`}
                                  </Button>
                                )}
                                {!note.is_completed && (
                                  <Button variant="secondary" onClick={() => setCloseAutoNote(note)} className="min-h-11 w-full px-2 text-xs sm:w-auto sm:px-3 sm:text-sm">
                                    Close this month
                                  </Button>
                                )}
                              </div>
                            </div>
                          ) : (
                            <div className="grid grid-cols-2 gap-2 sm:flex">
                              <Button variant="outline" onClick={() => openExpenseLinker(note)} className="min-h-11 w-full px-2 text-xs sm:min-h-9 sm:w-auto sm:px-3 sm:text-sm">
                                {noteLinkedInvestments.length ? 'Link another month' : hasLinkedTransactions ? 'Change link' : 'Link transaction'}
                              </Button>
                              <Button variant={note.is_completed ? 'outline' : 'secondary'} onClick={() => handleMarkComplete(note)} disabled={completingIds.has(note.id)} aria-busy={completingIds.has(note.id)} className="min-h-11 w-full px-2 text-xs sm:min-h-9 sm:w-auto sm:px-3 sm:text-sm">
                                {note.is_completed ? 'Reopen' : reminderDirection(note) === 'receive' ? 'Mark received' : isMonthlyRepeat(note) ? 'Mark paid' : 'Mark complete'}
                              </Button>
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  </CardContent>
                </Card>
              );
  };

  return (
    <div className="mx-auto w-full max-w-6xl space-y-3 px-4 pb-8 pt-4 sm:px-6">
      <section className="relative overflow-hidden rounded-[24px] bg-gradient-to-br from-emerald-800 via-emerald-700 to-teal-800 p-4 text-white shadow-[0_16px_36px_-16px_rgba(4,120,87,0.55)] ring-1 ring-amber-300/30 dark:from-emerald-950 dark:via-emerald-900 dark:to-teal-950 dark:ring-emerald-400/25" aria-label="Reminder summary">
        <div aria-hidden className="pointer-events-none absolute -right-10 -top-14 h-40 w-40 rounded-full bg-amber-300/20 blur-2xl" />
        <div aria-hidden className="pointer-events-none absolute -bottom-16 -left-8 h-36 w-36 rounded-full bg-teal-300/20 blur-2xl" />
        <div className="relative flex items-center justify-between gap-3">
          <div className="min-w-0">
            <h1 className="text-xl font-bold tracking-tight sm:text-2xl">Reminders</h1>
            <p className="mt-0.5 truncate text-[13px] font-medium text-emerald-50/80">{monthLabel} · {heroFilterLabel}</p>
          </div>
          <Button data-tour="add-reminder" className="h-11 shrink-0 rounded-full bg-white px-4 font-bold text-emerald-800 shadow-sm hover:bg-emerald-50" onClick={() => setShowAddDialog(true)}>
            <Plus className="mr-1 h-4 w-4" /> Add
          </Button>
        </div>
        <div className="relative mt-3 grid grid-cols-2 gap-2">
          {([
            { label: activeFilter === 'completed' ? 'Paid' : 'To pay', summary: reminderMoney.toPay },
            { label: activeFilter === 'completed' ? 'Received' : 'To receive', summary: reminderMoney.toReceive },
          ] as const).map(({ label, summary }) => (
            <div key={label} className="rounded-2xl bg-white/10 px-3.5 py-3 shadow-inner ring-1 ring-white/20 backdrop-blur-sm">
              <p className="text-[11px] font-bold uppercase tracking-wider text-amber-200">{label}</p>
              <p className="mt-1 text-[24px] font-extrabold leading-none tabular-nums sm:text-[28px]">{currency(activeFilter === 'completed' ? summary.total : summary.nowAmount)}</p>
              <p className="mt-1.5 text-[11px] font-medium tabular-nums text-emerald-50/75">
                {activeFilter === 'completed'
                  ? `${summary.nowCount + summary.futureCount} completed`
                  : `${summary.overdueCount > 0 ? `Incl. overdue ${currency(summary.overdueAmount)} · ` : ''}Future ${currency(summary.futureAmount)}`}
              </p>
            </div>
          ))}
        </div>
      </section>

      {attentionNotes.length > 0 && (
        <button
          type="button"
          onClick={() => jumpToReminder(scrollTarget && reminderAttention(scrollTarget, todayKey) ? scrollTarget : attentionNotes[0])}
          className="flex min-h-11 w-full items-center gap-3 rounded-2xl border-2 border-rose-500/40 bg-rose-500/[0.06] px-4 py-3 text-left transition-colors hover:bg-rose-500/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-rose-600 text-white">
            <BellRing className="h-5 w-5" aria-hidden />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-bold text-foreground">
              {attentionNotes.length} reminder{attentionNotes.length === 1 ? '' : 's'} need{attentionNotes.length === 1 ? 's' : ''} attention
            </span>
            <span className="block truncate text-xs text-muted-foreground">
              {attentionNotes.slice(0, 3).map((note) => {
                const attention = reminderAttention(note, todayKey);
                return `${attention === 'overdue' ? (reminderDirection(note) === 'receive' ? 'Overdue to receive' : 'Overdue') : attention === 'due-today' ? 'Due now' : 'Due tomorrow'}: ${note.title}${Number(note.amount) > 0 ? ` · ${currency(note.amount)}` : ''}`;
              }).join('  ·  ')}
            </span>
          </span>
          <span className="shrink-0 text-xs font-bold text-rose-600 dark:text-rose-400">View</span>
        </button>
      )}

      <section className="space-y-4" aria-label="Your reminders">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="scrollbar-hide flex max-w-full snap-x gap-1 overflow-x-auto rounded-xl bg-muted/60 p-1" role="tablist" aria-label="Filter reminders">
            {filterOptions.map(({ id, label }) => (
              <button key={id} type="button" role="tab" aria-selected={activeFilter === id} onClick={() => setActiveFilter(id)} className={`min-h-11 shrink-0 snap-start rounded-lg px-3 py-2 text-xs font-semibold transition-colors sm:text-sm ${activeFilter === id ? 'bg-gradient-to-r from-emerald-700 to-teal-700 text-white shadow-sm ring-1 ring-amber-300/40' : 'text-muted-foreground hover:text-foreground'}`}>
                {label}<span className="ml-1.5 text-[10px] opacity-70">{id === 'all' ? displayNotes.length : id === 'upcoming' ? activeNotes.length - overdueNotes.length : id === 'overdue' ? overdueNotes.length : completedNotes.length + completedHistory.length}</span>
              </button>
            ))}
          </div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-[minmax(12rem,1fr)_10rem_12rem] lg:w-auto lg:min-w-[38rem]">
            <div className="relative col-span-2 sm:col-span-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input value={searchQuery} onChange={(event) => setSearchQuery(event.target.value)} placeholder="Search reminders" aria-label="Search reminders" className="h-12 pl-9 text-base" />
            </div>
            <Select value={selectedCategory} onValueChange={setSelectedCategory}>
              <SelectTrigger aria-label="Filter by category" className="h-12 text-base"><SelectValue placeholder="All categories" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All categories</SelectItem>
                {categories.map((category) => <SelectItem key={category} value={category}>{category}</SelectItem>)}
              </SelectContent>
            </Select>
            <Select value={dateFilter} onValueChange={(value) => setDateFilter(value as ReminderDateFilter)}>
              <SelectTrigger aria-label="Filter by due date" className="min-h-11"><SelectValue placeholder="All dates" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All dates</SelectItem>
                <SelectItem value="today">Due today</SelectItem>
                <SelectItem value="next7days">Next 7 days</SelectItem>
                <SelectItem value="thisMonth">This month</SelectItem>
                <SelectItem value="custom">Custom range</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>

        {dateFilter === 'custom' && (
          <div className="grid grid-cols-2 gap-3 rounded-xl border border-border/70 bg-card/70 p-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end sm:p-4">
            <div className="space-y-1.5">
              <label htmlFor="reminder-date-from" className="text-xs font-medium text-muted-foreground">From</label>
              <Input id="reminder-date-from" type="date" className="min-h-11" value={customDateFrom} onChange={(event) => setCustomDateFrom(event.target.value)} />
            </div>
            <div className="space-y-1.5">
              <label htmlFor="reminder-date-to" className="text-xs font-medium text-muted-foreground">To</label>
              <Input id="reminder-date-to" type="date" className="min-h-11" value={customDateTo} onChange={(event) => setCustomDateTo(event.target.value)} />
            </div>
            <Button type="button" variant="outline" className="col-span-2 min-h-11 sm:col-span-1" onClick={() => { setCustomDateFrom(''); setCustomDateTo(''); }}>
              Clear dates
            </Button>
            {customDateFrom && customDateTo && customDateFrom > customDateTo && (
              <p role="alert" className="col-span-2 text-xs text-destructive sm:col-span-3">The start date must be on or before the end date.</p>
            )}
          </div>
        )}

        {filteredNotes.length || visibleHistory.length ? (
          <div className="space-y-5">
            {attentionFiltered.length > 0 && (
              <div className="space-y-3">
                <h2 className="flex items-center gap-2 px-1 text-sm font-bold text-foreground">
                  <BellRing className="h-4 w-4 text-rose-600" aria-hidden />
                  Needs attention
                  <span className="rounded-full bg-rose-600 px-2 py-0.5 text-[11px] font-bold text-white">{attentionFiltered.length}</span>
                </h2>
                <div className="grid gap-3 sm:gap-4 xl:grid-cols-2">
                  {attentionFiltered.map(renderNoteCard)}
                </div>
              </div>
            )}
            {(otherFiltered.length > 0 || visibleHistory.length > 0) && (
              <div className="space-y-3">
                {attentionFiltered.length > 0 && (
                  <h2 className="px-1 text-sm font-bold text-muted-foreground">
                    {activeFilter === 'completed' ? 'Completed' : 'All other reminders'}
                  </h2>
                )}
                <div className="grid gap-3 sm:gap-4 xl:grid-cols-2">
                  {otherFiltered.map(renderNoteCard)}
                  {visibleHistory.map(renderHistoryCard)}
                </div>
              </div>
            )}
          </div>
        ) : (
          <Card className="border-dashed border-border/80 bg-muted/20 shadow-none">
            <CardContent className="flex min-h-64 flex-col items-center justify-center px-5 py-10 text-center">
              <span className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-primary/10 text-primary"><Bell className="h-7 w-7" /></span>
              <h2 className="font-semibold text-foreground">{displayNotes.length ? 'No reminders match these filters' : 'Nothing on your list yet'}</h2>
              <p className="mt-1 max-w-sm text-sm text-muted-foreground">{displayNotes.length ? 'Try another search or category, or switch the reminder status.' : 'Add a bill, renewal, or payment date and keep it visible here.'}</p>
              {!displayNotes.length && <Button onClick={() => setShowAddDialog(true)} className="mt-4 rounded-xl"><Plus className="mr-2 h-4 w-4" />Add your first reminder</Button>}
              {displayNotes.length > 0 && hasActiveFilters && <Button variant="outline" onClick={clearFilters} className="mt-4 min-h-11 rounded-xl">Clear filters</Button>}
            </CardContent>
          </Card>
        )}
      </section>

      <AIInsightsCard
        title="AI Reminder Tips"
        focus="notes"
        autoGenerate
        isDataLoading={loading}
        reminders={displayNotes}
      />

      <Dialog open={!!linkingNote} onOpenChange={(open) => !open && !linkingExpense && setLinkingNote(null)}>
        <DialogContent className="flex max-h-[calc(100dvh-2rem)] flex-col overflow-hidden p-0 sm:max-w-lg">
          <DialogHeader className="shrink-0 border-b border-border/70 px-5 py-4">
            <DialogTitle>Link a payment to {linkingNote?.title}</DialogTitle>
            <DialogDescription>Choose what you paid, then pick the entry.</DialogDescription>
          </DialogHeader>
          <div className="shrink-0 px-5 pt-4">
            <p className="mb-2 text-xs font-semibold text-muted-foreground">Link type</p>
            <div className="grid grid-cols-2 gap-2" role="group" aria-label="Link type">
              {linkTypeOptions.map((option) => (
                <button
                  key={option.id}
                  type="button"
                  aria-pressed={linkingType === option.id}
                  onClick={() => selectLinkType(option.id)}
                  className={`min-h-11 rounded-xl border px-2 text-sm font-semibold transition-colors ${linkingType === option.id ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-background text-foreground hover:bg-muted/60'}`}
                >
                  {option.label}
                </button>
              ))}
            </div>
            <p className="mt-2 text-xs text-muted-foreground">
              {linkTypeOptions.find((option) => option.id === linkingType)?.hint}
            </p>
          </div>
          <div className="relative shrink-0 px-5 pt-4">
            <Search className="pointer-events-none absolute left-8 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={expenseSearch}
              onChange={(event) => setExpenseSearch(event.target.value)}
              placeholder={linkingType === 'expense' ? 'Search category, payment method, notes, or date' : linkingType === 'investment' ? 'Search fund name, amount, or date' : 'Search name, notes, or date'}
              aria-label={`Search unlinked ${linkingType} transactions`}
              className="min-h-11 pl-9"
            />
          </div>
          <div className="min-h-0 flex-1 space-y-2 overflow-y-auto px-5 py-3">
            {linkingType === 'expense' ? (
              filteredExpenseCandidates.length ? filteredExpenseCandidates.map((expense) => (
                <button key={expense.id} type="button" aria-pressed={selectedExpenseId === expense.id} onClick={() => setSelectedExpenseId(expense.id)} className={`min-h-16 w-full rounded-xl border p-3 text-left transition-colors ${selectedExpenseId === expense.id ? 'border-primary bg-primary/5' : 'border-border/70 hover:bg-muted/60'}`}>
                  <div className="flex items-start justify-between gap-3"><div className="min-w-0">
                    <p className="truncate font-medium text-foreground">{expense.category}{expense.subcategory ? ` · ${expense.subcategory}` : ''}</p>
                    {expense.notes && <p className="mt-0.5 truncate text-sm text-muted-foreground">{expense.notes}</p>}
                    <p className="mt-1 text-xs text-muted-foreground">{formatDisplayDate(expense.date)} · {expense.paymentMode}</p>
                  </div><p className="shrink-0 font-semibold tabular-nums text-foreground">{currency(expense.amount)}</p></div>
                </button>
              )) : <p className="py-8 text-center text-sm text-muted-foreground">No unlinked expenses match this search.</p>
            ) : linkingType === 'savings' ? (
              filteredSavingsCandidates.length ? filteredSavingsCandidates.map((transaction) => (
                <button key={transaction.id} type="button" aria-pressed={selectedExpenseId === transaction.id} onClick={() => setSelectedExpenseId(transaction.id)} className={`min-h-16 w-full rounded-xl border p-3 text-left transition-colors ${selectedExpenseId === transaction.id ? 'border-primary bg-primary/5' : 'border-border/70 hover:bg-muted/60'}`}>
                  <div className="flex items-start justify-between gap-3"><div className="min-w-0">
                    <p className="truncate font-medium text-foreground">{financialData.savings.find((goal) => goal.id === transaction.savings_goal_id)?.name || 'Savings goal'}</p>
                    {transaction.notes && <p className="mt-0.5 truncate text-sm text-muted-foreground">{transaction.notes}</p>}
                    <p className="mt-1 text-xs text-muted-foreground">{formatDisplayDate(transaction.date)} · Savings deposit</p>
                  </div><p className="shrink-0 font-semibold tabular-nums text-foreground">{currency(transaction.amount)}</p></div>
                </button>
              )) : <p className="py-8 text-center text-sm text-muted-foreground">No unlinked savings deposits match this search.</p>
            ) : linkingType === 'investment' ? (
              filteredInvestmentCandidates.length ? filteredInvestmentCandidates.map((transaction) => {
                const linkedToThis = transaction.linked_note_id === linkingNote?.id;
                const linkedElsewhere = Boolean(transaction.linked_note_id) && !linkedToThis;
                const linkedTitle = linkedElsewhere ? notes.find((note) => note.id === transaction.linked_note_id)?.title : '';
                return (
                <button key={transaction.id} type="button" disabled={linkedElsewhere} aria-pressed={selectedExpenseId === transaction.id} onClick={() => setSelectedExpenseId(transaction.id)} className={`min-h-16 w-full rounded-xl border p-3 text-left transition-colors ${linkedElsewhere ? 'cursor-not-allowed border-border/50 opacity-60' : selectedExpenseId === transaction.id ? 'border-primary bg-primary/5' : 'border-border/70 hover:bg-muted/60'}`}>
                  <div className="flex items-start justify-between gap-3"><div className="min-w-0">
                    <p className="truncate font-medium text-foreground">{financialData.investments.find((investment) => investment.id === transaction.investment_id)?.name || 'Investment'}</p>
                    <p className="mt-1 text-xs text-muted-foreground">{formatDisplayDate(transaction.date)} · {contributionSource(transaction.notes)}</p>
                    {linkedToThis && <p className="mt-1 text-xs font-semibold text-primary">Linked to this reminder · in history</p>}
                    {linkedElsewhere && <p className="mt-1 text-xs font-semibold text-muted-foreground">Linked to {linkedTitle || 'another reminder'}</p>}
                  </div><p className="shrink-0 font-semibold tabular-nums text-foreground">{currency(transaction.amount)}</p></div>
                </button>
                );
              }) : <p className="py-8 text-center text-sm text-muted-foreground">No SIP / monthly payments match. Add the month in Investments first.</p>
            ) : (
              filteredInvestmentHoldingCandidates.length ? filteredInvestmentHoldingCandidates.map((investment) => (
                <button key={investment.id} type="button" aria-pressed={selectedExpenseId === investment.id} onClick={() => setSelectedExpenseId(investment.id)} className={`min-h-16 w-full rounded-xl border p-3 text-left transition-colors ${selectedExpenseId === investment.id ? 'border-primary bg-primary/5' : 'border-border/70 hover:bg-muted/60'}`}>
                  <div className="flex items-start justify-between gap-3"><div className="min-w-0">
                    <p className="truncate font-medium text-foreground">{investment.name}</p>
                    {investment.notes && <p className="mt-0.5 truncate text-sm text-muted-foreground">{investment.notes}</p>}
                    <p className="mt-1 text-xs text-muted-foreground">{investment.type} - {formatDisplayDate(investment.date)}</p>
                  </div><p className="shrink-0 font-semibold tabular-nums text-foreground">{currency(investment.current || investment.invested)}</p></div>
                </button>
              )) : <p className="py-8 text-center text-sm text-muted-foreground">No funds match this search.</p>
            )}
          </div>
          <DialogFooter className="shrink-0 border-t border-border/70 px-4 py-3 sm:px-5">
            <Button variant="outline" className="min-h-11 flex-1" onClick={() => setLinkingNote(null)} disabled={linkingExpense}>Cancel</Button>
            <Button className="min-h-11 flex-1" onClick={handleLinkSelectedExpense} disabled={linkingExpense} aria-busy={linkingExpense}>
              {linkingExpense ? 'Linking...' : `Link ${linkingType === 'expense' ? 'expense' : linkingType === 'savings' ? 'savings deposit' : linkingType === 'investment-holding' ? 'fund' : 'SIP payment'}`}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={showAddDialog} onOpenChange={setShowAddDialog}>
        <DialogContent className="flex max-h-[calc(100dvh-2rem)] flex-col overflow-hidden p-0 sm:max-w-lg">
          <DialogHeader className="shrink-0 border-b border-border/70 px-5 py-4"><DialogTitle>Add reminder</DialogTitle></DialogHeader>
          <NoteForm onSubmit={handleAddNote} onCancel={() => setShowAddDialog(false)} />
        </DialogContent>
      </Dialog>

      <Dialog open={!!editingNote} onOpenChange={(open) => !open && setEditingNote(null)}>
        <DialogContent className="flex max-h-[calc(100dvh-2rem)] flex-col overflow-hidden p-0 sm:max-w-lg">
          <DialogHeader className="shrink-0 border-b border-border/70 px-5 py-4"><DialogTitle>Edit reminder</DialogTitle></DialogHeader>
          <NoteForm onSubmit={handleUpdateNote} onCancel={() => setEditingNote(null)} initialData={editingNote} />
        </DialogContent>
      </Dialog>

      <Dialog open={!!pendingManualDuplicate} onOpenChange={(open) => !open && setPendingManualDuplicate(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Already covered by Auto recurring</DialogTitle>
            <DialogDescription>
              {pendingManualDuplicate ? <>“{pendingManualDuplicate.auto.title}” · {currency(pendingManualDuplicate.auto.amount)} · due {formatDisplayDate(pendingManualDuplicate.auto.due_date)} already auto-adds from Recurring. Adding this Manual reminder would show the same bill twice.</> : null}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="flex-col gap-2 sm:flex-col sm:space-x-0">
            <Button className="h-11 w-full" onClick={() => {
              setPendingManualDuplicate(null);
              setShowAddDialog(false);
              toast.success('Merged into one card', { description: 'The Auto recurring reminder already covers this bill.' });
            }}>Merge — keep one card</Button>
            <Button variant="outline" className="h-11 w-full" onClick={async () => {
              const pending = pendingManualDuplicate;
              setPendingManualDuplicate(null);
              if (pending) await saveManualNote({ ...pending.data, recurring_keep_both: true });
            }}>Keep both reminders</Button>
            <Button variant="ghost" className="h-11 w-full" onClick={() => setPendingManualDuplicate(null)}>Cancel</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!deleteAutoNote} onOpenChange={(open) => !open && !deletingAuto && setDeleteAutoNote(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Delete this recurring expense?</DialogTitle>
            <DialogDescription>
              {deleteAutoNote ? <>“{deleteAutoNote.title}” · {currency(deleteAutoNote.amount)} · due {formatDisplayDate(deleteAutoNote.due_date)}. Expenses already added stay.</> : null}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="flex-col gap-2 sm:flex-col sm:space-x-0">
            <Button variant="outline" className="h-11 w-full" disabled={deletingAuto} onClick={() => handleDeleteAutoRecurring(true)}>
              {deletingAuto ? 'Deleting…' : 'Delete recurring, keep Manual reminder'}
            </Button>
            <Button variant="destructive" className="h-11 w-full" disabled={deletingAuto} onClick={() => handleDeleteAutoRecurring(false)}>
              {deletingAuto ? 'Deleting…' : 'Delete recurring + reminder'}
            </Button>
            <Button variant="ghost" className="h-11 w-full" disabled={deletingAuto} onClick={() => setDeleteAutoNote(null)}>Cancel</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!closeAutoNote} onOpenChange={(open) => !open && !closingAuto && setCloseAutoNote(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Close this month?</DialogTitle>
            <DialogDescription>
              {closeAutoNote ? <>“{closeAutoNote.title}” · {currency(closeAutoNote.amount)} · due {formatDisplayDate(closeAutoNote.due_date)}. </> : null}
              This skips only this one date — no expense will auto-add for it. The recurring expense continues from its next date. Use this only if you already paid it another way or do not want this month added. Closed by mistake? Undo is on the next message and Bring back stays on the card.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="flex-col gap-2 sm:flex-col sm:space-x-0">
            <Button className="h-11 w-full" disabled={closingAuto} aria-busy={closingAuto} onClick={handleCloseAutoThisMonth}>
              {closingAuto ? 'Closing…' : 'Close this month — skip this date'}
            </Button>
            <Button variant="outline" className="h-11 w-full" disabled={closingAuto} onClick={() => {
              const ruleId = closeAutoNote?.recurring_rule_id;
              setCloseAutoNote(null);
              requestOpenRecurring(ruleId || null);
            }}>View recurring instead</Button>
            <Button variant="ghost" className="h-11 w-full" disabled={closingAuto} onClick={() => setCloseAutoNote(null)}>Keep it</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!reopeningNote} onOpenChange={(open) => !open && !reopening && setReopeningNote(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Reopen this reminder?</DialogTitle>
            <DialogDescription>
              {reopeningNote ? <>“{reopeningNote.title}” · {currency(reopeningNote.amount)} · due {formatDisplayDate(reopeningNote.due_date)}. </> : null}
              {linkedExpenses.length || linkedSavingsTransactions.length || linkedInvestmentTransactions.length || linkedInvestmentEntries.length
                ? 'Reopening clears expense, savings and fund links. Linked SIP payments stay as monthly history.'
                : 'This reminder has no linked transactions. Reopening it will make it available to link again.'}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" className="h-11 flex-1" onClick={() => setReopeningNote(null)} disabled={reopening}>Cancel</Button>
            <Button className="h-11 flex-1" onClick={confirmReopenReminder} disabled={reopening} aria-busy={reopening}>
              {reopening ? 'Reopening...' : 'Reopen and unlink'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
};
