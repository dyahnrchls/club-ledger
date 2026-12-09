/**
 * Suggests which existing player a new name might be.
 * It only ever SUGGESTS. An organizer always confirms, because similar names
 * (fadhli / fadli) are often different people.
 */

export interface KnownPlayer {
  id: string;
  name: string;
  aliases: string[];
}

export type MatchResult =
  | { kind: 'exact'; playerId: string }
  | { kind: 'suggest'; candidates: { playerId: string; name: string; reason: string }[] }
  | { kind: 'new' };

export function normalize(name: string): string {
  return name
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

export function levenshtein(a: string, b: string): number {
  const prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let diag = prev[0]!;
    prev[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = prev[j]!;
      prev[j] = Math.min(prev[j]! + 1, prev[j - 1]! + 1, diag + (a[i - 1] === b[j - 1] ? 0 : 1));
      diag = tmp;
    }
  }
  return prev[b.length]!;
}

export function matchName(input: string, players: KnownPlayer[]): MatchResult {
  const n = normalize(input);

  for (const p of players) {
    if ([p.name, ...p.aliases].some((a) => normalize(a) === n)) return { kind: 'exact', playerId: p.id };
  }

  const candidates: { playerId: string; name: string; reason: string }[] = [];
  for (const p of players) {
    const known = normalize(p.name);
    // Short names like "Am" are too risky to guess from (Am is not Ammar).
    if (n.length >= 4 && known.length >= 4) {
      const d = levenshtein(n, known);
      if (d > 0 && d <= 2) { candidates.push({ playerId: p.id, name: p.name, reason: `${d} letter${d > 1 ? 's' : ''} different` }); continue; }
    }
    // "daniel ozorio" might be the "daniel" from the old notes.
    if (n.split(' ')[0] === known && n !== known) {
      candidates.push({ playerId: p.id, name: p.name, reason: 'same first name' });
    }
  }
  return candidates.length ? { kind: 'suggest', candidates } : { kind: 'new' };
}
