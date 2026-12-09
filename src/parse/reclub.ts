/**
 * Reads the text you get when you copy a session's participant list from Reclub:
 *
 *   West Morning Basketball [30k Free Video]
 *   Sat, Dec 12 @6:00 AM
 *   Gor Kebon Jeruk
 *   (2)
 *    1. Alya
 *   2. dina
 *   Participants (19)
 *    1. Alya
 *   ...
 *   8. Bima (Rio's +1)
 */

export interface ReclubParticipant {
  name: string;
  /** "Bima (Rio's +1)" → plusOneOf: "Rio" */
  plusOneOf: string | null;
}

export interface ReclubSession {
  title: string;
  /** ISO date. Reclub gives no year, so it's taken from the date you import. */
  date: string;
  time: string; // "06:00"
  venue: string | null;
  priceFromTitle: number | null;
  organizers: string[];
  participants: ReclubParticipant[];
  /** Problems worth showing to the user (e.g. count mismatch). */
  warnings: string[];
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const DATE_LINE = /^(?:mon|tue|wed|thu|fri|sat|sun)\w*,\s+([a-z]{3})\w*\s+(\d{1,2})\s*@\s*(\d{1,2}):(\d{2})\s*(am|pm)/i;
const NUMBERED = /^\d+\.\s*(.+)$/;
const ORGANIZERS = /^\((\d+)\)$/;
const PARTICIPANTS = /^participants\s*\((\d+)\)/i;
const PLUS_ONE = /^(.*?)\s*\((.+?)['’]s\s*\+1\)$/;

/** Pick the year that puts the date closest to the day you import it. */
export function inferYear(month: number, day: number, reference: Date): number {
  const y = reference.getUTCFullYear();
  const candidates = [y - 1, y, y + 1];
  const distance = (yr: number) => Math.abs(Date.UTC(yr, month, day) - reference.getTime());
  return candidates.reduce((best, yr) => (distance(yr) < distance(best) ? yr : best));
}

export function parseParticipant(raw: string): ReclubParticipant {
  const m = raw.match(PLUS_ONE);
  if (m) return { name: m[1]!.trim(), plusOneOf: m[2]!.trim() };
  return { name: raw.trim(), plusOneOf: null };
}

export function parseReclub(text: string, importedAt: Date = new Date()): ReclubSession {
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (lines.length === 0) throw new Error('Nothing to import: the pasted text is empty.');

  const title = lines[0]!;
  const price = title.match(/(\d+)\s*k\b/i);
  const warnings: string[] = [];

  const dateIdx = lines.findIndex((l) => DATE_LINE.test(l));
  if (dateIdx === -1) throw new Error('Could not find the session date (e.g. "Sat, Dec 12 @6:00 AM").');
  const d = lines[dateIdx]!.match(DATE_LINE)!;
  const month = MONTHS.indexOf(d[1]!.toLowerCase());
  const day = Number(d[2]);
  let hour = Number(d[3]) % 12;
  if (d[5]!.toLowerCase() === 'pm') hour += 12;
  const year = inferYear(month, day, importedAt);
  const date = `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;

  const next = lines[dateIdx + 1];
  const venue = next && !ORGANIZERS.test(next) && !PARTICIPANTS.test(next) && !NUMBERED.test(next) ? next : null;

  const organizers: string[] = [];
  const participants: ReclubParticipant[] = [];
  let section: 'none' | 'organizers' | 'participants' = 'none';
  let expected: number | null = null;

  for (const line of lines.slice(dateIdx + 1)) {
    if (ORGANIZERS.test(line)) { section = 'organizers'; continue; }
    const p = line.match(PARTICIPANTS);
    if (p) { section = 'participants'; expected = Number(p[1]); continue; }
    const n = line.match(NUMBERED);
    if (!n) continue;
    if (section === 'organizers') organizers.push(n[1]!.trim());
    if (section === 'participants') participants.push(parseParticipant(n[1]!));
  }

  if (expected !== null && expected !== participants.length) {
    warnings.push(`Reclub says ${expected} participants but ${participants.length} names were found.`);
  }
  if (participants.length === 0) warnings.push('No participants found. Did you copy the "Participants" list?');

  return {
    title,
    date,
    time: `${String(hour).padStart(2, '0')}:${d[4]}`,
    venue,
    priceFromTitle: price ? Number(price[1]) * 1000 : null,
    organizers,
    participants,
    warnings,
  };
}
