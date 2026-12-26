import { FinancialAccount } from '@/types/financial';
import { cn } from '@/lib/utils';

interface AccountPickerProps {
  accounts: FinancialAccount[];
  value?: string | null;
  onChange: (value: string | null) => void;
  id: string;
  label?: string;
  compact?: boolean;
  showWhenEmpty?: boolean;
  required?: boolean;
  /** Entry date: before account opening = old history note. */
  entryDate?: string;
}

export const AccountPicker = ({ accounts: accountsProp, value, onChange, id, label, compact = false, showWhenEmpty = false, required = false, entryDate }: AccountPickerProps) => {
  // Old cached data can contain partial account rows; never let one bad
  // row crash the whole add form.
  const accounts = (Array.isArray(accountsProp) ? accountsProp : [])
    .filter(account => account && typeof account.id === 'string' && account.id.length > 0);
  const shownLabel = label || (required ? 'Account (required)' : 'Account (optional)');
  if (accounts.length === 0) {
    if (!showWhenEmpty) return null;
    return (
      <div className="min-w-0 max-w-full space-y-2">
        <label htmlFor={id} className="text-sm font-medium leading-none">{shownLabel}</label>
        <select id={id} disabled value="none" className="box-border block h-10 w-full min-w-0 max-w-full truncate rounded-md border border-input bg-background px-3 py-2 text-sm text-muted-foreground">
          <option value="none">No account yet — add one in Settings → Accounts</option>
        </select>
      </div>
    );
  }
  const selected = accounts.find(account => account.id === value);
  const oldHistory = Boolean(entryDate && selected?.openingBalanceDate && entryDate < selected.openingBalanceDate);

  const availableAccounts = accounts.filter(account => account.isActive || account.id === value);
  return (
    <div className={cn('min-w-0 max-w-full space-y-2', compact && 'space-y-1')}>
      <label htmlFor={id} className={cn('font-medium leading-none', compact ? 'text-xs' : 'text-sm')}>{shownLabel}</label>
      <select
        id={id}
        value={value || 'none'}
        aria-required={required}
        onChange={event => onChange(event.target.value === 'none' ? null : event.target.value)}
        className={cn('box-border block w-full min-w-0 max-w-full truncate rounded-md border border-input bg-background ring-offset-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring', compact ? 'h-9 px-2.5 text-sm' : 'h-10 px-3 py-2 text-sm')}
      >
        <option value="none">{required ? 'Select account' : 'Not specified'}</option>
        {availableAccounts.map(account => (
          <option key={account.id} value={account.id}>
            {account.name || 'Account'}{account.bankName ? ` · ${account.bankName}` : ''}{account.lastFour ? ` · ••${account.lastFour}` : ''}{account.isDefault ? ' (default)' : ''}{!account.isActive ? ' (archived)' : ''}
          </option>
        ))}
      </select>
      {oldHistory && (
        <p className="text-xs text-muted-foreground">Old history: this date is before {selected?.name} opening balance ({selected?.openingBalanceDate}), so bank balance will not change.</p>
      )}
    </div>
  );
};
