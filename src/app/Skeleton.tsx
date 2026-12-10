import type { CSSProperties, ReactNode } from 'react';
import { BackLink } from './BackLink.tsx';

/** One grey block standing in for text or a number while the page loads. */
export function Bone({ w = '100%', h = 14, style }: { w?: number | string; h?: number; style?: CSSProperties }) {
  return <span className="bone" style={{ width: w, height: h, ...style }} />;
}

/** A list card with `rows` rows: a name and a detail on the left, a value on the right. */
export function ListSkeleton({ rows }: { rows: number }) {
  return (
    <ul className="list card">
      {Array.from({ length: rows }, (_, i) => (
        <li key={i} className="list-row">
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6, flexGrow: 1 }}>
            <Bone w={`${55 - (i % 3) * 10}%`} />
            <Bone w="30%" h={11} />
          </div>
          <Bone w={64} />
        </li>
      ))}
    </ul>
  );
}

/** The page frame every skeleton shares, announced to screen readers as loading. */
export function SkeletonScreen({ label, back, children }: { label: string; back?: string; children: ReactNode }) {
  return (
    <main className="screen" aria-busy="true">
      <span className="visually-hidden" role="status">
        Loading {label}…
      </span>
      {back !== undefined && (
        <div className="topbar" style={{ justifyContent: 'flex-start' }}>
          <BackLink href={back} />
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8, flexGrow: 1 }}>
            <Bone w="50%" h={22} />
            <Bone w="35%" h={12} />
          </div>
        </div>
      )}
      {children}
    </main>
  );
}
