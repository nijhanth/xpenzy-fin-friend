import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { legalPages, LEGAL_CONTACT_EMAIL, LEGAL_LAST_UPDATED, type LegalPageType } from '@/pages/Legal';

export type { LegalPageType };

export function LegalDialog({
  type,
  onClose,
}: {
  type: LegalPageType | null;
  onClose: () => void;
}) {
  const page = type ? legalPages[type] : null;
  return (
    <Dialog open={!!type} onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="flex max-h-[90dvh] w-[calc(100vw-2rem)] max-w-2xl flex-col p-0">
        {page && (
          <>
            <DialogHeader className="border-b border-border px-5 pb-3 pt-5 text-left">
              <DialogTitle>{page.title}</DialogTitle>
              <DialogDescription>Last updated: {LEGAL_LAST_UPDATED}</DialogDescription>
            </DialogHeader>
            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-4">
              <p className="leading-relaxed text-muted-foreground">{page.intro}</p>
              <div className="mt-6 space-y-7">
                {page.sections.map((section) => (
                  <section key={section.title}>
                    <h3 className="font-semibold text-foreground">{section.title}</h3>
                    {section.paragraphs?.map((paragraph) => (
                      <p key={paragraph} className="mt-2 text-sm leading-relaxed text-muted-foreground">{paragraph}</p>
                    ))}
                    {section.bullets && (
                      <ul className="mt-2 list-disc space-y-1.5 pl-5 text-sm leading-relaxed text-muted-foreground">
                        {section.bullets.map((bullet) => <li key={bullet}>{bullet}</li>)}
                      </ul>
                    )}
                  </section>
                ))}
              </div>
              <p className="mt-8 text-sm text-muted-foreground">
                Questions? Contact Xpenzy at{' '}
                <a className="font-medium text-primary hover:underline" href={`mailto:${LEGAL_CONTACT_EMAIL}`}>
                  {LEGAL_CONTACT_EMAIL}
                </a>
                .
              </p>
            </div>
            <div className="border-t border-border px-5 py-3">
              <Button type="button" className="h-11 w-full" onClick={onClose}>Close</Button>
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
