import type { ReactNode } from 'react';

export default function AuthLayout({ children }: { children: ReactNode }) {
  return <main className="mx-auto flex max-w-md flex-col px-6 py-12">{children}</main>;
}
