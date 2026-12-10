'use client';

import { useState } from 'react';
import { chipIn, type ActionResult } from './actions.ts';
import { formatK, formatRupiah } from '../../../lib/format.ts';
import { parseRupiah } from '../../../lib/clubForm.ts';
import { shortOfTarget, splitEvenly } from '../../../lib/target.ts';
import type { HolderRef } from '../../../lib/sort.ts';

type Run = (work: () => Promise<ActionResult>, after?: (r: ActionResult) => void) => void;

const short = (h: HolderRef) => h.name.replace(/\s*·\s*transfer$/i, '');

/**
 * Once everyone is sorted: "Rp 30.000 short of the Rp 500.000 target", with who covers it.
 * Skipping is fine. Organizers still pay their member price; a chip in is a separate line.
 */
export function ChipIn({
  sessionId,
  net,
  target,
  organizers,
  run,
  pending,
}: {
  sessionId: string;
  net: number;
  target: number;
  /** Organizers' accounts (not Cash), sorted by name, as the server splits. */
  organizers: HolderRef[];
  run: Run;
  pending: boolean;
}) {
  const [custom, setCustom] = useState(false);
  const [amounts, setAmounts] = useState<Record<string, string>>({});
  const gap = shortOfTarget(net, target);
  if (target <= 0) return null;
  if (gap === 0)
    return (
      <div className="notice notice-good" role="status">
        Target reached: {formatRupiah(net)} of {formatRupiah(target)}.
      </div>
    );
  const split = splitEvenly(gap, organizers.length);
  const customTotal = organizers.reduce((s, o) => s + (parseRupiah(amounts[o.id] ?? '') ?? 0), 0);

  return (
    <section className="card" style={{ display: 'flex', flexDirection: 'column', gap: 10, border: '1.5px solid #f2b47e' }} aria-label="Weekly target">
      <div>
        <div className="display" style={{ fontSize: 17 }}>
          {formatRupiah(gap)} short of the {formatRupiah(target)} target
        </div>
        <div className="small">Who’s chipping in?</div>
      </div>
      {!custom ? (
        <div className="tools">
          {organizers.map((o) => (
            <button key={o.id} type="button" className="move move-dark" disabled={pending} onClick={() => run(() => chipIn(sessionId, { kind: 'one', holderId: o.id }))}>
              {short(o)} {formatK(gap)}
            </button>
          ))}
          {organizers.length > 1 && (
            <button type="button" className="move" disabled={pending} onClick={() => run(() => chipIn(sessionId, { kind: 'split' }))}>
              Split {split.every((n) => n === split[0]) ? `${formatK(split[0]!)} each` : split.map(formatK).join(' + ')}
            </button>
          )}
          <button type="button" className="move" onClick={() => setCustom(true)}>
            Custom
          </button>
        </div>
      ) : (
        <form
          style={{ display: 'flex', flexDirection: 'column', gap: 10 }}
          onSubmit={(e) => {
            e.preventDefault();
            const parsed = Object.fromEntries(organizers.map((o) => [o.id, parseRupiah(amounts[o.id] ?? '') ?? 0]));
            run(() => chipIn(sessionId, { kind: 'custom', amounts: parsed }), (r) => !r.error && setCustom(false));
          }}
        >
          <div className="grid-2">
            {organizers.map((o) => (
              <div key={o.id} className="field">
                <label htmlFor={`chip-${o.id}`}>{short(o)}</label>
                <div className="input-wrap">
                  <span className="prefix" aria-hidden="true">
                    Rp
                  </span>
                  <input id={`chip-${o.id}`} inputMode="numeric" value={amounts[o.id] ?? ''} onChange={(e) => setAmounts({ ...amounts, [o.id]: e.target.value })} autoComplete="off" />
                </div>
              </div>
            ))}
          </div>
          <div className="small">Any amounts. They don’t have to add up to the gap.</div>
          <div className="grid-2">
            <button type="button" className="btn btn-ghost" onClick={() => setCustom(false)}>
              Back
            </button>
            <button type="submit" className="btn btn-primary btn-small" disabled={pending || customTotal === 0}>
              Add chip in{customTotal ? ` · ${formatRupiah(customTotal)}` : ''}
            </button>
          </div>
        </form>
      )}
      <div className="small">Or skip it: a week below target is fine too.</div>
    </section>
  );
}
