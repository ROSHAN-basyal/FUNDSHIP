export const MAX_AMOUNT = 99_999_999;
export const MAX_PURPOSE_LENGTH = 140;

/**
 * Splits a total evenly, using the same rule as the server: whoever paid keeps
 * the leftover rupees, or the first person when the payer is not included.
 */
export function equalShares(total: number, ids: string[], payerId: string) {
  const each = ids.length > 0 ? Math.floor(total / ids.length) : 0;
  const leftoverId = ids.includes(payerId) ? payerId : ids[0];
  return Object.fromEntries(ids.map((id) => [
    id,
    each + (id === leftoverId ? total - each * ids.length : 0),
  ])) as Record<string, number>;
}
