import Link from 'next/link';
import { formatDay, formatRupiah } from '../../../lib/format.ts';
import { weeksText, type DepositStatus } from '../../../lib/deposit.ts';

/**
 * Shown only for players who have paid a deposit. No balance to keep up to date: the money was
 * counted once, as other money, in the session it was paid. "N of W weeks used" is counted from
 * the sessions they were put in "Paid by deposit".
 */
export function DepositSection({
  status,
  holderName,
  uses,
}: {
  status: DepositStatus;
  holderName: string;
  uses: { sessionId: string; date: string; noShow: boolean }[];
}) {
  const { last } = status;
  const pct = Math.min(100, Math.round((status.used / status.weeks) * 100));
  return (
    <section className="card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }} aria-label="Deposit">
      <div>
        <div className="small">Last deposit</div>
        <div className="display" style={{ fontSize: 20 }}>
          {formatRupiah(last.amount)} · {status.weeks} week{status.weeks === 1 ? '' : 's'}
          {status.guessed && <span className="small" style={{ fontWeight: 500 }}> (from the price)</span>}
        </div>
        <div className="small">
          Paid {formatDay(last.date)} to {holderName}
        </div>
      </div>
      <div>
        <div className="meter" role="img" aria-label={weeksText(status)}>
          <span style={{ width: `${pct}%` }} />
        </div>
        <div className="small" style={{ marginTop: 6 }}>
          <strong style={{ color: 'var(--ink)' }}>{weeksText(status)}</strong>, counted from the sessions below
          {status.left === 0 ? '. Used up: when they pay again, add a new deposit on that session.' : ''}
        </div>
      </div>
      {uses.length > 0 && (
        <div>
          <div style={{ fontSize: 14, fontWeight: 600, marginBottom: 4 }}>Sessions paid by deposit</div>
          <ul className="list" style={{ padding: 0 }}>
            {uses.map((u) => (
              <li key={u.sessionId}>
                <Link href={`/sessions/${u.sessionId}`} className="list-row list-link" style={{ minHeight: 44 }}>
                  <span style={{ fontSize: 14 }}>{formatDay(u.date)}</span>
                  <span className="tag tag-deposit">{u.noShow ? 'Deposit · didn’t come' : 'Deposit'}</span>
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
