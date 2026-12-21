import { useTheme } from "next-themes"
import { Toaster as Sonner, toast } from "sonner"

import { cn } from "@/lib/utils"

type ToasterProps = React.ComponentProps<typeof Sonner>

/**
 * Sonner toasts sit top-centre, below the safe-area inset — never in the
 * middle of the screen covering a form or its pinned footer. (The old
 * `toaster-center-screen` class in index.css centred them; it is no longer
 * applied and that CSS rule can be deleted.)
 */
const Toaster = ({ className, toastOptions, ...props }: ToasterProps) => {
  const { theme = "system" } = useTheme()

  return (
    <Sonner
      theme={theme as ToasterProps["theme"]}
      position="top-center"
      offset="calc(env(safe-area-inset-top, 0px) + 12px)"
      duration={3000}
      className={cn("toaster group", className)}
      toastOptions={{
        ...toastOptions,
        classNames: {
          toast:
            "group toast rounded-2xl p-4 shadow-xl group-[.toaster]:bg-background group-[.toaster]:text-foreground group-[.toaster]:border-border",
          title: "text-sm font-semibold",
          description: "text-sm group-[.toast]:text-muted-foreground",
          actionButton:
            "group-[.toast]:bg-primary group-[.toast]:text-primary-foreground",
          cancelButton:
            "group-[.toast]:bg-muted group-[.toast]:text-muted-foreground",
          ...toastOptions?.classNames,
        },
      }}
      {...props}
    />
  )
}

export { Toaster, toast }
