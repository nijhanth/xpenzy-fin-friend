import React from 'react';
import { MoreVertical, Edit, Trash2, Eye, ArrowRightLeft } from 'lucide-react';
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
  onDelete: () => void;
  itemName?: string;
  deleteTitle?: string;
  deleteDescription?: string;
  canEdit?: boolean;
  canDelete?: boolean;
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
}) => {
  const [showDeleteDialog, setShowDeleteDialog] = React.useState(false);

  const handleDelete = () => {
    onDelete();
    setShowDeleteDialog(false);
  };

  return (
    <>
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

      <AlertDialog open={showDeleteDialog} onOpenChange={setShowDeleteDialog}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{deleteTitle}</AlertDialogTitle>
            <AlertDialogDescription>
              {deleteDescription}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={handleDelete} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
};
