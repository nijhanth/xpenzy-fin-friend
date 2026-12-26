import { useEffect, useState } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { CURRENT_WHATS_NEW } from '@/lib/whatsNew';
import type { useAppUpdate } from '@/hooks/useAppUpdate';

const SEEN_KEY = 'xpenzy-update-popup-seen-version';
const cmp = (a: string, b: string) => {
  const pa = a.split('.').map(Number), pb = b.split('.').map(Number);
  for (let i = 0; i < 3; i++) { if ((pa[i]||0) !== (pb[i]||0)) return (pa[i]||0) - (pb[i]||0); }
  return 0;
};

export const AppUpdatePopup = ({ appUpdate }: { appUpdate: ReturnType<typeof useAppUpdate> }) => {
  const [open, setOpen] = useState(false);
  const notes = appUpdate.whatsNew;
  useEffect(() => {
    if (!notes?.version) return;
    const seen = localStorage.getItem(SEEN_KEY);
    // Show once per new version: server notes newer than seen, or
    // bundled notes newer than seen (just updated), or SW waiting.
    const isNew = !seen ? cmp(notes.version, '1.0.0') > 0
      : cmp(notes.version, seen) > 0;
    const relevant = cmp(notes.version, CURRENT_WHATS_NEW.version) >= 0 || appUpdate.status === 'available';
    if (isNew && relevant) {
      const t = setTimeout(() => setOpen(true), 1200);
      return () => clearTimeout(t);
    }
  }, [notes?.version, appUpdate.status]);
  const close = () => { localStorage.setItem(SEEN_KEY, notes.version); setOpen(false); };
  const refresh = () => {
    localStorage.setItem(SEEN_KEY, notes.version);
    if (appUpdate.status === 'available') appUpdate.applyUpdate();
    else window.location.reload();
  };
  if (!open) return null;
  return (
    <Dialog open={open} onOpenChange={(v) => { if (!v) close(); }}>
      <DialogContent className="max-w-sm rounded-3xl">
        <DialogHeader>
          <DialogTitle>🎉 Update v{notes.version}</DialogTitle>
          <DialogDescription>{notes.title} · {notes.date}</DialogDescription>
        </DialogHeader>
        <ul className="space-y-2 text-sm">
          {notes.items.slice(0, 5).map((i) => <li key={i}>✅ {i}</li>)}
        </ul>
        <div className="flex gap-2 pt-2">
          <Button variant="outline" className="flex-1" onClick={close}>Later</Button>
          <Button className="flex-1" onClick={refresh}>Refresh &amp; update</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
};
