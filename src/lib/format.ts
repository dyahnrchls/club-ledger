/** 1070000 → "Rp 1.070.000" (Indonesian thousands separator). */
export function formatRupiah(amount: number): string {
  const sign = amount < 0 ? '-' : '';
  const digits = Math.abs(Math.trunc(amount)).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return `${sign}Rp ${digits}`;
}

/** 20000 → "20k", 27500 → "27.5k", 500 → "Rp 500". */
export function formatK(amount: number): string {
  if (Math.abs(amount) < 1000) return formatRupiah(amount);
  return `${Number((amount / 1000).toFixed(1))}k`;
}

/** "2026-12-12" → "Sat, 12 Dec". Dates are calendar days, so they're read as UTC. */
export function formatDay(isoDate: string): string {
  const date = new Date(`${isoDate.slice(0, 10)}T00:00:00Z`);
  const weekday = date.toLocaleDateString('en-GB', { weekday: 'short', timeZone: 'UTC' });
  const dayMonth = date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
  return `${weekday}, ${dayMonth}`;
}

/** Today's calendar day in the club's time zone, as ISO "2026-12-11". */
export function todayIn(timeZone = 'Asia/Jakarta', now = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** "2026-12" → "December 2026". */
export function formatMonth(month: string): string {
  return `${MONTH_NAMES[Number(month.slice(5, 7)) - 1]} ${month.slice(0, 4)}`;
}
