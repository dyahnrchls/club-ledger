import Link from 'next/link';

export function BackLink({ href = '/' }: { href?: string }) {
  return (
    <Link href={href} aria-label="Back" className="back">
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M15 6l-6 6 6 6" />
      </svg>
    </Link>
  );
}
