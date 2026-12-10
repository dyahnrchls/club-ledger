import Link from 'next/link';
import { formatDay, formatRupiah } from '../lib/format.ts';
import type { SessionRow } from '../lib/sessionMonths.ts';

export const signedRupiah = (n: number) => `${n >= 0 ? '+' : ''}${formatRupiah(n)}`;

/** Session rows: date and players on the left, net and status on the right. Used on Home and All sessions. */
export function SessionRows({ rows }: { rows: SessionRow[] }) {
  return (
    <ul className="list card">
      {rows.map((s) => (
        <li key={s.id}>
          <Link href={`/sessions/${s.id}`} className="list-row list-link">
            <div>
              <div style={{ fontSize: 14, fontWeight: 600 }}>{formatDay(s.date)}</div>
              <div className="small">{s.players} players</div>
            </div>
            <div style={{ textAlign: 'right' }}>
              <div style={{ fontSize: 14, fontWeight: 700, color: s.net >= 0 ? 'var(--good)' : 'var(--bad)' }}>{signedRupiah(s.net)}</div>
              <div className="small" style={{ fontWeight: 600, color: s.status === 'OPEN' ? 'var(--accent-hover)' : 'var(--good)' }}>
                {s.status === 'OPEN' ? 'To sort' : 'Closed'}
              </div>
            </div>
          </Link>
        </li>
      ))}
    </ul>
  );
}
