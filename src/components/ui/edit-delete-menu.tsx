import React from 'react';
import { MoreVertical, Edit, Trash2, Eye, ArrowRightLeft, Loader2 } from 'lucide-react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Button } from '@/components/ui/button';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';

interface EditDeleteMenuProps {
  onEdit: () => void;
  onView?: () => void;
  onMoveCategory?: () => void;
  onDelete: () => void | Promise<void>;
  itemName?: string;
  deleteTitle?: string;
  deleteDescription?: string;
  canEdit?: boolean;
  canDelete?: boolean;
  /** Render menu anchored to this trigger/card instead of a portal. */
  anchored?: boolean;
}

export const EditDeleteMenu: React.FC<EditDeleteMenuProps> = ({
  onEdit,
  onView,
  onMoveCategory,
  onDelete,
  itemName = 'item',
  deleteTitle = 'Delete Item',
  deleteDescription = 'Are you sure you want to delete this item? This action cannot be undone.',
  canEdit = true,
  canDelete = true,
  anchored = false,
}) => {
  const [showDeleteDialog, setShowDeleteDialog] = React.useState(false);
  const [deleting, setDeleting] = React.useState(false);
  const [anchoredOpen, setAnchoredOpen] = React.useState(false);
  const anchoredRef = React.useRef<HTMLSpanElement>(null);
  React.useEffect(() => {
    if (!anchoredOpen) return;
    const close = (event: MouseEvent) => { if (!anchoredRef.current?.contains(event.target as Node)) setAnchoredOpen(false); };
    const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') setAnchoredOpen(false); };
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', escape);
    return () => { document.removeEventListener('mousedown', close); document.removeEventListener('keydown', escape); };
  }, [anchoredOpen]);
  const deletingRef = React.useRef(false);

  const handleDelete = async (event: React.MouseEvent) => {
    // Keep the dialog open while the delete runs so the pending state is
    // visible and a second tap cannot delete twice.
    event.preventDefault();
    if (deletingRef.current) return;
    deletingRef.current = true;
    setDeleting(true);
    try {
      await onDelete();
      setShowDeleteDialog(false);
    } catch {
      // The caller shows the error; stay open so the user can retry/cancel.
    } finally {
      deletingRef.current = false;
      setDeleting(false);
    }
  };

  return (
    <>
      {anchored ? (
        <span ref={anchoredRef} className="relative z-50 inline-flex shrink-0">
          <Button type="button" variant="ghost" size="icon" className="h-11 w-11" aria-label={`View, edit or delete ${itemName}`} aria-expanded={anchoredOpen} onClick={() => setAnchoredOpen((v) => !v)}>
            <MoreVertical className="w-4 h-4" />
          </Button>
          {anchoredOpen && (
            <span role="menu" className="absolute right-0 top-11 z-50 block w-48 overflow-hidden rounded-md border bg-popover p-1 text-popover-foreground shadow-lg">
              {onView && <button type="button" role="menuitem" className="flex min-h-11 w-full items-center rounded-sm px-2 text-left text-sm hover:bg-accent" onClick={() => { setAnchoredOpen(false); onView(); }}><Eye className="w-4 h-4 mr-2" />View details</button>}
              {onMoveCategory && <button type="button" role="menuitem" className="flex min-h-11 w-full items-center rounded-sm px-2 text-left text-sm hover:bg-accent" onClick={() => { setAnchoredOpen(false); onMoveCategory(); }}><ArrowRightLeft className="w-4 h-4 mr-2" />Move category</button>}
              {canEdit && <button type="button" role="menuitem" className="flex min-h-11 w-full items-center rounded-sm px-2 text-left text-sm hover:bg-accent" onClick={() => { setAnchoredOpen(false); onEdit(); }}><Edit className="w-4 h-4 mr-2" />Edit</button>}
              {canDelete && <button type="button" role="menuitem" className="flex min-h-11 w-full items-center rounded-sm px-2 text-left text-sm text-destructive hover:bg-accent" onClick={() => { setAnchoredOpen(false); setShowDeleteDialog(true); }}><Trash2 className="w-4 h-4 mr-2" />Delete</button>}
            </span>
          )}
        </span>
      ) : (
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon" className="h-11 w-11" aria-label={`View, edit or delete ${itemName}`}>
            <MoreVertical className="w-4 h-4" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-48">
          {onView && <DropdownMenuItem onClick={onView} className="min-h-11 cursor-pointer">
            <Eye className="w-4 h-4 mr-2" />
            View details
          </DropdownMenuItem>}
          {onMoveCategory && <DropdownMenuItem onClick={onMoveCategory} className="min-h-11 cursor-pointer">
            <ArrowRightLeft className="w-4 h-4 mr-2" />
            Move category
          </DropdownMenuItem>}
          {canEdit && <DropdownMenuItem onClick={onEdit} className="min-h-11 cursor-pointer">
            <Edit className="w-4 h-4 mr-2" />
            Edit
          </DropdownMenuItem>}
          {canDelete && <DropdownMenuItem
            onClick={() => setShowDeleteDialog(true)}
            className="min-h-11 cursor-pointer text-destructive focus:text-destructive"
          >
            <Trash2 className="w-4 h-4 mr-2" />
            Delete
          </DropdownMenuItem>}
        </DropdownMenuContent>
      </DropdownMenu>
      )}

      <AlertDialog open={showDeleteDialog} onOpenChange={(open) => { if (!deletingRef.current) setShowDeleteDialog(open); }}>
        <AlertDialogContent className="max-w-sm rounded-3xl">
          <AlertDialogHeader>
            <AlertDialogTitle>{deleteTitle}</AlertDialogTitle>
            <AlertDialogDescription>
              {deleteDescription}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="flex-row gap-2 sm:space-x-0">
            <AlertDialogCancel className="mt-0 h-11 flex-1" disabled={deleting}>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={handleDelete} disabled={deleting} aria-busy={deleting} className="h-11 flex-1 bg-destructive text-destructive-foreground hover:bg-destructive/90">
              {deleting ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden />Deleting…</> : 'Delete'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
};
