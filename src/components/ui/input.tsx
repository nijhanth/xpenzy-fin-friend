import * as React from "react"

import { cn } from "@/lib/utils"

// Native date/time/file controls carry a large intrinsic minimum width on
// iOS/Android. `display:flex` on them breaks their internal layout and the
// field spills past its dialog, so those types render as a plain block that
// can shrink to the container (see the matching rules in index.css).
const SHRINK_TO_FIT_TYPES = new Set([
  "date",
  "time",
  "datetime-local",
  "month",
  "week",
  "file",
])

const Input = React.forwardRef<HTMLInputElement, React.ComponentProps<"input">>(
  ({ className, type, ...props }, ref) => {
    const shrinkToFit = type !== undefined && SHRINK_TO_FIT_TYPES.has(type)
    return (
      <input
        type={type}
        className={cn(
          "box-border h-10 w-full min-w-0 max-w-full rounded-md border border-input bg-background px-3 py-2 text-base ring-offset-background file:border-0 file:bg-transparent file:text-sm file:font-medium file:text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50 md:text-sm",
          shrinkToFit ? "block appearance-none text-left" : "flex",
          className
        )}
        ref={ref}
        {...props}
      />
    )
  }
)
Input.displayName = "Input"

export { Input }
