/**
 * Parses an escrow id route segment.
 *
 * Returns the numeric id only when the segment is a canonical positive safe
 * integer (e.g. "1", "42"). Non-canonical representations such as "01",
 * "1e3", "-1", "0", "abc" or values above Number.MAX_SAFE_INTEGER return null.
 */
export function parseEscrowIdParam(id: string): number | null {
  const n = Number(id);
  if (Number.isSafeInteger(n) && n > 0 && String(n) === id) {
    return n;
  }
  return null;
}