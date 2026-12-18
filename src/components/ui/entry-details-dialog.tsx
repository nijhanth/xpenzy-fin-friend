import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';

export interface EntryDetailRow {
  label: string;
  value: string;
}

export function EntryDetailsDialog({
  title,
  amount,
  rows,
  onClose,
  onEdit,
}: {
  title: string | null;
  amount?: string;
  rows: EntryDetailRow[];
  onClose: () => void;
  onEdit?: () => void;
}) {
  return (
    <Dialog open={!!title} onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="max-h-[90dvh] w-[calc(100vw-2rem)] max-w-md overflow-y-auto">
        {title && (
          <>
            <DialogHeader className="text-left">
              <DialogTitle className="break-words pr-6">{title}</DialogTitle>
              {amount && <DialogDescription className="text-2xl font-bold tabular-nums text-foreground">{amount}</DialogDescription>}
            </DialogHeader>
            <dl className="divide-y divide-border/70">
              {rows.map((row) => (
                <div key={row.label} className="grid grid-cols-[7rem_minmax(0,1fr)] gap-3 py-2.5 text-sm">
                  <dt className="text-muted-foreground">{row.label}</dt>
                  <dd className="break-words font-medium text-foreground">{row.value || '—'}</dd>
                </div>
              ))}
            </dl>
            <div className="flex gap-2">
              {onEdit && (
                <Button type="button" variant="outline" className="h-11 flex-1" onClick={onEdit}>Edit</Button>
              )}
              <Button type="button" className="h-11 flex-1" onClick={onClose}>Close</Button>
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
