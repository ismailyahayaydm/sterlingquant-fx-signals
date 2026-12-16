import React, { useEffect, useState } from 'react';
import { Download, Play } from 'lucide-react';
import { EquityCurveChart } from './EquityCurveChart';
import type { BacktestComparisonResult, BacktestMode, PairSymbol } from '../types/trading';

const ALL_PAIRS: PairSymbol[] = ['GBP/USD', 'EUR/USD', 'USD/JPY', 'USD/CAD', 'AUD/USD'];
const MODES: BacktestMode[] = ['M15_ONLY', 'M5_WITH_M15_CONTEXT', 'M15_WITH_M5_REFINEMENT'];

interface BacktestViewProps {
  defaultBalance?: number;
  defaultRiskPct?: number;
  defaultSpreadMultiplier?: number;
}

export const BacktestView: React.FC<BacktestViewProps> = ({
  defaultBalance = 25000,
  defaultRiskPct = 1.0,
  defaultSpreadMultiplier = 1.0,
}) => {
  const [selectedPairs, setSelectedPairs] = useState<PairSymbol[]>(ALL_PAIRS);
  const [initialBalance, setInitialBalance] = useState(defaultBalance);
  const [riskPerTradePct, setRiskPerTradePct] = useState(defaultRiskPct);
  const [spreadMultiplier, setSpreadMultiplier] = useState(defaultSpreadMultiplier);
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [activeLogMode, setActiveLogMode] = useState<BacktestMode>('M5_WITH_M15_CONTEXT');

  useEffect(() => {
    setInitialBalance(defaultBalance);
  }, [defaultBalance]);

  useEffect(() => {
    setRiskPerTradePct(defaultRiskPct);
  }, [defaultRiskPct]);

  useEffect(() => {
    setSpreadMultiplier(defaultSpreadMultiplier);
  }, [defaultSpreadMultiplier]);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<BacktestComparisonResult | null>(null);

  const runBacktest = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/backtest', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          pairs: selectedPairs.length > 0 ? selectedPairs : ALL_PAIRS,
          initialBalance,
          riskPerTradePct,
          spreadMultiplier,
          startDate: startDate || undefined,
          endDate: endDate || undefined,
        }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = (await res.json()) as BacktestComparisonResult;
      setResult(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Backtest execution failed');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    runBacktest();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const togglePair = (pair: PairSymbol) => {
    setSelectedPairs((prev) => {
      if (prev.includes(pair)) {
        return prev.length === 1 ? prev : prev.filter((p) => p !== pair);
      }
      return [...prev, pair];
    });
  };

  const csvHref = `/api/backtest/csv?pairs=${encodeURIComponent(selectedPairs.join(','))}&initialBalance=${initialBalance}&riskPerTradePct=${riskPerTradePct}&spreadMultiplier=${spreadMultiplier}${startDate ? `&startDate=${startDate}` : ''}${endDate ? `&endDate=${endDate}` : ''}`;

  const activeSummary = result?.modes[activeLogMode];

  return (
    <div className="space-y-6">
      {/* Controls */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
              3-Mode Walk-Forward Backtester
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Identical overlapping real M5/M15/H1/H4 bars · Zero look-ahead · Spread + 0.5p execution slippage
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <a
              href={csvHref}
              download="sterlingquant-backtest.csv"
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
            >
              <Download className="w-3.5 h-3.5" />
              Export CSV
            </a>
            <button
              type="button"
              onClick={runBacktest}
              disabled={loading}
              className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-xs font-medium text-white hover:bg-blue-700 transition-colors disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <Play className="w-3.5 h-3.5" />
              {loading ? 'Running Simulation...' : 'Run Backtest'}
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-6 gap-3 pt-2 border-t border-slate-200 dark:border-slate-800">
          <div className="lg:col-span-2">
            <label className="block text-xs font-medium text-slate-500 dark:text-slate-400 mb-1.5">
              Pairs Included
            </label>
            <div className="flex flex-wrap gap-1.5">
              {ALL_PAIRS.map((p) => {
                const active = selectedPairs.includes(p);
                return (
                  <button
                    key={p}
                    type="button"
                    onClick={() => togglePair(p)}
                    className={`px-2.5 py-1 rounded-md text-xs font-medium border transition-colors whitespace-nowrap shrink-0 ${
                      active
                        ? 'border-blue-500/50 bg-blue-500/10 text-blue-600 dark:text-blue-400'
                        : 'border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    {p}
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-500 dark:text-slate-400 mb-1.5">
              Balance ($)
            </label>
            <input
              type="number"
              min={1000}
              step={1000}
              value={initialBalance}
              onChange={(e) => setInitialBalance(Number(e.target.value) || 25000)}
              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-1.5 text-xs font-mono tabular-nums text-slate-900 dark:text-slate-100"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-500 dark:text-slate-400 mb-1.5">
              Risk / Trade (%)
            </label>
            <input
              type="number"
              min={0.1}
              max={5}
              step={0.1}
              value={riskPerTradePct}
              onChange={(e) => setRiskPerTradePct(Number(e.target.value) || 1.0)}
              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-1.5 text-xs font-mono tabular-nums text-slate-900 dark:text-slate-100"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-500 dark:text-slate-400 mb-1.5">
              Start Date
            </label>
            <input
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-1.5 text-xs font-mono text-slate-900 dark:text-slate-100"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-500 dark:text-slate-400 mb-1.5">
              Spread Mult
            </label>
            <select
              value={spreadMultiplier}
              onChange={(e) => setSpreadMultiplier(Number(e.target.value))}
              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-1.5 text-xs font-mono text-slate-900 dark:text-slate-100"
            >
              <option value={1}>1.0x Standard</option>
              <option value={1.5}>1.5x Stressed</option>
              <option value={2}>2.0x Illiquid</option>
            </select>
          </div>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-red-500/50 bg-white/95 dark:bg-[#111827] px-4 py-3 text-xs font-medium text-red-700 dark:text-red-400">
          {error}
        </div>
      )}

      {loading && !result && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-8 text-center text-sm text-slate-500 dark:text-slate-400">
          Evaluating 3-mode walk-forward simulation over overlapping M5/M15/H1/H4 history...
        </div>
      )}

      {result && (
        <>
          {/* 3-Mode Comparison Matrix */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            {MODES.map((m) => {
              const s = result.modes[m];
              return (
                <div
                  key={m}
                  className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-4 space-y-3"
                >
                  <div>
                    <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      {s.label}
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                      {s.description}
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-y-2.5 gap-x-4 text-xs font-mono tabular-nums border-t border-slate-200 dark:border-slate-800 pt-3">
                    <div>
                      <div className="text-slate-500 dark:text-slate-400">Trades (W/BE/L)</div>
                      <div className="font-semibold text-slate-900 dark:text-white">
                        {s.totalTrades} ({s.wins}/{s.breakEvens}/{s.losses})
                      </div>
                    </div>
                    <div>
                      <div className="text-slate-500 dark:text-slate-400">Win Rate</div>
                      <div className="font-semibold text-slate-900 dark:text-white">
                        {s.winRatePct}%
                      </div>
                    </div>
                    <div>
                      <div className="text-slate-500 dark:text-slate-400">Profit Factor</div>
                      <div className="font-semibold text-slate-900 dark:text-white">
                        {s.profitFactor}
                      </div>
                    </div>
                    <div>
                      <div className="text-slate-500 dark:text-slate-400">Expectancy</div>
                      <div
                        className={`font-semibold ${
                          s.expectancyR >= 0
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-red-600 dark:text-red-400'
                        }`}
                      >
                        {s.expectancyPips}p ({s.expectancyR}R)
                      </div>
                    </div>
                    <div>
                      <div className="text-slate-500 dark:text-slate-400">Net Return</div>
                      <div
                        className={`font-semibold ${
                          s.netReturnPct >= 0
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-red-600 dark:text-red-400'
                        }`}
                      >
                        {s.netReturnPct >= 0 ? '+' : ''}
                        {s.netReturnPct}% ({s.netPips}p)
                      </div>
                    </div>
                    <div>
                      <div className="text-slate-500 dark:text-slate-400">Max DD / False BO</div>
                      <div className="font-semibold text-slate-900 dark:text-white">
                        {s.maxDrawdownPct}% / {s.falseBreakoutRatePct}%
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Equity Curve Chart */}
          <EquityCurveChart result={result} />

          {/* Mode Detail Selector + IS/OOS + Funnel + Sessions */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800/80">
              {MODES.map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setActiveLogMode(m)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    activeLogMode === m
                      ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {result.modes[m].label}
                </button>
              ))}
            </div>
            <span className="text-xs font-mono tabular-nums font-medium text-slate-950 dark:text-slate-950">
              Window: {new Date(result.overlapStart).toISOString().slice(0, 10)} to{' '}
              {new Date(result.overlapEnd).toISOString().slice(0, 10)} · {result.totalBarsEvaluated.toLocaleString()} M5 bars
            </span>
          </div>

          {activeSummary && (
            <>
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
                {/* 65% IS vs 35% OOS Split */}
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-4 space-y-3">
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    65% In-Sample vs 35% Out-of-Sample
                  </h3>
                  <div className="space-y-2.5 text-xs font-mono tabular-nums">
                    <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-2">
                      <span className="text-slate-500 dark:text-slate-400">In-Sample (65%)</span>
                      <span className="text-slate-900 dark:text-slate-100">
                        {activeSummary.inSample.trades} trades · {activeSummary.inSample.winRatePct}% WR · PF {activeSummary.inSample.profitFactor} · {activeSummary.inSample.netPips}p
                      </span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-blue-600 dark:text-blue-400">Out-of-Sample (35%)</span>
                      <span className="text-slate-900 dark:text-slate-100">
                        {activeSummary.outOfSample.trades} trades · {activeSummary.outOfSample.winRatePct}% WR · PF {activeSummary.outOfSample.profitFactor} · {activeSummary.outOfSample.netPips}p
                      </span>
                    </div>
                  </div>
                </div>

                {/* London vs NY Sessions */}
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-4 space-y-3">
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Killzone Session Breakdown
                  </h3>
                  <div className="space-y-2.5 text-xs font-mono tabular-nums">
                    <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-2">
                      <span className="text-slate-500 dark:text-slate-400">London (06–12 GMT)</span>
                      <span className="text-slate-900 dark:text-slate-100">
                        {activeSummary.sessions.LONDON.trades} trades · {activeSummary.sessions.LONDON.winRatePct}% WR · {activeSummary.sessions.LONDON.netPips}p
                      </span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-slate-500 dark:text-slate-400">New York (12–22 GMT)</span>
                      <span className="text-slate-900 dark:text-slate-100">
                        {activeSummary.sessions.NEW_YORK.trades} trades · {activeSummary.sessions.NEW_YORK.winRatePct}% WR · {activeSummary.sessions.NEW_YORK.netPips}p
                      </span>
                    </div>
                  </div>
                </div>

                {/* Filter Selectivity Funnel */}
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-4 space-y-2.5">
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Filter Selectivity Funnel
                  </h3>
                  <div className="grid grid-cols-2 gap-y-1.5 gap-x-3 text-xs font-mono tabular-nums">
                    <span className="text-slate-500 dark:text-slate-400">H4 Trend Bars</span>
                    <span className="text-right text-slate-900 dark:text-slate-100">{activeSummary.funnel.h4TrendBars}</span>
                    <span className="text-slate-500 dark:text-slate-400">H1 OB Aligned</span>
                    <span className="text-right text-slate-900 dark:text-slate-100">{activeSummary.funnel.h1OrderBlockBars}</span>
                    <span className="text-slate-500 dark:text-slate-400">Sweeps Detected</span>
                    <span className="text-right text-slate-900 dark:text-slate-100">{activeSummary.funnel.liquiditySweepBars}</span>
                    <span className="text-slate-500 dark:text-slate-400">FVG Orders Armed</span>
                    <span className="text-right text-slate-900 dark:text-slate-100">{activeSummary.funnel.fvgTriggeredOrders}</span>
                    <span className="text-slate-500 dark:text-slate-400">Filled Executions</span>
                    <span className="text-right text-emerald-600 dark:text-emerald-400 font-semibold">{activeSummary.funnel.filledTrades}</span>
                  </div>
                </div>
              </div>

              {/* Per-Pair Breakdown */}
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] overflow-hidden">
                <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800">
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Per-Pair Attribution ({activeSummary.label})
                  </h3>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                        <th className="py-2.5 px-4">Pair</th>
                        <th className="py-2.5 px-4 text-right">Trades</th>
                        <th className="py-2.5 px-4 text-right">Win Rate</th>
                        <th className="py-2.5 px-4 text-right">Profit Factor</th>
                        <th className="py-2.5 px-4 text-right">Net Pips</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-slate-800 font-mono tabular-nums">
                      {ALL_PAIRS.map((p) => {
                        const ps = activeSummary.perPair[p];
                        return (
                          <tr key={p}>
                            <td className="py-2.5 px-4 font-sans font-semibold text-slate-900 dark:text-slate-100">
                              {p}
                            </td>
                            <td className="py-2.5 px-4 text-right text-slate-700 dark:text-slate-300">
                              {ps.trades}
                            </td>
                            <td className="py-2.5 px-4 text-right text-slate-700 dark:text-slate-300">
                              {ps.winRatePct}%
                            </td>
                            <td className="py-2.5 px-4 text-right text-slate-700 dark:text-slate-300">
                              {ps.profitFactor}
                            </td>
                            <td
                              className={`py-2.5 px-4 text-right font-semibold ${
                                ps.netPips >= 0
                                  ? 'text-emerald-600 dark:text-emerald-400'
                                  : 'text-red-600 dark:text-red-400'
                              }`}
                            >
                              {ps.netPips >= 0 ? '+' : ''}
                              {ps.netPips}p
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Executed Trade Log */}
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] overflow-hidden">
                <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Executed Trades ({activeSummary.trades.length})
                  </h3>
                  <span className="text-xs text-slate-500 dark:text-slate-400">
                    Spread + 0.5p slippage deducted
                  </span>
                </div>
                {activeSummary.trades.length === 0 ? (
                  <div className="p-6 text-center text-xs text-slate-500 dark:text-slate-400">
                    No trades executed under {activeSummary.label} within the selected historical date range.
                  </div>
                ) : (
                  <div className="overflow-x-auto max-h-96">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead className="sticky top-0 bg-slate-50 dark:bg-slate-900">
                        <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                          <th className="py-2 px-4">Entry UTC</th>
                          <th className="py-2 px-4">Split</th>
                          <th className="py-2 px-4">Pair</th>
                          <th className="py-2 px-4">Dir</th>
                          <th className="py-2 px-4">Session</th>
                          <th className="py-2 px-4 text-right">Entry</th>
                          <th className="py-2 px-4 text-right">Exit</th>
                          <th className="py-2 px-4">Outcome</th>
                          <th className="py-2 px-4 text-right">Net Pips</th>
                          <th className="py-2 px-4 text-right">R</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200 dark:divide-slate-800 font-mono tabular-nums">
                        {activeSummary.trades.map((t) => (
                          <tr key={t.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                            <td className="py-2 px-4 text-slate-500 dark:text-slate-400 whitespace-nowrap">
                              {new Date(t.entryTime).toISOString().slice(5, 16).replace('T', ' ')}
                            </td>
                            <td className="py-2 px-4 text-slate-600 dark:text-slate-300 whitespace-nowrap">
                              {t.sampleSplit === 'IN_SAMPLE' ? 'IS' : 'OOS'}
                            </td>
                            <td className="py-2 px-4 font-sans font-semibold text-slate-900 dark:text-slate-100">
                              {t.pair}
                            </td>
                            <td
                              className={`py-2 px-4 font-semibold ${
                                t.direction === 'BUY'
                                  ? 'text-emerald-600 dark:text-emerald-400'
                                  : 'text-red-600 dark:text-red-400'
                              }`}
                            >
                              {t.direction}
                            </td>
                            <td className="py-2 px-4 text-slate-500 dark:text-slate-400">
                              {t.session}
                            </td>
                            <td className="py-2 px-4 text-right text-slate-800 dark:text-slate-200">
                              {t.entryPrice.toFixed(t.pair === 'USD/JPY' ? 3 : 5)}
                            </td>
                            <td className="py-2 px-4 text-right text-slate-800 dark:text-slate-200">
                              {t.exitPrice.toFixed(t.pair === 'USD/JPY' ? 3 : 5)}
                            </td>
                            <td className="py-2 px-4 text-slate-700 dark:text-slate-300">{t.outcome}</td>
                            <td
                              className={`py-2 px-4 text-right font-semibold ${
                                t.netPips >= 0
                                  ? 'text-emerald-600 dark:text-emerald-400'
                                  : 'text-red-600 dark:text-red-400'
                              }`}
                            >
                              {t.netPips >= 0 ? '+' : ''}
                              {t.netPips}p
                            </td>
                            <td className="py-2 px-4 text-right text-slate-700 dark:text-slate-300">
                              {t.rMultiple >= 0 ? '+' : ''}
                              {t.rMultiple}R
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </>
          )}
        </>
      )}
    </div>
  );
};
