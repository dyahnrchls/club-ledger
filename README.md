# Club Ledger

A weekly money and attendance tracker for a club that meets regularly and signs players up on Reclub.

Reclub handles sign-ups. After each session, the organizers used to write notes by hand: which organizer each person paid, who paid cash, and who paid from a deposit. Then they did the math. This app replaces those notes.

## How a week works

1. **Import from Reclub.** Paste the participant list copied from Reclub. The date, time, court and players are read automatically.
2. **Sort who paid.** Each organizer, on their own phone, moves the people who paid them into their group. Whoever is left is unpaid.
3. **Close the session.** The weekly court cost (e.g. 110k) is added automatically. Net income and the club balance are calculated.

## What's in this repo so far

| Part | File | What it does |
| --- | --- | --- |
| Money rules | `src/money.ts` | Member / guest prices, session totals, club balance, deposits |
| Attendance | `src/attendance.ts` | Sessions per player, first and last seen, streaks, regulars who went quiet |
| Reclub import | `src/parse/reclub.ts` | Reads a copy-paste from Reclub, including "+1" guests |
| Old notes import | `src/parse/legacyNotes.ts` | Brings hand-written history into the app. Heading names (who received the money) are passed in per club |
| Name matching | `src/match.ts` | Suggests "same person?" for similar names. It never merges on its own |
| Database | `prisma/schema.prisma` | Postgres schema |
| Automation | `.github/workflows/` | CI on every push, plus a daily job that purges deleted sessions after 30 days |

## Decisions

- **Money is whole rupiah (integers).** Decimals are never used for money.
- **The balance is never stored.** It's always calculated from sessions, deposits, transfers and outflows, so editing or deleting an old session can't leave the total wrong.
- **The price is copied onto each attendance record.** Changing someone from Reclub to Member doesn't rewrite past sessions.
- **A paid no-show keeps the money with the club** but doesn't count as attendance.
- **Deposit payments aren't counted again.** The money was counted when the deposit was topped up.
- **Moving money between organizers** (for example when the kas goes over 2 million) is a transfer. It doesn't change the total.
- **Deleting is a soft delete.** A deleted session can be restored for 30 days and then gets purged. Every edit is logged with who made it and when.
- **Names are only suggested, never auto-merged.** "fadhli" and "fadli" might be two different people.

## Club settings

The member price, guest (Reclub) price and weekly court cost are defaults each club can change. They're stored per club (`memberPrice`, `reclubPrice`, `gorCost` in `prisma/schema.prisma`).

## Run it

```bash
pnpm install
pnpm test        # run all tests
pnpm coverage    # tests + coverage report (fails under 90%)
pnpm typecheck
```

The test fixtures use made-up names in the real Reclub and notes formats.
