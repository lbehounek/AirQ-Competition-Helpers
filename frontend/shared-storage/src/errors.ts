// Classification of storage failures, shared by both backends so they agree on
// what counts as "not there".

// NotFoundError is the only "absence" condition that should silently
// resolve to null/undefined; anything else (permission revoked, OPFS
// InvalidStateError, quota issues, type errors) is a real failure and
// must surface so callers can react.
export function isNotFoundError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const name = (err as { name?: unknown }).name;
  return name === 'NotFoundError';
}

/** Human-readable message of any thrown value, for a `ReadJSONResult`. */
export function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}
