'use client';

import type { SignalCandleDto } from '@app/shared';
import {
  CandlestickSeries,
  createChart,
  LineStyle,
  type IChartApi,
  type UTCTimestamp,
} from 'lightweight-charts';
import { useEffect, useRef } from 'react';
import type { ChartLevel } from '@/lib/signals/chart-levels';

/**
 * Candles with the signal's levels (TradingView Lightweight Charts). Prices
 * become numbers only here, for drawing; no maths is done on them.
 */
export function SignalChart({
  candles,
  levels,
  digits,
}: {
  candles: SignalCandleDto[];
  levels: ChartLevel[];
  digits: number;
}) {
  const container = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = container.current;
    if (el === null) return;
    const chart: IChartApi = createChart(el, {
      autoSize: true,
      layout: { background: { color: 'transparent' }, textColor: '#64748b' },
      grid: { vertLines: { visible: false }, horzLines: { color: '#e2e8f0' } },
      timeScale: { timeVisible: true },
    });
    const series = chart.addSeries(CandlestickSeries, {
      upColor: '#16a34a',
      downColor: '#dc2626',
      wickUpColor: '#16a34a',
      wickDownColor: '#dc2626',
      borderVisible: false,
      priceFormat: { type: 'price', precision: digits, minMove: 1 / 10 ** digits },
    });
    series.setData(
      candles.map((c) => ({
        time: c.time as UTCTimestamp,
        open: Number(c.open),
        high: Number(c.high),
        low: Number(c.low),
        close: Number(c.close),
      })),
    );
    for (const level of levels) {
      series.createPriceLine({
        price: Number(level.price),
        color: level.color,
        lineWidth: 1,
        lineStyle: level.dashed ? LineStyle.Dashed : LineStyle.Solid,
        axisLabelVisible: true,
        title: level.title,
      });
    }
    chart.timeScale().fitContent();
    return () => {
      chart.remove();
    };
  }, [candles, levels, digits]);

  return <div ref={container} className="h-96 w-full" data-testid="signal-chart" />;
}
