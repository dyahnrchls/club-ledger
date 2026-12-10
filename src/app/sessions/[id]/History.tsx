import { describe, historyTime, initials, type HistoryContext } from '../../../lib/history.ts';

export interface HistoryRow {
  id: string;
  action: string;
  before: unknown;
  after: unknown;
  at: string;
  actorId: string;
  actorName: string;
}

const COLORS = ['#1E40AF', '#C2410C', '#15803D', '#7C3AED'];

/** Everything done to this session, newest first, in plain words. */
export function History({ rows, ctx, actorOrder }: { rows: HistoryRow[]; ctx: HistoryContext; actorOrder: string[] }) {
  return (
    <section className="group" aria-label="History">
      <div className="group-head">
        <h2 className="display" style={{ fontSize: 16, margin: 0, flexGrow: 1 }}>
          History
        </h2>
        <span className="small">Every change, newest first</span>
      </div>
      {rows.length === 0 ? (
        <div className="small" style={{ padding: '10px' }}>
          Nothing changed yet.
        </div>
      ) : (
        <ol className="history">
          {rows.map((r) => (
            <li key={r.id} className="history-row">
              <span className="avatar" style={{ background: COLORS[Math.max(0, actorOrder.indexOf(r.actorId)) % COLORS.length] }} aria-hidden="true">
                {initials(r.actorName)}
              </span>
              <span style={{ flexGrow: 1, minWidth: 0 }}>
                <span style={{ display: 'block', fontSize: 14, lineHeight: 1.4 }}>{describe(r, ctx)}</span>
                <span className="small">{historyTime(r.at)}</span>
              </span>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
