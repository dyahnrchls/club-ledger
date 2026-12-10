# Club Ledger

A weekly money and attendance tracker for a club that meets regularly and signs players up on Reclub.

Reclub handles sign-ups. After each session, the organizers used to write notes by hand: which organizer each person paid, who paid cash, who paid from a deposit. Then they did the math. This app replaces those notes. It runs on phones, and each organizer signs in with Google.

## How a week works

1. **Import from Reclub.** Paste the participant list copied from Reclub. The date, time, court and players are read automatically. Players with a deposit start in **Paid by deposit**.
2. **Sort who paid.** Each organizer, on their own phone, moves the people who paid them into their group. Whoever is left is unpaid.
3. **Add other money.** A deposit, a chip in from an organizer, or anything else. If the week is short of the weekly target, organizers can chip in to cover it.
4. **Close the session.** The net is calculated: what players paid − expenses + other money. The club balance follows from all sessions minus money out.

## Features

- **Session page.** Edit and Done in the header. Add a player, paste the Reclub list again (sorted players stay sorted), rename, remove. A History of every change, in plain words.
- **No pop-ups.** Changes happen straight away, with an **Undo** bar for about 5 seconds. A deleted session can be restored for 30 days (All sessions → Recently deleted).
- **Other money.** + Deposit, + Chip in, + Other. A deposit counts once, in the session where it's paid. Later sessions list the player under **Paid by deposit** with no amount. The player page shows how many weeks of the deposit are used.
- **Weekly target.** "Rp 30.000 short of the target": split the gap between organizers, or skip it. Home shows how much organizers covered this month.
- **All sessions by month.** Each month shows its count and net, and a month's sessions load when you open it.
- **Money out.** Spending from the club balance (like paying off a house or a fridge), grouped by month, with the total spent. Add, change and delete. The form shows the balance before → after.
- **Players.** Tap the tag to switch between Member and Reclub. Give a player their own price, or go back to the normal one. Rename and merge (the old spelling is kept, so Reclub lists still match). "Aufa +1" guests are attached to the person who brought them and aren't counted as players.
- **Settings.** Club name, Member and Guest (Reclub) price, the weekly fixed cost (name and amount, e.g. GOR 110k), weekly target, accounts, organizers and invite links.

## Decisions

- **One club balance.** Money out always comes from the club balance. There's no "which organizer holds it" and no transfers between organizers to keep track of.
- **Money is whole rupiah (integers).** Decimals are never used for money.
- **Balances are always calculated, never stored.** The club balance and deposit weeks are worked out from sessions, other money and money out, so editing or deleting an old session can't leave a total wrong.
- **A deposit is income once.** It counts in the session where it's paid. Sessions paid by deposit add 0. There's no deposit balance anywhere.
- **Organizers pay the member price for themselves.** Anything extra is a separate **Chip in** line. Importing old notes splits an organizer's amount above the price into price + chip in.
- **Prices apply to new sessions only.** The price is copied onto each attendance row, so changing a player's type, their own price, or the club's prices never rewrites past sessions.
- **A paid no-show keeps the money with the club** but doesn't count as attendance.
- **Every change writes one AuditLog row.** That row is the session's History and also what Undo puts back. Undo works once, for 10 minutes, and only within the club.
- **Names are only suggested, never auto-merged.** "fadhli" and "fadli" might be two people. Merging refuses two names that played in the same session.
- **Per-club defaults.** Prices, the weekly fixed cost and its name, the weekly target, and the accounts are stored per club (`Club` and `Holder` in `prisma/schema.prisma`). They're set when the club is created and changed in Settings. The UI doesn't hard-code any of them.

## Code map

| Part | Where | What it does |
| --- | --- | --- |
| Money rules | `src/money.ts` | Prices, session totals (net, other money by kind), club balance |
| Session changes | `src/lib/sessionOps.ts` | Move, add, remove, rename, paste again, delete and restore, plus the generic Undo |
| Other money | `src/lib/otherOps.ts`, `src/lib/deposit.ts` | Deposit, chip in, other; deposit weeks used |
| Target | `src/lib/target.ts` | Short of the target, even splits, covered this month |
| Lists | `src/lib/sessionMonths.ts`, `src/lib/moneyOut.ts` | Sessions by month (summed by the database), money out |
| Players | `src/lib/playerOps.ts`, `src/lib/guests.ts` | Type, own price, merge, "+1" guests |
| Settings | `src/lib/settings.ts` | Club settings and accounts |
| History | `src/lib/history.ts` | Every AuditLog row as one plain sentence |
| Imports | `src/parse/reclub.ts`, `src/parse/legacyNotes.ts` | Reclub copy-paste, the old hand-written notes |
| Name matching | `src/match.ts` | Suggests "same person?" for similar names |
| Database | `prisma/schema.prisma`, `prisma/migrations/` | Postgres schema and migrations |
| Automation | `.github/workflows/` | CI on every push, plus a daily purge of sessions deleted over 30 days ago |

## Run it

Needs Node 22+, pnpm and a Postgres database (e.g. Neon). Copy `.env.example` to `.env` and fill it in: the database URLs, `AUTH_SECRET`, the Google OAuth client, and `CRON_SECRET`.

```bash
pnpm install
pnpm prisma migrate deploy   # apply the migrations
pnpm dev                     # http://localhost:3000
```

Checks (CI runs the same):

```bash
pnpm prisma validate
pnpm typecheck
pnpm coverage    # all tests + coverage (fails under 90% lines/functions)
pnpm build
```

The database tests run against a real Postgres in memory (PGlite) with every migration applied, so no database is needed to run them. Test fixtures use made-up names in the real Reclub and notes formats.

### Migrations that move money

`scripts/check-other-money.ts` copies the live database read-only into PGlite and applies the pending migrations there. It then compares every session's net and the club balance before and after, and exits with an error on any difference. Run it before `prisma migrate deploy`:

```bash
node --env-file=.env scripts/check-other-money.ts
```

## Screenshots

Not included yet. Screens need a Google sign-in, so take them from the live app.
