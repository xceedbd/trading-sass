import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { EmailVerificationBanner } from '@/components/email-verification-banner';
import { SiteHeader } from '@/components/site-header';
import { publicConfig } from '@/lib/config';
import './globals.css';
import { Providers } from './providers';

export const metadata: Metadata = {
  title: { default: publicConfig.appName, template: `%s · ${publicConfig.appName}` },
  description:
    'Smart-money chart analysis, trade signals and automated execution on your MT4/MT5 account.',
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-screen font-sans antialiased">
        <Providers>
          <SiteHeader />
          <EmailVerificationBanner />
          {children}
        </Providers>
      </body>
    </html>
  );
}
