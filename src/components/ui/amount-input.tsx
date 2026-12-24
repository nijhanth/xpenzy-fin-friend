import * as React from "react"
import { createPortal } from "react-dom"
import { Calculator, Delete, X } from "lucide-react"

import { cn } from "@/lib/utils"
import {
  decimalsForStep,
  evaluateAmountExpression,
  evaluateAmountExpressionPartial,
  formatAmountResult,
  isAmountExpression,
} from "@/lib/amountExpression"

export type AmountInputProps = Omit<React.ComponentProps<"input">, "type"> & {
  /** Show the calculator button / keypad. Default true. */
  calculator?: boolean
}

const PLAIN_NUMBER = /^[+-]?(\d+\.?\d*|\.\d+)$/

function syntheticEvent(
  name: string | undefined,
  value: string,
): React.ChangeEvent<HTMLInputElement> {
  const target = { name: name ?? "", value, type: "number" }
  return {
    target,
    currentTarget: target,
    preventDefault: () => undefined,
    stopPropagation: () => undefined,
    persist: () => undefined,
  } as unknown as React.ChangeEvent<HTMLInputElement>
}

/**
 * Amount field with a built-in calculator.
 * - Normal typing is unchanged: the parent always receives a plain
 *   numeric string through onChange, exactly like type="number".
 * - Typing an expression (500+250, 1000-10%, (2+3)*4) shows the live
 *   result and emits the evaluated number; blur / Enter / "Use amount"
 *   replaces the expression with the result, so saving stays numeric.
 * - The calculator button opens a premium keypad popup (mobile decimal
 *   keyboards have no + key).
 */
const AmountInput = React.forwardRef<HTMLInputElement, AmountInputProps>(
  ({ className, calculator = true, value, defaultValue, onChange, onBlur, onFocus, onKeyDown, name, step, disabled, readOnly, inputMode, ...props }, ref) => {
    const decimals = decimalsForStep(step)
    const controlled = value !== undefined
    const propText = controlled ? String(value ?? "") : undefined
    const [display, setDisplay] = React.useState(() => propText ?? String(defaultValue ?? ""))
    const [focused, setFocused] = React.useState(false)
    const [keypadOpen, setKeypadOpen] = React.useState(false)
    const [keypadExpr, setKeypadExpr] = React.useState("")
    const inputRef = React.useRef<HTMLInputElement | null>(null)
    const lastEmittedRef = React.useRef<string | null>(null)

    const setRefs = React.useCallback((node: HTMLInputElement | null) => {
      inputRef.current = node
      if (typeof ref === "function") ref(node)
      else if (ref) (ref as React.MutableRefObject<HTMLInputElement | null>).current = node
    }, [ref])

    const emit = React.useCallback((numeric: string) => {
      lastEmittedRef.current = numeric
      onChange?.(syntheticEvent(name, numeric))
    }, [name, onChange])

    // Follow external value changes (edit load, derived totals) without
    // fighting the user while they type an expression.
    React.useEffect(() => {
      if (!controlled || focused || keypadOpen) return
      const last = lastEmittedRef.current
      if (propText === last) return
      if (propText === "" && last === "0") return
      if (propText !== "" && last !== null && last !== "" && Number(propText) === Number(last)) return
      setDisplay(propText ?? "")
    }, [controlled, propText, focused, keypadOpen])

    const expression = isAmountExpression(display)
    const liveResult = expression ? evaluateAmountExpressionPartial(display) : null
    const liveText = liveResult !== null ? formatAmountResult(liveResult, decimals) : null

    const commit = React.useCallback((text: string): string => {
      const emitIfChanged = (numeric: string) => {
        if (numeric !== lastEmittedRef.current && numeric !== propText) emit(numeric)
        else lastEmittedRef.current = numeric
      }
      const cleaned = text.replace(/[₹,\s]/g, "")
      if (!cleaned) {
        setDisplay("")
        emitIfChanged("")
        return ""
      }
      if (PLAIN_NUMBER.test(cleaned)) {
        const normalized = formatAmountResult(Number(cleaned), Math.max(decimals, 8))
        // Keep exactly what was typed for plain numbers, only tidy a
        // trailing dot / leading zeros on commit.
        const tidy = cleaned.endsWith(".") ? cleaned.slice(0, -1) : normalized === cleaned ? cleaned : cleaned.replace(/^([+-]?)0+(?=\d)/, "$1")
        setDisplay(tidy)
        emitIfChanged(tidy)
        return tidy
      }
      const result = evaluateAmountExpression(cleaned) ?? evaluateAmountExpressionPartial(cleaned)
      if (result !== null) {
        const formatted = formatAmountResult(result, decimals)
        setDisplay(formatted)
        emitIfChanged(formatted)
        return formatted
      }
      // Invalid expression: revert to the last numeric value sent up.
      const fallback = lastEmittedRef.current ?? propText ?? ""
      setDisplay(fallback)
      emitIfChanged(fallback)
      return fallback
    }, [decimals, emit, propText])

    const handleChange = (event: React.ChangeEvent<HTMLInputElement>) => {
      const raw = event.target.value
      setDisplay(raw)
      const cleaned = raw.replace(/[₹,\s]/g, "")
      if (!cleaned) {
        emit("")
      } else if (PLAIN_NUMBER.test(cleaned)) {
        emit(cleaned)
      } else {
        const result = evaluateAmountExpressionPartial(cleaned)
        emit(result !== null ? formatAmountResult(result, decimals) : "")
      }
    }

    const handleBlur = (event: React.FocusEvent<HTMLInputElement>) => {
      setFocused(false)
      const committed = commit(display)
      onBlur?.(syntheticEvent(name, committed) as unknown as React.FocusEvent<HTMLInputElement>)
      void event
    }

    const handleKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
      if (event.key === "Enter" && expression) {
        event.preventDefault()
        commit(display)
      }
      onKeyDown?.(event)
    }

    const openKeypad = () => {
      setKeypadExpr(display)
      inputRef.current?.blur()
      setKeypadOpen(true)
    }

    const keypadResult = keypadExpr ? evaluateAmountExpressionPartial(keypadExpr) : null
    const keypadResultText = keypadResult !== null ? formatAmountResult(keypadResult, decimals) : null

    const pressKey = (key: string) => {
      setKeypadExpr((prev) => {
        if (key === "C") return ""
        if (key === "⌫") return prev.slice(0, -1)
        if (key === "=") {
          const result = evaluateAmountExpression(prev) ?? evaluateAmountExpressionPartial(prev)
          return result !== null ? formatAmountResult(result, decimals) : prev
        }
        if (key === ".") {
          const segment = prev.split(/[+\-*/()]/).pop() ?? ""
          if (segment.includes(".")) return prev
          return prev === "" || /[+\-*/(]$/.test(prev) ? `${prev}0.` : `${prev}.`
        }
        if ("+-*/".includes(key)) {
          if (!prev) return key === "-" ? "-" : prev
          if (/[+\-*/]$/.test(prev)) return prev.slice(0, -1) + key
          return prev + key
        }
        if (key === "%" && (!prev || /[+\-*/(%]$/.test(prev))) return prev
        if (prev.length >= 60) return prev
        return prev + key
      })
    }

    const useKeypadAmount = () => {
      const committed = commit(keypadExpr)
      setKeypadOpen(false)
      void committed
    }

    React.useEffect(() => {
      if (!keypadOpen) return
      // Capture phase + stopPropagation: Escape closes only the
      // calculator, never the form dialog underneath it.
      const onKey = (event: KeyboardEvent) => {
        if (event.key === "Escape") {
          event.preventDefault()
          event.stopPropagation()
          setKeypadOpen(false)
        }
      }
      window.addEventListener("keydown", onKey, true)
      return () => window.removeEventListener("keydown", onKey, true)
    }, [keypadOpen])

    // The keypad is portalled to <body>, outside the form dialog.
    // Radix modal dialogs set `pointer-events: none` on <body> and
    // treat taps outside their content as "interact outside", so
    // without pointer-events-auto + stopped propagation the keypad
    // was visible but every tap fell through to the field behind it
    // (e.g. Notes) and keys/close were unreachable. Stopping the
    // events here also stops React-tree bubbling into the form.
    const stopKeypadEvent = (event: React.SyntheticEvent) => {
      event.stopPropagation()
    }
    // Prevent focus steal on tap: the parent dialog's focus trap
    // would yank focus back and the phone keyboard could reopen.
    const keypadButtonProps = {
      onPointerDown: (event: React.PointerEvent) => {
        event.preventDefault()
        event.stopPropagation()
      },
    }

    // Margin / flex classes belong on the wrapper so the calculator
    // button stays aligned with the field itself.
    const layoutClasses = (className?.match(/(^|\s)(m[trblxy]?-\S+|flex-1|shrink-0)/g) ?? []).join(" ")
    const fieldClasses = className?.replace(/(^|\s)(m[trblxy]?-\S+|flex-1|shrink-0)/g, " ")
    const showButton = calculator && !disabled && !readOnly

    const keys: Array<{ label: string; value: string; kind?: "op" | "eq" }> = [
      { label: "C", value: "C", kind: "op" }, { label: "(", value: "(", kind: "op" },
      { label: ")", value: ")", kind: "op" }, { label: "÷", value: "/", kind: "op" },
      { label: "7", value: "7" }, { label: "8", value: "8" }, { label: "9", value: "9" },
      { label: "×", value: "*", kind: "op" },
      { label: "4", value: "4" }, { label: "5", value: "5" }, { label: "6", value: "6" },
      { label: "−", value: "-", kind: "op" },
      { label: "1", value: "1" }, { label: "2", value: "2" }, { label: "3", value: "3" },
      { label: "+", value: "+", kind: "op" },
      { label: "%", value: "%", kind: "op" }, { label: "0", value: "0" },
      { label: ".", value: "." }, { label: "=", value: "=", kind: "eq" },
    ]

    return (
      <div className={cn("relative w-full min-w-0", layoutClasses)}>
        <input
          {...props}
          ref={setRefs}
          name={name}
          type="text"
          inputMode={inputMode ?? "decimal"}
          autoComplete={props.autoComplete ?? "off"}
          value={display}
          disabled={disabled}
          readOnly={readOnly}
          onChange={handleChange}
          onFocus={(event) => { setFocused(true); onFocus?.(event) }}
          onBlur={handleBlur}
          onKeyDown={handleKeyDown}
          className={cn(
            "box-border flex h-10 w-full min-w-0 max-w-full rounded-md border border-input bg-background px-3 py-2 text-base tabular-nums ring-offset-background placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50 md:text-sm",
            showButton && "pr-11",
            fieldClasses,
          )}
        />
        {showButton && (
          <button
            type="button"
            aria-label="Open calculator"
            title="Calculator — add multiple amounts"
            onClick={openKeypad}
            className="absolute right-1.5 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-lg bg-primary/10 text-primary transition hover:bg-primary/20 active:scale-95"
          >
            <Calculator className="h-4 w-4" />
          </button>
        )}
        {focused && expression && (
          <span
            role="status"
            className={cn(
              "pointer-events-none absolute right-0 top-full z-30 mt-1 rounded-full px-2.5 py-0.5 text-xs font-semibold shadow-lg",
              liveText !== null ? "bg-emerald-600 text-white" : "bg-destructive text-destructive-foreground",
            )}
          >
            {liveText !== null ? `= ${Number(liveText).toLocaleString("en-IN", { maximumFractionDigits: decimals })}` : "Check calculation"}
          </span>
        )}
        {keypadOpen && createPortal(
          <div
            data-calculator-keypad=""
            className="pointer-events-auto fixed inset-0 z-[120] flex max-w-none items-end justify-center sm:items-center"
            role="dialog"
            aria-modal="true"
            aria-label="Calculator"
            onPointerDown={stopKeypadEvent}
            onMouseDown={stopKeypadEvent}
            onTouchStart={stopKeypadEvent}
            onClick={stopKeypadEvent}
          >
            <button type="button" aria-label="Close calculator" {...keypadButtonProps} className="absolute inset-0 bg-black/60 backdrop-blur-[2px]" onClick={() => setKeypadOpen(false)} />
            <div className="relative w-full max-w-sm animate-in slide-in-from-bottom-8 fade-in-0 duration-200 rounded-t-[1.75rem] border bg-card p-4 pb-[max(1rem,env(safe-area-inset-bottom))] shadow-2xl sm:rounded-[1.75rem]">
              <div className="mb-1 flex items-center justify-between">
                <p className="flex items-center gap-2 text-sm font-semibold">
                  <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-gradient-to-br from-emerald-500 to-teal-600 text-white shadow-md shadow-emerald-600/30">
                    <Calculator className="h-4 w-4" />
                  </span>
                  Calculator
                </p>
                <button type="button" aria-label="Close" {...keypadButtonProps} onClick={() => setKeypadOpen(false)} className="flex h-9 w-9 items-center justify-center rounded-full bg-muted text-muted-foreground transition active:scale-95">
                  <X className="h-4 w-4" />
                </button>
              </div>
              <div className="mb-3 rounded-2xl bg-gradient-to-br from-emerald-600 to-teal-700 px-4 py-3 text-right text-white shadow-lg shadow-emerald-700/25">
                <p className="min-h-6 break-all text-lg font-medium tabular-nums opacity-90">
                  {keypadExpr ? keypadExpr.replace(/\*/g, "×").replace(/\//g, "÷").replace(/-/g, "−") : "0"}
                </p>
                <p className="text-3xl font-bold tabular-nums">
                  {keypadResultText !== null
                    ? Number(keypadResultText).toLocaleString("en-IN", { maximumFractionDigits: decimals })
                    : "—"}
                </p>
              </div>
              <div className="grid grid-cols-4 gap-2">
                {keys.map((key) => (
                  <button
                    key={key.label}
                    type="button"
                    aria-label={key.label === "C" ? "Clear" : key.label}
                    {...keypadButtonProps}
                    onClick={() => pressKey(key.value)}
                    className={cn(
                      "h-14 rounded-2xl text-xl font-semibold tabular-nums transition active:scale-95",
                      key.kind === "eq"
                        ? "bg-gradient-to-br from-emerald-500 to-teal-600 text-white shadow-md shadow-emerald-600/30"
                        : key.kind === "op"
                          ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                          : "bg-muted/70 text-foreground hover:bg-muted",
                    )}
                  >
                    {key.label}
                  </button>
                ))}
              </div>
              <div className="mt-3 flex gap-2">
                <button
                  type="button"
                  aria-label="Delete last digit"
                  {...keypadButtonProps}
                  onClick={() => pressKey("⌫")}
                  className="flex h-12 w-16 items-center justify-center rounded-2xl bg-muted/70 text-foreground transition active:scale-95"
                >
                  <Delete className="h-5 w-5" />
                </button>
                <button
                  type="button"
                  {...keypadButtonProps}
                  onClick={useKeypadAmount}
                  disabled={keypadResultText === null}
                  className="h-12 flex-1 rounded-2xl bg-gradient-to-r from-emerald-600 to-teal-600 text-base font-semibold text-white shadow-lg shadow-emerald-600/30 transition active:scale-[0.98] disabled:opacity-40"
                >
                  Use amount{keypadResultText !== null ? ` · ${Number(keypadResultText).toLocaleString("en-IN", { maximumFractionDigits: decimals })}` : ""}
                </button>
              </div>
            </div>
          </div>,
          document.body,
        )}
      </div>
    )
  },
)
AmountInput.displayName = "AmountInput"

export { AmountInput }
