import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import HomePage from '@/app/page';
import { Providers } from '@/app/providers';

describe('home page', () => {
  it('renders the headline, the three trading styles and the owner rules', () => {
    const html = renderToString(
      <Providers>
        <HomePage />
      </Providers>,
    );
    expect(html).toContain('Smart-money signals');
    for (const label of ['Scalping', 'Day trading', 'Swing trading']) expect(html).toContain(label);
    expect(html).toContain('at least <!-- -->3<!-- --> confluences');
    expect(html).toContain('Checking…');
  });
});
