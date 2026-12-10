import Link from 'next/link';

const LINKS = [
  { href: '/admin', label: 'Dashboard' },
  { href: '/admin/users', label: 'Users' },
  { href: '/admin/symbols', label: 'Symbols' },
  { href: '/admin/engine', label: 'Engine' },
  { href: '/admin/backtests', label: 'Backtests' },
  { href: '/admin/audit', label: 'Audit log' },
] as const;

/** Links between the admin pages. */
export function AdminNav({ current }: { current: (typeof LINKS)[number]['href'] }) {
  return (
    <nav aria-label="Admin" className="flex gap-4 text-sm">
      {LINKS.map((l) => (
        <Link
          key={l.href}
          href={l.href}
          aria-current={l.href === current ? 'page' : undefined}
          className={
            l.href === current ? 'font-semibold text-text' : 'text-text-muted hover:text-text'
          }
        >
          {l.label}
        </Link>
      ))}
    </nav>
  );
}
