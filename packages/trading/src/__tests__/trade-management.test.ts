import { describe, expect, it } from 'vitest';
import { TradeManagementPolicy, type LivePosition, type ManagedTrade } from '../index.js';

const rules = { minVolume: '0.01', volumeStep: '0.01', tickSize: '0.00001' };
const buy: ManagedTrade = {
  direction: 'BUY',
  entry: '1.08000',
  initialStopLoss: '1.07800', // 1R = 20 pips, 1:2 at 1.08400
  lot: '0.25',
  tp1Hit: false,
};
const SPREAD = '0.00012';

/**
 * Replays a price path against a simulated broker position: applies each
 * plan the way the trade manager does, and records what was sent.
 */
function simulate(trade: ManagedTrade, path: string[], startSl: string) {
  const position: LivePosition = { volume: trade.lot, currentPrice: '0', stopLoss: startSl };
  let tp1Hit = trade.tp1Hit;
  const actions: string[] = [];
  for (const price of path) {
    position.currentPrice = price;
    const plan = TradeManagementPolicy.plan({ ...trade, tp1Hit }, position, SPREAD, rules);
    if (plan.tp1Reached && !tp1Hit) {
      tp1Hit = true;
      actions.push(`tp1@${price}`);
    }
    if (plan.closeVolume !== null) {
      position.volume = (Number(position.volume) - Number(plan.closeVolume)).toFixed(2);
      actions.push(`close ${plan.closeVolume}`);
    }
    if (plan.stopLoss !== null) {
      position.stopLoss = plan.stopLoss;
      actions.push(`sl ${plan.stopLoss}`);
    }
  }
  return { actions, position };
}

describe('TradeManagementPolicy (50% at 1:2, SL to entry + spread)', () => {
  it('does nothing before 1:2', () => {
    const { actions } = simulate(buy, ['1.08100', '1.08399', '1.07900'], '1.07800');
    expect(actions).toEqual([]);
  });

  it('closes half once and moves the SL to entry + spread when a buy reaches 1:2', () => {
    const { actions, position } = simulate(
      buy,
      ['1.08200', '1.08400', '1.08500', '1.08450', '1.08600'],
      '1.07800',
    );
    expect(actions).toEqual(['tp1@1.08400', 'close 0.12', 'sl 1.08012']);
    expect(position).toMatchObject({ volume: '0.13', stopLoss: '1.08012' });
  });

  it('keeps managing after price comes back below 1:2 (TP1 stays reached)', () => {
    const plan = TradeManagementPolicy.plan(
      { ...buy, tp1Hit: true },
      { volume: '0.25', currentPrice: '1.08300', stopLoss: '1.07800' },
      SPREAD,
      rules,
    );
    expect(plan).toMatchObject({ tp1Reached: true, closeVolume: '0.12', stopLoss: '1.08012' });
  });

  it('mirrors the rule for a sell (SL below entry by the spread, rounded on the tick grid)', () => {
    const sell: ManagedTrade = {
      direction: 'SELL',
      entry: '150.250',
      initialStopLoss: '150.750', // 1R = 0.5, 1:2 at 149.250
      lot: '1.00',
      tp1Hit: false,
    };
    const plan = TradeManagementPolicy.plan(
      sell,
      { volume: '1', currentPrice: '149.200', stopLoss: '150.750' },
      '0.0125',
      { minVolume: '0.01', volumeStep: '0.01', tickSize: '0.001' },
    );
    expect(plan).toEqual({
      tp1Price: '149.25',
      tp1Reached: true,
      closeVolume: '0.5',
      stopLoss: '150.237',
      partialSkipped: false,
    });
  });

  it('only moves the SL when the lot is below 2 x min lot', () => {
    const { actions } = simulate({ ...buy, lot: '0.01' }, ['1.08450'], '1.07800');
    expect(actions).toEqual(['tp1@1.08450', 'sl 1.08012']);
    const plan = TradeManagementPolicy.plan(
      { ...buy, lot: '0.01' },
      { volume: '0.01', currentPrice: '1.08450', stopLoss: null },
      SPREAD,
      rules,
    );
    expect(plan.partialSkipped).toBe(true);
  });

  it('rounds the half down to the lot step', () => {
    const plan = TradeManagementPolicy.plan(
      { ...buy, lot: '0.03' },
      { volume: '0.03', currentPrice: '1.08400', stopLoss: '1.07800' },
      SPREAD,
      rules,
    );
    expect(plan.closeVolume).toBe('0.01');
  });

  it('treats an already smaller position as done and never moves the SL backwards', () => {
    const plan = TradeManagementPolicy.plan(
      { ...buy, tp1Hit: true },
      { volume: '0.13', currentPrice: '1.08500', stopLoss: '1.08100' },
      SPREAD,
      rules,
    );
    expect(plan).toMatchObject({ closeVolume: null, stopLoss: null });
  });

  it('waits when price is back below break-even (MT would refuse the stop)', () => {
    const plan = TradeManagementPolicy.plan(
      { ...buy, tp1Hit: true },
      { volume: '0.13', currentPrice: '1.08005', stopLoss: '1.07800' },
      SPREAD,
      rules,
    );
    expect(plan.stopLoss).toBeNull();
  });

  it('never manages a trade without a stop distance', () => {
    const plan = TradeManagementPolicy.plan(
      { ...buy, initialStopLoss: buy.entry },
      { volume: '0.25', currentPrice: '1.09', stopLoss: null },
      SPREAD,
      rules,
    );
    expect(plan).toMatchObject({ tp1Reached: false, closeVolume: null, stopLoss: null });
  });
});
