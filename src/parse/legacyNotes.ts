/**
 * Imports the old weekly notes ("Basket, 5 Desember 2026 ... andi ... sinta ... Total 480").
 * Used once, to bring the hand-written history into the app.
 *
 * Each list in the notes sits under a heading naming who received the money.
 * Those names differ per club, so pass them in as `holders`.
 *
 * Rules taken from how the notes were written:
 * - A name with no amount paid the normal price for their type (decided later, not here).
 * - "20", "20k" and "20rb" all mean Rp 20.000.
 * - "(gak dateng)" means paid but didn't come.
 * - "rio+1", "rio + 1", "temen rio" are guests brought by rio.
 */

/**
 * Who received the money for an entry: one of the configured holder names
 * (lowercase), or one of the fixed sections below.
 */
export type LegacySection = string;
export const CASH = 'CASH';
export const DEPOSIT = 'DEPOSIT';
export const UNKNOWN = 'UNKNOWN';

export interface LegacyOptions {
  /** Names used as headings in the notes for whoever received transfers, e.g. ["andi", "sinta"]. */
  holders: string[];
}

export interface LegacyEntry {
  rawName: string;
  name: string;
  section: LegacySection;
  /** null = no amount written, use the default price. */
  amount: number | null;
  noShow: boolean;
  plusOneOf: string | null;
  note: string | null;
}

export interface LegacySession {
  date: string;
  entries: LegacyEntry[];
}

const MONTHS: Record<string, number> = {
  januari: 1, februari: 2, maret: 3, april: 4, mei: 5, juni: 6,
  juli: 7, agustus: 8, september: 9, oktober: 10, november: 11, desember: 12,
};

const HEADER = /^basket,?\s+(\d{1,2})\s+([a-z]+)\s+(\d{4})/i;
const NUMBERED = /^\d+\.\s*(.*)$/;
const STOP = /^(total|sisa|bayar|uang|subsidi|potographer|chip in|clean up|masuk|ditambah|ganti|pendapatan|dikurang|trf|transfer|internal|yg |cash di|\d)/i;

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** "andi 450" style subtotal lines end a list too. */
function holderSubtotal(holders: string[]): RegExp | null {
  if (holders.length === 0) return null;
  return new RegExp(`^(${holders.map(escape).join('|')}) \\d`, 'i');
}

export function sectionOf(line: string, holders: string[]): LegacySection | null {
  const l = line.toLowerCase().replace(/:$/, '').trim();
  if (l === 'sudah bayar by deposit') return DEPOSIT;
  if (l === 'cash') return CASH;
  for (const raw of holders) {
    const h = raw.toLowerCase().trim();
    if (l === h || l === `${h} - transfer`) return h;
    if (l === `${h} cash` || l === `${h} - cash`) return CASH;
  }
  return null;
}

/** "20" → 20000, "20k" → 20000, "120rb" → 120000. Small numbers are thousands. */
export function parseAmount(token: string): number | null {
  const m = token.trim().match(/^(\d+)\s*(k|rb)?$/i);
  if (!m) return null;
  const n = Number(m[1]);
  return n < 1000 ? n * 1000 : n;
}

export function parseEntry(raw: string, section: LegacySection): LegacyEntry | null {
  let text = raw.trim();
  if (!text) return null;

  let note: string | null = null;
  const paren = text.match(/\(([^)]*)\)?\s*$/);
  if (paren) {
    note = paren[1]!.trim();
    text = text.slice(0, paren.index).trim();
  }
  const noShow = note !== null && /gak dateng|ga dateng|tidak datang/i.test(note);

  // "sellyn + 1" is a guest, not "sellyn" paying 1k: take the "+ 1" off before reading amounts.
  let plusOneOf: string | null = null;
  const spacedPlus = text.match(/^(.+?)\s*\+\s*\d+\s*$/);
  if (spacedPlus) plusOneOf = spacedPlus[1]!.trim().toLowerCase();

  let amount: number | null = null;
  const amt = plusOneOf ? null : text.match(/\s+(\d+\s*(?:k|rb)?)(\s+.*)?$/i);
  if (amt) {
    amount = parseAmount(amt[1]!);
    if (amt[2]) note = [note, amt[2].trim()].filter(Boolean).join('; ');
    text = text.slice(0, amt.index).trim();
  }

  // "fajar30" / "fajar30k": an amount typed straight after the name. Two or three digits only,
  // so a name ending in one digit ("rizky2") stays a name.
  const glued = plusOneOf || amount !== null ? null : text.match(/^(.*[a-z])(\d{2,3})\s*(?:k|rb)?$/i);
  if (glued) {
    amount = parseAmount(glued[2]!);
    text = glued[1]!.trim();
  }

  const plus = text.match(/^(.+?)\s*\+\s*\d+$/) ?? text.match(/^temen\s+(.+)$/i);
  if (!plusOneOf && plus) plusOneOf = plus[1]!.trim().toLowerCase();

  const name = text.toLowerCase().replace(/\s+/g, ' ');
  if (!name) return null;
  return { rawName: raw.trim(), name, section, amount, noShow, plusOneOf, note };
}

export function parseLegacyNotes(text: string, { holders }: LegacyOptions): LegacySession[] {
  const sessions: LegacySession[] = [];
  const subtotal = holderSubtotal(holders);
  let current: LegacySession | null = null;
  let section: LegacySection = UNKNOWN;
  let inList = false;

  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;

    const h = line.match(HEADER);
    if (h) {
      const month = MONTHS[h[2]!.toLowerCase()];
      if (!month) throw new Error(`Unknown month in "${line}"`);
      current = { date: `${h[3]}-${String(month).padStart(2, '0')}-${h[1]!.padStart(2, '0')}`, entries: [] };
      sessions.push(current);
      section = UNKNOWN;
      inList = false;
      continue;
    }
    if (/^uang keluar/i.test(line)) { current = null; continue; }
    if (!current) continue;

    const s = sectionOf(line, holders);
    if (s) { section = s; inList = true; continue; }

    const n = line.match(NUMBERED);
    if (n) {
      // A numbered list with no heading before it: keep the names, owner unknown.
      if (!inList) section = UNKNOWN;
      inList = true;
      const entry = parseEntry(n[1]!, section);
      if (entry) current.entries.push(entry);
      continue;
    }

    if (STOP.test(line) || subtotal?.test(line)) { inList = false; continue; }
    // Some weeks were written without numbers: one name per line.
    if (inList && line.length <= 30) {
      const entry = parseEntry(line, section);
      if (entry) current.entries.push(entry);
    }
  }
  return sessions.sort((a, b) => a.date.localeCompare(b.date));
}
