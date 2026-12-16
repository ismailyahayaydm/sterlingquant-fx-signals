import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ZoomIn, ZoomOut, RotateCcw } from 'lucide-react';
import type {
  Candle,
  FairValueGap,
  LiquiditySweep,
  LiveQuote,
  OrderBlockZone,
  PairSymbol,
  Timeframe,
  TradeSignal,
} from '../types/trading';

interface CandlestickChartProps {
  pair: PairSymbol;
  timeframe: Timeframe;
  onTimeframeChange: (tf: Timeframe) => void;
  candles: Candle[];
  quote: LiveQuote;
  ema50H4: number[];
  ema200H4: number[];
  activeZone: OrderBlockZone | null;
  activeFvg: FairValueGap | null;
  sweep: LiquiditySweep | null;
  activeSignal: TradeSignal | null;
  isDark: boolean;
}

const TIMEFRAMES: Timeframe[] = ['M5', 'M15', 'H1', 'H4'];

function formatPrice(pair: PairSymbol, val: number): string {
  const decimals = pair === 'USD/JPY' ? 3 : 5;
  return Number.isFinite(val) ? val.toFixed(decimals) : '—';
}

function formatUtcShort(ts: number, tf: Timeframe): string {
  const d = new Date(ts);
  const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(d.getUTCDate()).padStart(2, '0');
  const hh = String(d.getUTCHours()).padStart(2, '0');
  const min = String(d.getUTCMinutes()).padStart(2, '0');
  return tf === 'H4' || tf === 'H1' ? `${mm}/${dd} ${hh}:${min}` : `${hh}:${min}`;
}

export const CandlestickChart: React.FC<CandlestickChartProps> = ({
  pair,
  timeframe,
  onTimeframeChange,
  candles,
  quote,
  ema50H4,
  ema200H4,
  activeZone,
  activeFvg,
  sweep,
  activeSignal,
  isDark,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [size, setSize] = useState({ width: 900, height: 420 });
  const [visibleCount, setVisibleCount] = useState(84);
  const [panOffset, setPanOffset] = useState(0);
  const [showSmcOverlays, setShowSmcOverlays] = useState(true);
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const [hoverY, setHoverY] = useState<number | null>(null);
  const dragRef = useRef<{ active: boolean; startX: number; startOffset: number }>({
    active: false,
    startX: 0,
    startOffset: 0,
  });

  useEffect(() => {
    setPanOffset(0);
    setHoverIdx(null);
  }, [pair, timeframe]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const obs = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const w = Math.max(320, Math.floor(entry.contentRect.width));
        const h = Math.max(340, Math.min(480, Math.floor(w * 0.46)));
        setSize({ width: w, height: h });
      }
    });
    obs.observe(el);
    return () => obs.disconnect();
  }, []);

  const visibleSlice = useMemo(() => {
    if (candles.length === 0) return { slice: [] as Candle[], startIndex: 0 };
    const count = Math.min(candles.length, Math.max(24, visibleCount));
    const maxOffset = Math.max(0, candles.length - count);
    const clampedOffset = Math.min(maxOffset, Math.max(0, panOffset));
    const endIdx = candles.length - clampedOffset;
    const startIdx = Math.max(0, endIdx - count);
    return { slice: candles.slice(startIdx, endIdx), startIndex: startIdx };
  }, [candles, visibleCount, panOffset]);

  const hoveredCandle =
    hoverIdx !== null && hoverIdx >= 0 && hoverIdx < visibleSlice.slice.length
      ? visibleSlice.slice[hoverIdx]
      : visibleSlice.slice[visibleSlice.slice.length - 1] ?? null;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = window.devicePixelRatio || 1;
    canvas.width = size.width * dpr;
    canvas.height = size.height * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const padLeft = 12;
    const padRight = 74;
    const padTop = 18;
    const padBottom = 28;
    const plotW = size.width - padLeft - padRight;
    const plotH = size.height - padTop - padBottom;

    // Background
    ctx.fillStyle = isDark ? '#0E1626' : '#FFFFFF';
    ctx.fillRect(0, 0, size.width, size.height);

    const bars = visibleSlice.slice;
    if (bars.length === 0) {
      ctx.fillStyle = isDark ? '#94A3B8' : '#64748B';
      ctx.font = '13px "DM Sans", sans-serif';
      ctx.fillText('Loading market candles...', padLeft + 16, padTop + 32);
      return;
    }

    let minP = Infinity;
    let maxP = -Infinity;
    for (const b of bars) {
      if (b.low < minP) minP = b.low;
      if (b.high > maxP) maxP = b.high;
    }
    if (quote.mid > 0) {
      minP = Math.min(minP, quote.bid);
      maxP = Math.max(maxP, quote.ask);
    }
    if (showSmcOverlays && activeSignal) {
      minP = Math.min(minP, activeSignal.stopLoss, activeSignal.takeProfit1, activeSignal.takeProfit2);
      maxP = Math.max(maxP, activeSignal.stopLoss, activeSignal.takeProfit1, activeSignal.takeProfit2);
    }
    const range = Math.max(maxP - minP, pair === 'USD/JPY' ? 0.05 : 0.0005);
    minP -= range * 0.08;
    maxP += range * 0.08;
    const totalRange = maxP - minP;

    const priceToY = (p: number) => padTop + ((maxP - p) / totalRange) * plotH;
    const yToPrice = (y: number) => maxP - ((y - padTop) / plotH) * totalRange;
    const stepX = plotW / bars.length;
    const bodyW = Math.max(2, Math.min(12, stepX * 0.64));

    // Grid lines & right price axis
    const gridRows = 6;
    ctx.strokeStyle = isDark ? 'rgba(148, 163, 184, 0.08)' : 'rgba(15, 23, 42, 0.07)';
    ctx.lineWidth = 1;
    ctx.font = '11px "JetBrains Mono", monospace';
    ctx.fillStyle = isDark ? '#94A3B8' : '#64748B';
    ctx.textAlign = 'left';

    for (let i = 0; i <= gridRows; i++) {
      const y = Math.round(padTop + (plotH / gridRows) * i) + 0.5;
      ctx.beginPath();
      ctx.moveTo(padLeft, y);
      ctx.lineTo(padLeft + plotW, y);
      ctx.stroke();

      const p = yToPrice(y);
      ctx.fillText(formatPrice(pair, p), padLeft + plotW + 8, y + 4);
    }

    // Bottom time ticks
    const tickCount = Math.min(6, bars.length);
    const tickStep = Math.max(1, Math.floor(bars.length / tickCount));
    ctx.textAlign = 'center';
    for (let i = 0; i < bars.length; i += tickStep) {
      const x = padLeft + i * stepX + stepX / 2;
      ctx.strokeStyle = isDark ? 'rgba(148, 163, 184, 0.06)' : 'rgba(15, 23, 42, 0.05)';
      ctx.beginPath();
      ctx.moveTo(x, padTop);
      ctx.lineTo(x, padTop + plotH);
      ctx.stroke();

      ctx.fillStyle = isDark ? '#94A3B8' : '#64748B';
      ctx.fillText(formatUtcShort(bars[i].time, timeframe), x, padTop + plotH + 17);
    }

    // SMC Overlays: H1 Fresh Order Block Band
    if (showSmcOverlays && activeZone) {
      const yTop = Math.max(padTop, priceToY(activeZone.high));
      const yBot = Math.min(padTop + plotH, priceToY(activeZone.low));
      if (yBot > yTop) {
        ctx.fillStyle =
          activeZone.direction === 'BUY'
            ? 'rgba(16, 185, 129, 0.12)'
            : 'rgba(239, 68, 68, 0.12)';
        ctx.fillRect(padLeft, yTop, plotW, yBot - yTop);
        ctx.strokeStyle =
          activeZone.direction === 'BUY'
            ? 'rgba(16, 185, 129, 0.45)'
            : 'rgba(239, 68, 68, 0.45)';
        ctx.setLineDash([4, 4]);
        ctx.strokeRect(padLeft, yTop, plotW, yBot - yTop);
        ctx.setLineDash([]);

        ctx.fillStyle = activeZone.direction === 'BUY' ? '#10B981' : '#EF4444';
        ctx.font = '600 10px "JetBrains Mono", monospace';
        ctx.textAlign = 'left';
        ctx.fillText(
          `H1 ${activeZone.direction} OB (${activeZone.impulseAtrRatio}x ATR)`,
          padLeft + 8,
          Math.max(padTop + 12, yTop + 12)
        );
      }
    }

    // SMC Overlays: Fair Value Gap Box
    if (showSmcOverlays && activeFvg) {
      const yTop = Math.max(padTop, priceToY(activeFvg.top));
      const yBot = Math.min(padTop + plotH, priceToY(activeFvg.bottom));
      if (yBot > yTop) {
        ctx.fillStyle = 'rgba(59, 130, 246, 0.14)';
        ctx.fillRect(padLeft + plotW * 0.35, yTop, plotW * 0.65, yBot - yTop);
        const midY = priceToY(activeFvg.midpoint);
        ctx.strokeStyle = '#3B82F6';
        ctx.setLineDash([3, 3]);
        ctx.beginPath();
        ctx.moveTo(padLeft + plotW * 0.35, midY);
        ctx.lineTo(padLeft + plotW, midY);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = '#60A5FA';
        ctx.font = '600 10px "JetBrains Mono", monospace';
        ctx.textAlign = 'right';
        ctx.fillText(
          `${activeFvg.timeframe} FVG 50%`,
          padLeft + plotW - 6,
          Math.max(padTop + 12, midY - 4)
        );
      }
    }

    // H4 EMA 50 / EMA 200 Lines when viewing H4
    if (showSmcOverlays && timeframe === 'H4' && ema50H4.length > 0 && ema200H4.length > 0) {
      const drawEma = (series: number[], color: string) => {
        const offset = Math.max(0, candles.length - series.length);
        ctx.strokeStyle = color;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        let started = false;
        for (let i = 0; i < bars.length; i++) {
          const globalIdx = visibleSlice.startIndex + i;
          const sIdx = globalIdx - offset;
          if (sIdx < 0 || sIdx >= series.length) continue;
          const x = padLeft + i * stepX + stepX / 2;
          const y = priceToY(series[sIdx]);
          if (!started) {
            ctx.moveTo(x, y);
            started = true;
          } else {
            ctx.lineTo(x, y);
          }
        }
        ctx.stroke();
      };
      drawEma(ema50H4, '#3B82F6');
      drawEma(ema200H4, '#F59E0B');
    }

    // Candlesticks
    for (let i = 0; i < bars.length; i++) {
      const c = bars[i];
      const cx = padLeft + i * stepX + stepX / 2;
      const isBull = c.close >= c.open;
      const color = isBull ? '#10B981' : '#EF4444';
      const yHigh = priceToY(c.high);
      const yLow = priceToY(c.low);
      const yOpen = priceToY(c.open);
      const yClose = priceToY(c.close);

      // Wick
      ctx.strokeStyle = color;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(cx, yHigh);
      ctx.lineTo(cx, yLow);
      ctx.stroke();

      // Body
      const bodyTop = Math.min(yOpen, yClose);
      const bodyH = Math.max(1.5, Math.abs(yClose - yOpen));
      ctx.fillStyle = color;
      ctx.fillRect(cx - bodyW / 2, bodyTop, bodyW, bodyH);
    }

    // Liquidity Sweep Marker
    if (showSmcOverlays && sweep) {
      const sweepBarIdx = bars.findIndex((b) => Math.abs(b.time - sweep.timestamp) <= 15 * 60 * 1000);
      if (sweepBarIdx !== -1) {
        const sx = padLeft + sweepBarIdx * stepX + stepX / 2;
        const sy = priceToY(sweep.wickExtreme);
        ctx.fillStyle = '#F59E0B';
        ctx.beginPath();
        ctx.arc(sx, sy, 4, 0, Math.PI * 2);
        ctx.fill();
        ctx.font = '600 10px "JetBrains Mono", monospace';
        ctx.textAlign = 'center';
        ctx.fillText('SWEEP', sx, sweep.direction === 'BUY' ? sy + 14 : sy - 8);
      }
    }

    // Active Signal Price Levels
    if (showSmcOverlays && activeSignal) {
      const drawLevel = (price: number, label: string, color: string) => {
        const y = priceToY(price);
        if (y < padTop || y > padTop + plotH) return;
        ctx.strokeStyle = color;
        ctx.lineWidth = 1.2;
        ctx.setLineDash([5, 4]);
        ctx.beginPath();
        ctx.moveTo(padLeft, y);
        ctx.lineTo(padLeft + plotW, y);
        ctx.stroke();
        ctx.setLineDash([]);

        ctx.fillStyle = color;
        ctx.font = '600 10px "JetBrains Mono", monospace';
        ctx.textAlign = 'left';
        ctx.fillText(`${label} ${formatPrice(pair, price)}`, padLeft + 8, y - 4);
      };

      drawLevel(activeSignal.entryPrice, 'ENTRY', '#3B82F6');
      drawLevel(
        activeSignal.activeStopLoss,
        activeSignal.status === 'TP1_BE' ? 'BE SL' : 'SL',
        '#EF4444'
      );
      drawLevel(activeSignal.takeProfit1, 'TP1 1.5R', '#10B981');
      drawLevel(activeSignal.takeProfit2, 'TP2 3.0R', '#059669');
    }

    // Live Spot Price Line + Right-Axis Tag
    if (quote.mid > 0) {
      const yLive = priceToY(quote.mid);
      if (yLive >= padTop && yLive <= padTop + plotH) {
        ctx.strokeStyle = isDark ? 'rgba(226, 232, 240, 0.5)' : 'rgba(15, 23, 42, 0.45)';
        ctx.lineWidth = 1;
        ctx.setLineDash([2, 3]);
        ctx.beginPath();
        ctx.moveTo(padLeft, yLive);
        ctx.lineTo(padLeft + plotW, yLive);
        ctx.stroke();
        ctx.setLineDash([]);

        ctx.fillStyle = '#2563EB';
        ctx.fillRect(padLeft + plotW + 2, yLive - 9, padRight - 6, 18);
        ctx.fillStyle = '#FFFFFF';
        ctx.font = '600 10px "JetBrains Mono", monospace';
        ctx.textAlign = 'left';
        ctx.fillText(formatPrice(pair, quote.mid), padLeft + plotW + 6, yLive + 4);
      }
    }

    // Interactive Crosshair
    if (hoverIdx !== null && hoverIdx >= 0 && hoverIdx < bars.length) {
      const hx = padLeft + hoverIdx * stepX + stepX / 2;
      ctx.strokeStyle = isDark ? 'rgba(148, 163, 184, 0.35)' : 'rgba(71, 85, 105, 0.35)';
      ctx.lineWidth = 1;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(hx, padTop);
      ctx.lineTo(hx, padTop + plotH);
      if (hoverY !== null && hoverY >= padTop && hoverY <= padTop + plotH) {
        ctx.moveTo(padLeft, hoverY);
        ctx.lineTo(padLeft + plotW, hoverY);
      }
      ctx.stroke();
      ctx.setLineDash([]);
    }
  }, [
    size,
    visibleSlice,
    candles,
    pair,
    timeframe,
    quote,
    ema50H4,
    ema200H4,
    activeZone,
    activeFvg,
    sweep,
    activeSignal,
    showSmcOverlays,
    hoverIdx,
    hoverY,
    isDark,
  ]);

  const handleMouseMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;

    if (dragRef.current.active) {
      const dx = e.clientX - dragRef.current.startX;
      const plotW = size.width - 12 - 74;
      const stepX = plotW / Math.max(1, visibleSlice.slice.length);
      const barShift = Math.round(dx / stepX);
      const maxOffset = Math.max(0, candles.length - visibleCount);
      setPanOffset(Math.min(maxOffset, Math.max(0, dragRef.current.startOffset + barShift)));
      return;
    }

    const plotW = size.width - 12 - 74;
    if (x < 12 || x > 12 + plotW) {
      setHoverIdx(null);
      setHoverY(null);
      return;
    }
    const idx = Math.floor(((x - 12) / plotW) * visibleSlice.slice.length);
    setHoverIdx(Math.max(0, Math.min(visibleSlice.slice.length - 1, idx)));
    setHoverY(y);
  };

  const handleWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    const delta = e.deltaY > 0 ? 10 : -10;
    setVisibleCount((prev) => Math.max(24, Math.min(200, prev + delta)));
  };

  return (
    <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] overflow-hidden">
      {/* Chart Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 border-b border-slate-200 dark:border-slate-800">
        <div className="flex items-center gap-4 min-w-0">
          <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800/80">
            {TIMEFRAMES.map((tf) => (
              <button
                key={tf}
                type="button"
                onClick={() => onTimeframeChange(tf)}
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  timeframe === tf
                    ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {tf}
              </button>
            ))}
          </div>

          {hoveredCandle && (
            <div className="hidden lg:flex items-center gap-3 text-xs font-mono tabular-nums text-slate-600 dark:text-slate-400">
              <span>O {formatPrice(pair, hoveredCandle.open)}</span>
              <span>H {formatPrice(pair, hoveredCandle.high)}</span>
              <span>L {formatPrice(pair, hoveredCandle.low)}</span>
              <span>C {formatPrice(pair, hoveredCandle.close)}</span>
              <span className="text-slate-400 dark:text-slate-500">
                {formatUtcShort(hoveredCandle.time, timeframe)} UTC
              </span>
            </div>
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setShowSmcOverlays((v) => !v)}
            className={`px-2.5 py-1 rounded-md text-xs font-medium border transition-colors whitespace-nowrap shrink-0 ${
              showSmcOverlays
                ? 'border-blue-500/40 bg-blue-500/10 text-blue-600 dark:text-blue-400'
                : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400'
            }`}
          >
            SMC Overlays
          </button>
          <button
            type="button"
            onClick={() => setVisibleCount((v) => Math.max(24, v - 16))}
            aria-label="Zoom In"
            className="p-1.5 rounded-md border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setVisibleCount((v) => Math.min(200, v + 16))}
            aria-label="Zoom Out"
            className="p-1.5 rounded-md border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => {
              setVisibleCount(84);
              setPanOffset(0);
            }}
            aria-label="Reset View"
            className="p-1.5 rounded-md border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Canvas Viewport */}
      <div ref={containerRef} className="w-full relative select-none">
        <canvas
          ref={canvasRef}
          style={{ width: size.width, height: size.height }}
          onMouseDown={(e) => {
            dragRef.current = { active: true, startX: e.clientX, startOffset: panOffset };
          }}
          onMouseUp={() => {
            dragRef.current.active = false;
          }}
          onMouseLeave={() => {
            dragRef.current.active = false;
            setHoverIdx(null);
            setHoverY(null);
          }}
          onMouseMove={handleMouseMove}
          onWheel={handleWheel}
          className="block cursor-crosshair"
        />
      </div>
    </div>
  );
};
