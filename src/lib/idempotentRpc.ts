// Money-moving RPCs (savings/investment withdrawal, detailed asset events)
// are called through *_idempotent wrappers with a client operation UUID
// generated BEFORE the first attempt and reused for every retry and
// offline-queue replay. The server records the result atomically with the
// money movement, so a network cut after commit cannot double-apply.
//
// Backwards compatibility: if the idempotency migration has not been
// applied yet, the wrapper call fails with "function not found" -- that
// attempt definitively did not apply anything, so one legacy call is safe.
// Before that legacy call, onFallbackAttempt() persists an "uncertain"
// marker; if the legacy call's outcome is then lost (network error), the
// queued retry first verifies server state (verifyExisting) and only
// re-sends when no matching applied row exists.

export type IdempotentRpcName =
  | 'withdraw_from_savings_goal'
  | 'withdraw_from_investment'
  | 'record_investment_asset_event'
  | 'add_savings_money'
  | 'assign_existing_savings';

export interface IdempotentRpcOptions<T> {
  /** Return the already-applied result, or null/undefined if not applied. */
  verifyExisting?: () => Promise<T | null | undefined>;
  /** Persist an uncertain marker before the legacy fallback is sent. */
  onFallbackAttempt?: () => void;
}

export const isMissingFunctionError = (error: unknown): boolean => {
  if (!error || typeof error !== 'object') return false;
  const code = 'code' in error ? String((error as { code?: unknown }).code ?? '') : '';
  const message = 'message' in error ? String((error as { message?: unknown }).message ?? '') : '';
  return code === 'PGRST202' || code === '42883'
    || /could not find the function|function .* does not exist|schema cache/i.test(message);
};

type RpcTransport = (
  name: string,
  args: Record<string, unknown>,
) => Promise<{ data: unknown; error: unknown }>;

/** Transport-injected core so retry behaviour is unit-testable. */
export const callIdempotentWithTransport = async <T>(
  transport: RpcTransport,
  name: IdempotentRpcName,
  args: Record<string, unknown>,
  operationId: string,
  options: IdempotentRpcOptions<T> = {},
): Promise<T> => {
  const wrapped = await transport(`${name}_idempotent`, { ...args, operation_id: operationId });
  if (!wrapped.error) return wrapped.data as T;
  if (!isMissingFunctionError(wrapped.error)) throw wrapped.error;

  // Migration not applied yet. If a previous legacy attempt may have
  // applied, verify server state before sending anything again.
  if (options.verifyExisting) {
    const existing = await options.verifyExisting();
    if (existing !== null && existing !== undefined) return existing;
  }
  options.onFallbackAttempt?.();
  const legacy = await transport(name, args);
  if (legacy.error) throw legacy.error;
  return legacy.data as T;
};

export const callIdempotentRpc = async <T>(
  name: IdempotentRpcName,
  args: Record<string, unknown>,
  operationId: string,
  options: IdempotentRpcOptions<T> = {},
): Promise<T> => {
  const { supabase } = await import('@/integrations/supabase/client');
  return callIdempotentWithTransport<T>(
    async (rpcName, rpcArgs) => {
      const { data, error } = await (supabase.rpc as any)(rpcName, rpcArgs);
      return { data, error };
    },
    name,
    args,
    operationId,
    options,
  );
};
