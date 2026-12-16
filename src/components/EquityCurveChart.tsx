import React, { useMemo, useState } from 'react';
import type { BacktestComparisonResult, BacktestMode } from '../types/trading';

interface EquityCurveChartProps {
  result: BacktestComparisonResult;
}

const MODE_COLORS: Record<BacktestMode, { stroke: string; label: string }> = {
  M15_ONLY: { stroke: '#94A3B8', label: 'Mode A: M15-Only' },
  M5_WITH_M15_CONTEXT: { stroke: '#3B82F6', label: 'Mode B: M5 Adaptive' },
  M15_WITH_M5_REFINEMENT: { stroke: '#10B981', label: 'Mode C: M15 + M5 Refinement' },
};

export const EquityCurveChart: React.FC<EquityCurveChartProps> = ({ result }) => {
  const [hoverXRatio, setHoverXRatio] = useState<number | null>(null);

  const chartData = useMemo(() => {
    const modes: BacktestMode[] = ['M15_ONLY', 'M5_WITH_M15_CONTEXT', 'M15_WITH_M5_REFINEMENT'];
    const t0 = result.overlapStart;
    const t1 = Math.max(t0 + 1, result.overlapEnd);
    const splitTime = t0 + (t1 - t0) * 0.65;

    let minBal = result.initialBalance;
    let maxBal = result.initialBalance;

    for (const m of modes) {
      for (const pt of result.modes[m].equityCurve) {
        if (pt.balance < minBal) minBal = pt.balance;
        if (pt.balance > maxBal) maxBal = pt.balance;
      }
    }

    const span = Math.max(250, maxBal - minBal);
    minBal -= span * 0.08;
    maxBal += span * 0.08;

    const width = 920;
    const height = 280;
    const padL = 68;
    const padR = 20;
    const padT = 18;
    const padB = 30;
    const plotW = width - padL - padR;
    const plotH = height - padT - padB;

    const toX = (t: number) => padL + ((t - t0) / (t1 - t0)) * plotW;
    const toY = (b: number) => padT + ((maxBal - b) / (maxBal - minBal)) * plotH;

    const paths: Record<BacktestMode, string> = {
      M15_ONLY: '',
      M5_WITH_M15_CONTEXT: '',
      M15_WITH_M5_REFINEMENT: '',
    };

    for (const m of modes) {
      const pts = [...result.modes[m].equityCurve];
      if (pts.length > 0 && pts[pts.length - 1].time < t1) {
        pts.push({
          time: t1,
          balance: pts[pts.length - 1].balance,
          drawdownPct: pts[pts.length - 1].drawdownPct,
          split: 'OUT_OF_SAMPLE',
        });
      }
      paths[m] = pts
        .map((pt, idx) => `${idx === 0 ? 'M' : 'L'} ${toX(pt.time).toFixed(1)} ${toY(pt.balance).toFixed(1)}`)
        .join(' ');
    }

    return {
      width,
      height,
      padL,
      padR,
      padT,
      padB,
      plotW,
      plotH,
      minBal,
      maxBal,
      splitX: toX(splitTime),
      paths,
      t0,
      t1,
    };
  }, [result]);

  const yTicks = [0, 0.25, 0.5, 0.75, 1].map((r) => {
    const val = chartData.maxBal - r * (chartData.maxBal - chartData.minBal);
    const y = chartData.padT + r * chartData.plotH;
    return { val, y };
  });

  const hoveredTime =
    hoverXRatio !== null ? chartData.t0 + hoverXRatio * (chartData.t1 - chartData.t0) : null;

  const getBalanceAtTime = (mode: BacktestMode, ts: number) => {
    const pts = result.modes[mode].equityCurve;
    let last = result.initialBalance;
    for (const pt of pts) {
      if (pt.time <= ts) last = pt.balance;
      else break;
    }
    return last;
  };

  return (
    <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Cumulative Walk-Forward Equity Curves
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Chronological 65% In-Sample / 35% Out-of-Sample validation · Includes spread + 0.5p slippage
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-4 text-xs">
          {(['M15_ONLY', 'M5_WITH_M15_CONTEXT', 'M15_WITH_M5_REFINEMENT'] as BacktestMode[]).map((m) => (
            <div key={m} className="flex items-center gap-1.5 text-slate-700 dark:text-slate-300">
              <span
                className="inline-block w-3 h-0.5 rounded-full"
                style={{ backgroundColor: MODE_COLORS[m].stroke }}
              />
              <span>{MODE_COLORS[m].label}</span>
            </div>
          ))}
        </div>
      </div>

      <div className="relative w-full">
        <svg
          viewBox={`0 0 ${chartData.width} ${chartData.height}`}
          className="w-full h-auto overflow-visible"
          onMouseMove={(e) => {
            const rect = e.currentTarget.getBoundingClientRect();
            const relX = ((e.clientX - rect.left) / rect.width) * chartData.width;
            const ratio = Math.max(0, Math.min(1, (relX - chartData.padL) / chartData.plotW));
            setHoverXRatio(ratio);
          }}
          onMouseLeave={() => setHoverXRatio(null)}
        >
          {/* OOS shaded region */}
          <rect
            x={chartData.splitX}
            y={chartData.padT}
            width={Math.max(0, chartData.padL + chartData.plotW - chartData.splitX)}
            height={chartData.plotH}
            fill="rgba(59, 130, 246, 0.05)"
          />

          {/* Horizontal Grid */}
          {yTicks.map((t, i) => (
            <g key={i}>
              <line
                x1={chartData.padL}
                y1={t.y}
                x2={chartData.padL + chartData.plotW}
                y2={t.y}
                stroke="currentColor"
                className="text-slate-200 dark:text-slate-800"
                strokeWidth={1}
              />
              <text
                x={chartData.padL - 8}
                y={t.y + 4}
                textAnchor="end"
                className="fill-slate-500 dark:fill-slate-400 text-[10px] font-mono tabular-nums"
              >
                ${Math.round(t.val).toLocaleString()}
              </text>
            </g>
          ))}

          {/* 65/35 Split Line */}
          <line
            x1={chartData.splitX}
            y1={chartData.padT}
            x2={chartData.splitX}
            y2={chartData.padT + chartData.plotH}
            stroke="#3B82F6"
            strokeDasharray="4 4"
            strokeWidth={1.2}
          />
          <text
            x={chartData.splitX - 6}
            y={chartData.padT + 12}
            textAnchor="end"
            className="fill-slate-500 dark:fill-slate-400 text-[10px] font-medium"
          >
            65% In-Sample
          </text>
          <text
            x={chartData.splitX + 6}
            y={chartData.padT + 12}
            textAnchor="start"
            className="fill-blue-500 text-[10px] font-medium"
          >
            35% Out-of-Sample
          </text>

          {/* Equity Paths */}
          {(['M15_ONLY', 'M5_WITH_M15_CONTEXT', 'M15_WITH_M5_REFINEMENT'] as BacktestMode[]).map((m) => (
            <path
              key={m}
              d={chartData.paths[m]}
              fill="none"
              stroke={MODE_COLORS[m].stroke}
              strokeWidth={m === 'M15_ONLY' ? 1.8 : 2.3}
              strokeLinejoin="round"
            />
          ))}

          {/* Hover Vertical Line */}
          {hoverXRatio !== null && (
            <line
              x1={chartData.padL + hoverXRatio * chartData.plotW}
              y1={chartData.padT}
              x2={chartData.padL + hoverXRatio * chartData.plotW}
              y2={chartData.padT + chartData.plotH}
              stroke="#94A3B8"
              strokeDasharray="3 3"
              strokeWidth={1}
            />
          )}

          {/* Start & End Dates */}
          <text
            x={chartData.padL}
            y={chartData.height - 6}
            textAnchor="start"
            className="fill-slate-500 dark:fill-slate-400 text-[10px] font-mono"
          >
            {new Date(chartData.t0).toISOString().slice(0, 10)}
          </text>
          <text
            x={chartData.padL + chartData.plotW}
            y={chartData.height - 6}
            textAnchor="end"
            className="fill-slate-500 dark:fill-slate-400 text-[10px] font-mono"
          >
            {new Date(chartData.t1).toISOString().slice(0, 10)}
          </text>
        </svg>

        {hoveredTime !== null && (
          <div className="mt-2 flex flex-wrap items-center justify-between gap-3 text-xs font-mono tabular-nums text-slate-600 dark:text-slate-300 border-t border-slate-200 dark:border-slate-800 pt-2">
            <span>{new Date(hoveredTime).toISOString().slice(0, 16).replace('T', ' ')} UTC</span>
            <div className="flex flex-wrap items-center gap-4">
              {(['M15_ONLY', 'M5_WITH_M15_CONTEXT', 'M15_WITH_M5_REFINEMENT'] as BacktestMode[]).map((m) => (
                <span key={m} style={{ color: MODE_COLORS[m].stroke }}>
                  {MODE_COLORS[m].label.split(':')[0]}: ${getBalanceAtTime(m, hoveredTime).toLocaleString(undefined, { maximumFractionDigits: 0 })}
                </span>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
