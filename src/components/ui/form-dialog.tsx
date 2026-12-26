import * as React from "react"
import { Loader2, X } from "lucide-react"

import { cn } from "@/lib/utils"
import { ensureFieldVisible } from "@/lib/keyboardVisibility"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog"
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog"

/**
 * FormDialog — the shared shell for every add/edit form in Xpenzy.
 *
 * Layout (always, on every screen size):
 *   pinned header  — title (+ optional description) and a 44px X button
 *   scrolling body — the form fields (children); only this part scrolls
 *   pinned footer  — Cancel / Save, padded for the phone safe-area
 *
 * Behaviour built in, so individual forms don't re-implement it:
 *   - Keyboard-aware: the dialog re-centres inside the *visual* viewport
 *     while the on-screen keyboard is open, so header and footer stay
 *     visible, and the focused field is scrolled into view.
 *   - `saving` blocks every close path (X, Cancel, Escape, overlay tap)
 *     and disables both buttons. If `onSubmit`/`onSave` returns a promise,
 *     the saving state is also tracked internally until it settles, which
 *     prevents double-tap duplicate saves.
 *   - `dirty` asks "Discard changes?" before closing via X / Cancel /
 *     Escape (set `confirmDiscard={false}` to close silently).
 *   - Overlay taps do not close the dialog by default (forms hold typed
 *     input); opt in with `closeOnOverlayClick`.
 *
 * Migration example (react-hook-form):
 *   <FormDialog
 *     open={open}
 *     onClose={onClose}
 *     title={isEditing ? "Edit Expense" : "Add Expense"}
 *     onSubmit={form.handleSubmit(onSubmit)}
 *     saveLabel={isEditing ? "Update Expense" : "Add Expense"}
 *     saving={form.formState.isSubmitting}
 *     dirty={form.formState.isDirty}
 *   >
 *     ...fields (no DialogHeader / DialogFooter / scroll wrapper needed)...
 *   </FormDialog>
 *
 * Notes for migration:
 *   - Pass exactly one of `onOpenChange` / `onClose`.
 *   - `onSubmit` is preventDefault-ed for you; `form.handleSubmit(...)`
 *     handlers work as-is. Without `onSubmit`, use `onSave` (button click).
 *   - Custom `footer` buttons inside a form need type="button" unless
 *     they should submit.
 *   - `open` is controlled, like the existing forms.
 */

export interface FormDialogProps {
  open: boolean
  /** Called with `false` when the dialog asks to close. Pass this OR onClose. */
  onOpenChange?: (open: boolean) => void
  /** Convenience close callback matching the existing forms' `onClose` prop. */
  onClose?: () => void
  title: React.ReactNode
  description?: React.ReactNode
  children: React.ReactNode
  /** Submit handler; body + footer are wrapped in a <form>. May be async. */
  onSubmit?: (event: React.FormEvent<HTMLFormElement>) => void | Promise<unknown>
  /** Save-button click handler when there is no <form> submit. May be async. */
  onSave?: () => void | Promise<unknown>
  saveLabel?: React.ReactNode
  savingLabel?: React.ReactNode
  cancelLabel?: React.ReactNode
  /** While true: spinner on Save, both buttons disabled, closing blocked. */
  saving?: boolean
  saveDisabled?: boolean
  /** Unsaved changes exist — closing asks for discard confirmation. */
  dirty?: boolean
  confirmDiscard?: boolean
  discardTitle?: React.ReactNode
  discardDescription?: React.ReactNode
  discardConfirmLabel?: React.ReactNode
  discardKeepLabel?: React.ReactNode
  /** Called after the user confirms discarding (before the dialog closes). */
  onDiscard?: () => void
  closeOnOverlayClick?: boolean
  showCloseButton?: boolean
  hideCancel?: boolean
  /** Defaults to true when onSubmit/onSave is given, false otherwise. */
  showSave?: boolean
  hideFooter?: boolean
  /** Replaces the Cancel/Save buttons (still pinned + safe-area padded). */
  footer?: React.ReactNode
  /** Extra action pinned to the left of Cancel/Save (e.g. Delete). */
  footerStart?: React.ReactNode
  /** Extra action in the header, before the X button. */
  headerActions?: React.ReactNode
  size?: "sm" | "md" | "lg" | "xl"
  noValidate?: boolean
  className?: string
  bodyClassName?: string
  headerClassName?: string
  footerClassName?: string
  saveClassName?: string
  cancelClassName?: string
}

const SIZE_CLASSES: Record<NonNullable<FormDialogProps["size"]>, string> = {
  sm: "sm:max-w-[400px]",
  md: "sm:max-w-[480px]",
  lg: "sm:max-w-2xl",
  xl: "sm:max-w-4xl",
}

/** Visible viewport (shrinks when the on-screen keyboard opens on phones). */
function useVisualViewport(active: boolean) {
  const [viewport, setViewport] = React.useState<{
    height: number
    offsetTop: number
  } | null>(null)

  React.useEffect(() => {
    if (!active) return
    const vv = window.visualViewport
    const update = () => {
      setViewport(
        vv
          ? { height: vv.height, offsetTop: vv.offsetTop }
          : { height: window.innerHeight, offsetTop: 0 },
      )
    }
    update()
    vv?.addEventListener("resize", update)
    vv?.addEventListener("scroll", update)
    window.addEventListener("resize", update)
    window.addEventListener("orientationchange", update)
    return () => {
      vv?.removeEventListener("resize", update)
      vv?.removeEventListener("scroll", update)
      window.removeEventListener("resize", update)
      window.removeEventListener("orientationchange", update)
    }
  }, [active])

  return viewport
}

export function FormDialog({
  open,
  onOpenChange,
  onClose,
  title,
  description,
  children,
  onSubmit,
  onSave,
  saveLabel = "Save",
  savingLabel = "Saving…",
  cancelLabel = "Cancel",
  saving: savingProp = false,
  saveDisabled = false,
  dirty = false,
  confirmDiscard = true,
  discardTitle = "Discard changes?",
  discardDescription = "You have unsaved changes. If you close now, they will be lost.",
  discardConfirmLabel = "Discard",
  discardKeepLabel = "Keep editing",
  onDiscard,
  closeOnOverlayClick = false,
  showCloseButton = true,
  hideCancel = false,
  showSave,
  hideFooter = false,
  footer,
  footerStart,
  headerActions,
  size = "md",
  noValidate,
  className,
  bodyClassName,
  headerClassName,
  footerClassName,
  saveClassName,
  cancelClassName,
}: FormDialogProps) {
  const [discardOpen, setDiscardOpen] = React.useState(false)
  const [internalSaving, setInternalSaving] = React.useState(false)
  const saving = savingProp || internalSaving
  const viewport = useVisualViewport(open)
  const focusTimer = React.useRef<number | undefined>(undefined)

  React.useEffect(() => {
    if (!open) setDiscardOpen(false)
  }, [open])

  React.useEffect(() => () => window.clearTimeout(focusTimer.current), [])

  const closeNow = React.useCallback(() => {
    onOpenChange?.(false)
    onClose?.()
  }, [onOpenChange, onClose])

  /** Single gate for X / Cancel / Escape / overlay close requests. */
  const requestClose = React.useCallback(() => {
    if (saving) return
    if (dirty && confirmDiscard) {
      setDiscardOpen(true)
      return
    }
    closeNow()
  }, [saving, dirty, confirmDiscard, closeNow])

  const runSave = React.useCallback(
    async (action: () => void | Promise<unknown>) => {
      if (saving) return
      const result = action()
      if (result instanceof Promise) {
        setInternalSaving(true)
        try {
          await result
        } catch {
          // The form's own handler surfaces errors (toast etc.); the dialog
          // only needs to release the saving lock.
        } finally {
          setInternalSaving(false)
        }
      }
    },
    [saving],
  )

  const handleSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!onSubmit) return
    void runSave(() => onSubmit(event))
  }

  const handleSaveClick = () => {
    if (!onSave) return
    void runSave(onSave)
  }

  // Keep the focused field visible above the keyboard.
  const handleBodyFocus = (event: React.FocusEvent<HTMLDivElement>) => {
    const target = event.target as HTMLElement
    if (
      !target.matches("input, textarea, select, [contenteditable='true']")
    ) {
      return
    }
    if (!window.matchMedia?.("(pointer: coarse)").matches) return
    window.clearTimeout(focusTimer.current)
    // Smallest move only, inside the visual viewport (the global
    // installer in App does the same for non-FormDialog fields).
    focusTimer.current = window.setTimeout(() => ensureFieldVisible(target), 320)
  }

  const saveVisible = showSave ?? Boolean(onSubmit || onSave)

  const body = (
    <div
      onFocusCapture={handleBodyFocus}
      className={cn(
        "min-h-0 w-full min-w-0 flex-1 overflow-x-hidden overflow-y-auto overscroll-contain px-5 py-4 [touch-action:pan-y]",
        bodyClassName,
      )}
    >
      {children}
    </div>
  )

  const footerBar = !hideFooter && (
    <div
      className={cn(
        "flex w-full min-w-0 shrink-0 flex-wrap items-center gap-3 border-t border-border/70 bg-background px-4 pt-3",
        "pb-[max(0.75rem,env(safe-area-inset-bottom))]",
        footerClassName,
      )}
    >
      {footer ?? (
        <>
          {footerStart}
          {!hideCancel && (
            <Button
              type="button"
              variant="outline"
              onClick={requestClose}
              disabled={saving}
              className={cn(
                "h-11 min-w-0 flex-1 rounded-xl px-3 text-[15px] font-medium sm:flex-none sm:px-6",
                cancelClassName,
              )}
            >
              {cancelLabel}
            </Button>
          )}
          {saveVisible && (
            <Button
              type={onSubmit ? "submit" : "button"}
              onClick={onSubmit ? undefined : handleSaveClick}
              disabled={saving || saveDisabled}
              aria-busy={saving}
              className={cn(
                "h-11 min-w-0 flex-1 rounded-xl px-3 text-[15px] font-semibold shadow-sm sm:min-w-[150px] sm:flex-none sm:px-6",
                saveClassName,
              )}
            >
              {saving && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
              {saving ? savingLabel : saveLabel}
            </Button>
          )}
        </>
      )}
    </div>
  )

  return (
    <>
      <Dialog
        open={open}
        onOpenChange={(next) => {
          if (next) onOpenChange?.(true)
          else requestClose()
        }}
      >
        <DialogContent
          hideCloseButton
          {...(description ? {} : { "aria-describedby": undefined })}
          onEscapeKeyDown={(event) => {
            // Radix would also fire onOpenChange(false); handle it here once.
            event.preventDefault()
            if (!discardOpen) requestClose()
          }}
          onInteractOutside={(event) => {
            if (saving || discardOpen || !closeOnOverlayClick) {
              event.preventDefault()
            }
          }}
          style={
            viewport
              ? (() => {
                  // Keep the whole popup inside the iPhone safe area:
                  // title/X below the Dynamic Island, footer above the
                  // home indicator (keyboard open covers the indicator,
                  // so only a plain 12px margin is needed then).
                  const rootStyle = getComputedStyle(document.documentElement)
                  const sat =
                    parseFloat(rootStyle.getPropertyValue("--sat")) || 0
                  const sab =
                    parseFloat(rootStyle.getPropertyValue("--sab")) || 0
                  const keyboardOpen =
                    viewport.height < window.innerHeight * 0.75
                  const topMargin = sat + 12
                  const bottomMargin = keyboardOpen ? 12 : sab + 12
                  const maxHeight = Math.max(
                    220,
                    viewport.height - topMargin - bottomMargin,
                  )
                  return {
                    top: viewport.offsetTop + topMargin + maxHeight / 2,
                    maxHeight,
                  }
                })()
              : undefined
          }
          className={cn(
            "flex min-w-0 flex-col gap-0 overflow-x-hidden overflow-y-hidden rounded-[1.25rem] p-0 shadow-2xl",
            "transition-[top,max-height] duration-200 ease-out",
            SIZE_CLASSES[size],
            className,
          )}
        >
          <div
            className={cn(
              "flex shrink-0 items-center gap-2 border-b border-border/70 bg-background py-2.5 pl-5 pr-2.5",
              headerClassName,
            )}
          >
            <div className="min-w-0 flex-1">
              <DialogTitle className="truncate text-[17px] font-semibold leading-snug">
                {title}
              </DialogTitle>
              {description ? (
                <DialogDescription className="mt-0.5 text-sm leading-snug">
                  {description}
                </DialogDescription>
              ) : null}
            </div>
            {headerActions}
            {showCloseButton && (
              <button
                type="button"
                aria-label="Close"
                onClick={requestClose}
                disabled={saving}
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-muted/70 text-foreground transition-colors hover:bg-muted focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2 disabled:pointer-events-none disabled:opacity-50"
              >
                <X className="h-5 w-5" aria-hidden />
              </button>
            )}
          </div>

          {onSubmit ? (
            <form
              onSubmit={handleSubmit}
              noValidate={noValidate}
              className="flex min-h-0 w-full min-w-0 flex-1 flex-col"
            >
              {body}
              {footerBar}
            </form>
          ) : (
            <>
              {body}
              {footerBar}
            </>
          )}
        </DialogContent>
      </Dialog>

      <AlertDialog open={discardOpen} onOpenChange={setDiscardOpen}>
        <AlertDialogContent className="sm:max-w-[400px]">
          <AlertDialogHeader>
            <AlertDialogTitle>{discardTitle}</AlertDialogTitle>
            <AlertDialogDescription>{discardDescription}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{discardKeepLabel}</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={() => {
                setDiscardOpen(false)
                onDiscard?.()
                closeNow()
              }}
            >
              {discardConfirmLabel}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}

export default FormDialog
