/** "$49.00" from a decimal string, without turning money into floats for maths. */
export function formatUsd(amount: string): string {
  const [whole = '0', fraction = ''] = amount.split('.');
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `$${grouped}.${fraction.padEnd(2, '0').slice(0, 2)}`;
}

/** "9 Dec 2026" in the viewer's time zone. */
export function formatDate(iso: string | null): string {
  if (iso === null) return '—';
  return new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium' }).format(new Date(iso));
}

/** Only same-site paths are allowed as a post-login redirect. */
export function safeNextPath(next: string | null, fallback: string): string {
  if (next === null || !next.startsWith('/') || next.startsWith('//')) return fallback;
  return next;
}
