import { describe, expect, it } from 'vitest';
import { INVITE_DAYS, inviteExpiry, inviteStatus, newInviteToken, parseHolderName } from '../src/lib/invites.ts';

const now = new Date('2026-12-10T12:00:00Z');

describe('newInviteToken', () => {
  it('is URL-safe and different every time', () => {
    const a = newInviteToken();
    const b = newInviteToken();
    expect(a).toMatch(/^[A-Za-z0-9_-]{32}$/);
    expect(a).not.toBe(b);
  });
});

describe('inviteExpiry', () => {
  it(`is ${INVITE_DAYS} days out`, () => {
    expect(inviteExpiry(now).toISOString()).toBe('2026-12-17T12:00:00.000Z');
  });
});

describe('inviteStatus', () => {
  const future = new Date('2026-12-11T00:00:00Z');
  const past = new Date('2026-12-09T00:00:00Z');

  it('is valid when unused and not expired', () => {
    expect(inviteStatus({ usedAt: null, expiresAt: future }, now)).toBe('valid');
  });
  it('is expired once the time has passed', () => {
    expect(inviteStatus({ usedAt: null, expiresAt: past }, now)).toBe('expired');
    expect(inviteStatus({ usedAt: null, expiresAt: now }, now)).toBe('expired');
  });
  it('says used before expired', () => {
    expect(inviteStatus({ usedAt: past, expiresAt: past }, now)).toBe('used');
    expect(inviteStatus({ usedAt: past, expiresAt: future }, now)).toBe('used');
  });
});

describe('parseHolderName', () => {
  it('trims and collapses spaces', () => {
    expect(parseHolderName('  Budi   S ')).toEqual({ ok: true, name: 'Budi S' });
  });
  it('needs a name', () => {
    expect(parseHolderName('   ')).toEqual({ ok: false, error: 'Add the name players know you by.' });
  });
  it('caps the length', () => {
    expect(parseHolderName('x'.repeat(31))).toEqual({ ok: false, error: 'Keep it under 30 characters.' });
    expect(parseHolderName('x'.repeat(30)).ok).toBe(true);
  });
});
