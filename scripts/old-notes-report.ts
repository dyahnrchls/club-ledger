/**
 * Report-only look at the old notes: what the reader finds, per session. Saves nothing.
 *   node scripts/old-notes-report.ts data/old-notes.txt
 */
import { readFileSync } from 'node:fs';
import { parseLegacyNotes, CASH, DEPOSIT, UNKNOWN } from '../src/parse/legacyNotes.ts';

const file = process.argv[2] ?? 'data/old-notes.txt';
const sessions = parseLegacyNotes(readFileSync(file, 'utf8'), { holders: ['al', 'dy'] });

const names = new Map<string, number>();
for (const s of sessions) {
  const by: Record<string, string[]> = {};
  for (const e of s.entries) {
    names.set(e.name, (names.get(e.name) ?? 0) + 1);
    const tag = `${e.name}${e.amount !== null ? ` ${e.amount / 1000}k` : ''}${e.noShow ? ' (no-show)' : ''}${e.plusOneOf ? ` [+1 of ${e.plusOneOf}]` : ''}${e.note ? ` {${e.note}}` : ''}`;
    (by[e.section] ??= []).push(tag);
  }
  console.log(`\n== ${s.date} · ${s.entries.length} entries`);
  for (const [sec, list] of Object.entries(by)) {
    const label = sec === DEPOSIT ? 'deposit' : sec === CASH ? 'cash' : sec === UNKNOWN ? 'UNKNOWN' : sec;
    console.log(`  ${label.padEnd(8)} ${list.join(', ')}`);
  }
}
console.log(`\n${sessions.length} sessions, ${names.size} distinct names`);
console.log([...names].sort((a, b) => b[1] - a[1]).map(([n, c]) => `${n}:${c}`).join('  '));
