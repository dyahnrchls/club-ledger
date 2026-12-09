import { describe, expect, it } from 'vitest';
import { userFromGoogle } from '../src/lib/googleUser.ts';

describe('userFromGoogle', () => {
  it('maps a verified Google profile to a user', () => {
    expect(
      userFromGoogle({ sub: '123', email: ' Andi@Example.com ', email_verified: true, name: 'Andi' }),
    ).toEqual({ googleId: '123', email: 'andi@example.com', name: 'Andi' });
  });

  it('falls back to the email name when Google sends no name', () => {
    expect(userFromGoogle({ sub: '1', email: 'sinta@example.com', email_verified: true })?.name).toBe('sinta');
    expect(userFromGoogle({ sub: '1', email: 'sinta@example.com', email_verified: true, name: '  ' })?.name).toBe('sinta');
  });

  it('rejects unverified or incomplete profiles', () => {
    expect(userFromGoogle({ sub: '1', email: 'a@example.com', email_verified: false })).toBeNull();
    expect(userFromGoogle({ sub: '1', email: 'a@example.com' })).toBeNull();
    expect(userFromGoogle({ email: 'a@example.com', email_verified: true })).toBeNull();
    expect(userFromGoogle({ sub: '1', email_verified: true })).toBeNull();
  });
});
