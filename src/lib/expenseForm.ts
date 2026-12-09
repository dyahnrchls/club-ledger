import { MAX_AMOUNT, parseRupiah } from './clubForm.ts';

export interface ExpenseInput {
  category: string;
  amount: number;
  holderId: string;
}

export type ExpenseResult = { ok: true; data: ExpenseInput } | { ok: false; error: string };

export function parseExpenseForm(input: { category?: string; amount?: string; holderId?: string }): ExpenseResult {
  const category = (input.category ?? '').replace(/\s+/g, ' ').trim();
  if (!category) return { ok: false, error: 'Say what it was for, like GOR or Photographer.' };
  if (category.length > 40) return { ok: false, error: 'Keep the name under 40 characters.' };
  const amount = parseRupiah(input.amount ?? '');
  if (amount === null || amount === 0) return { ok: false, error: 'Enter an amount in rupiah, like 110000.' };
  if (amount > MAX_AMOUNT) return { ok: false, error: 'That amount looks too large.' };
  const holderId = (input.holderId ?? '').trim();
  if (!holderId) return { ok: false, error: 'Pick who paid it.' };
  return { ok: true, data: { category, amount, holderId } };
}
