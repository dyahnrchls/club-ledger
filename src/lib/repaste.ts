/**
 * "Paste Reclub list again": update a session from a newer Reclub list without starting over.
 *   - New names are added to Not sorted.
 *   - Anyone already sorted (paid, deposit, didn't come) stays, on the list or not.
 *   - Unsorted people who are no longer on Reclub are dropped.
 *   - A name that only looks like someone we know is never guessed: it's listed to check by hand.
 * Pure, so the rules are tested (test/repaste.test.ts).
 */
import { matchName, normalize } from '../match.ts';
import type { ClubPlayer } from './importPlan.ts';
import { isPaid } from './sort.ts';

export interface SessionEntry {
  id: string;
  playerId: string;
  holderId: string | null;
  paidByDeposit: boolean;
  noShow: boolean;
}

export interface RepastePlan {
  /** Existing players to add (playerId), or new players to create (name only). */
  add: ({ playerId: string; name: string } | { playerId: null; name: string })[];
  /** Attendance ids to drop: unsorted and no longer on the list. */
  remove: string[];
  /** Names that look like a known player: add them by hand with "+ Add player". */
  check: string[];
}

export function planRepaste(entries: SessionEntry[], names: string[], players: ClubPlayer[]): RepastePlan {
  const known = players.map((p) => ({ id: p.id, name: p.name, aliases: p.aliases }));
  const inSession = new Set(entries.map((e) => e.playerId));
  const onList = new Set<string>();
  const seen = new Set<string>();
  const plan: RepastePlan = { add: [], remove: [], check: [] };

  for (const raw of names) {
    const name = raw.trim();
    const key = normalize(name);
    if (!key || seen.has(key)) continue;
    seen.add(key);

    const match = matchName(name, known);
    if (match.kind === 'exact') {
      onList.add(match.playerId);
      if (!inSession.has(match.playerId)) plan.add.push({ playerId: match.playerId, name: players.find((p) => p.id === match.playerId)!.name });
    } else if (match.kind === 'suggest') {
      const here = match.candidates.find((c) => inSession.has(c.playerId));
      // Already in this session under the other spelling: keep them, don't ask again.
      if (here) onList.add(here.playerId);
      else plan.check.push(name);
    } else {
      plan.add.push({ playerId: null, name });
    }
  }

  for (const e of entries) {
    if (!isPaid(e) && !e.noShow && !onList.has(e.playerId)) plan.remove.push(e.id);
  }
  return plan;
}

/** "+2 added, 1 removed" (and what to check), for the one-line summary. */
export function repasteSummary(added: number, removed: number, check: string[] = []): string {
  const parts = [`+${added} added`, `${removed} removed`];
  if (check.length) parts.push(`check ${check.map((n) => `“${n}”`).join(', ')}`);
  return parts.join(', ');
}
