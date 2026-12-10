import { describe, expect, it } from 'vitest';
import { parseClubForm, parseRupiah } from '../src/lib/clubForm.ts';
import { formatRupiah } from '../src/lib/format.ts';

describe('parseRupiah', () => {
  it.each([
    ['20000', 20_000],
    ['20.000', 20_000],
    ['Rp 110.000', 110_000],
    ['rp.30,000', 30_000],
    ['20k', 20_000],
    [' 0 ', 0],
    ['1.250.000', 1_250_000],
  ])('reads %j as %d', (raw, expected) => {
    expect(parseRupiah(raw)).toBe(expected);
  });

  it.each(['', 'abc', '20.5', '-5', '20.00', '1,2', '9'.repeat(20)])('rejects %j', (raw) => {
    expect(parseRupiah(raw)).toBeNull();
  });
});

describe('parseClubForm', () => {
  const valid = {
    name: '  Sunday   Hoops ',
    holderName: 'Andi',
    memberPrice: '20.000',
    reclubPrice: '30k',
    fixedCost: '110000',
  };

  it('returns clean values', () => {
    expect(parseClubForm(valid)).toEqual({
      ok: true,
      data: { name: 'Sunday Hoops', holderName: 'Andi', memberPrice: 20_000, reclubPrice: 30_000, fixedCost: 110_000 },
    });
  });

  it('reports every bad field at once', () => {
    const result = parseClubForm({ name: ' ', memberPrice: 'x', reclubPrice: '999999999', fixedCost: '' });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(Object.keys(result.errors).sort()).toEqual(['fixedCost', 'holderName', 'memberPrice', 'name', 'reclubPrice']);
    expect(result.errors.reclubPrice).toMatch(/too large/);
  });

  it('limits name lengths', () => {
    const result = parseClubForm({ ...valid, name: 'x'.repeat(61), holderName: 'y'.repeat(31) });
    expect(result.ok ? {} : result.errors).toEqual({
      name: expect.stringMatching(/60/),
      holderName: expect.stringMatching(/30/),
    });
  });
});

describe('formatRupiah', () => {
  it.each([
    [0, 'Rp 0'],
    [20_000, 'Rp 20.000'],
    [1_070_000, 'Rp 1.070.000'],
    [-480_000, '-Rp 480.000'],
  ])('formats %d', (amount, expected) => {
    expect(formatRupiah(amount)).toBe(expected);
  });
});
