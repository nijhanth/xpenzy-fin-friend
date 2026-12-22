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
}

export const AccountPicker = ({ accounts, value, onChange, id, label = 'Account (optional)', compact = false, showWhenEmpty = false }: AccountPickerProps) => {
  if (accounts.length === 0) {
    if (!showWhenEmpty) return null;
    return (
      <div className="space-y-2">
        <label htmlFor={id} className="text-sm font-medium leading-none">{label}</label>
        <select id={id} disabled value="none" className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm text-muted-foreground">
          <option value="none">No account yet — add one in Settings → Accounts</option>
        </select>
      </div>
    );
  }

  const availableAccounts = accounts.filter(account => account.isActive || account.id === value);
  return (
    <div className={cn('space-y-2', compact && 'space-y-1')}>
      <label htmlFor={id} className={cn('font-medium leading-none', compact ? 'text-xs' : 'text-sm')}>{label}</label>
      <select
        id={id}
        value={value || 'none'}
        onChange={event => onChange(event.target.value === 'none' ? null : event.target.value)}
        className={cn('flex w-full rounded-md border border-input bg-background ring-offset-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring', compact ? 'h-9 px-2.5 text-sm' : 'h-10 px-3 py-2 text-sm')}
      >
        <option value="none">Not specified</option>
        {availableAccounts.map(account => (
          <option key={account.id} value={account.id}>
            {account.name} · {account.bankName}{account.lastFour ? ` · ••${account.lastFour}` : ''}{account.isDefault ? ' (default)' : ''}{!account.isActive ? ' (archived)' : ''}
          </option>
        ))}
      </select>
    </div>
  );
};
