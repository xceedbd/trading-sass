import type { MySymbolsDto, SymbolDto } from '@app/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { PairPicker } from '@/app/symbols/my-symbols-view';
import { fromMine, toggleStyle, togglePair, toUpdate } from '@/lib/symbols/selection';

const mine = (over: Partial<MySymbolsDto> = {}): MySymbolsDto => ({
  active: true,
  plan: { code: 'STARTER', name: 'Starter', maxSymbols: 2, allowedStyles: ['DAY', 'SWING'] },
  mustChoose: false,
  symbols: [
    { symbolId: 'a', name: 'EURUSD', styles: ['DAY'], activeStyles: ['DAY'], entitled: true },
  ],
  ...over,
});

const symbol = (id: string, name: string): SymbolDto => ({
  id,
  name,
  description: null,
  assetClass: 'FX',
  digits: 5,
  pipSize: '0.0001',
  contractSize: '100000',
  feedSymbol: `${name}m`,
  isActive: true,
  sortOrder: 0,
});

describe('pair selection', () => {
  it('adds pairs with the plan styles up to the limit, and removes them', () => {
    let s = fromMine(mine());
    s = togglePair(s, 'b', 2, ['DAY', 'SWING']);
    expect(toUpdate(s)).toEqual({
      symbols: [
        { symbolId: 'a', styles: ['DAY'] },
        { symbolId: 'b', styles: ['DAY', 'SWING'] },
      ],
    });
    expect(togglePair(s, 'c', 2, ['DAY']).has('c')).toBe(false);
    expect(togglePair(s, 'a', 2, ['DAY']).has('a')).toBe(false);
  });

  it('toggles styles but never leaves a pair with none', () => {
    const s = fromMine(mine());
    expect(toggleStyle(s, 'a', 'SWING').get('a')).toEqual(['DAY', 'SWING']);
    expect(toggleStyle(s, 'a', 'DAY').get('a')).toEqual(['DAY']);
    expect(toggleStyle(s, 'zz', 'DAY')).toBe(s);
  });
});

describe('PairPicker', () => {
  const render = (data: MySymbolsDto) =>
    renderToStaticMarkup(
      <QueryClientProvider client={new QueryClient()}>
        <PairPicker mine={data} symbols={[symbol('a', 'EURUSD'), symbol('b', 'XAUUSD')]} />
      </QueryClientProvider>,
    );

  it('shows the limit and the chosen pairs', () => {
    const html = render(mine());
    expect(html).toContain('1 of 2 pairs chosen');
    expect(html).toContain('Day trading');
  });

  it('asks a downgraded user to choose and marks pairs without signals', () => {
    const html = render(
      mine({
        mustChoose: true,
        plan: { code: 'S', name: 'Starter', maxSymbols: 1, allowedStyles: ['DAY'] },
        symbols: [
          { symbolId: 'a', name: 'EURUSD', styles: ['DAY'], activeStyles: ['DAY'], entitled: true },
          { symbolId: 'b', name: 'XAUUSD', styles: ['DAY'], activeStyles: [], entitled: false },
        ],
      }),
    );
    expect(html).toContain('Choose which pairs to keep');
    expect(html).toContain('No signals: over your plan limit');
  });

  it('sends users without a plan to pricing', () => {
    expect(render(mine({ active: false, plan: null, symbols: [] }))).toContain('No active plan');
  });
});
