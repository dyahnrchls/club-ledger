import { DEFAULT_FIXED_COST, DEFAULT_PRICES } from '../money.ts';

export const MAX_AMOUNT = 100_000_000;

export interface ClubSetup {
  name: string;
  memberPrice: number;
  reclubPrice: number;
  fixedCost: number;
  /** How this organizer's account is labelled when sorting payments, e.g. "Andi". */
  holderName: string;
}

export type ClubField = keyof ClubSetup;

export type ParseResult =
  | { ok: true; data: ClubSetup }
  | { ok: false; errors: Partial<Record<ClubField, string>> };

export const CLUB_DEFAULTS = {
  memberPrice: DEFAULT_PRICES.MEMBER,
  reclubPrice: DEFAULT_PRICES.RECLUB,
  fixedCost: DEFAULT_FIXED_COST.amount,
};

/**
 * Reads a typed rupiah amount: "20000", "20.000", "Rp 20,000" and "20k" all mean 20000.
 * Returns null when it isn't a whole amount.
 */
export function parseRupiah(raw: string): number | null {
  const text = raw.trim().toLowerCase().replace(/^rp\.?\s*/, '');
  const match = /^(\d{1,3}(?:[.,]\d{3})+|\d+)(k)?$/.exec(text);
  if (!match) return null;
  const value = Number(match[1]!.replace(/[.,]/g, '')) * (match[2] ? 1000 : 1);
  return Number.isSafeInteger(value) ? value : null;
}

function cleanText(raw: string | undefined): string {
  return (raw ?? '').replace(/\s+/g, ' ').trim();
}

/** Checks the Create your club form. Every problem is reported at once, per field. */
export function parseClubForm(input: Partial<Record<ClubField, string>>): ParseResult {
  const errors: Partial<Record<ClubField, string>> = {};

  const name = cleanText(input.name);
  if (!name) errors.name = 'Give your club a name.';
  else if (name.length > 60) errors.name = 'Keep the name under 60 characters.';

  const holderName = cleanText(input.holderName);
  if (!holderName) errors.holderName = 'Add the name players know you by.';
  else if (holderName.length > 30) errors.holderName = 'Keep it under 30 characters.';

  const amounts = {} as Record<'memberPrice' | 'reclubPrice' | 'fixedCost', number>;
  for (const field of ['memberPrice', 'reclubPrice', 'fixedCost'] as const) {
    const value = parseRupiah(input[field] ?? '');
    if (value === null) errors[field] = 'Enter an amount in rupiah, like 20000.';
    else if (value > MAX_AMOUNT) errors[field] = 'That amount looks too large.';
    else amounts[field] = value;
  }

  if (Object.keys(errors).length > 0) return { ok: false, errors };
  return { ok: true, data: { name, holderName, ...amounts } };
}
