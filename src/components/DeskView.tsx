import React, { useMemo, useState } from 'react';
import { Bell, BookmarkPlus, Check, Clock, Moon, RefreshCw, ShieldAlert, Sun, X } from 'lucide-react';
import { CandlestickChart } from './CandlestickChart';
import { PAIR_FULL_NAMES, PairFlagStack } from './CurrencyFlags';
import { useFirebase } from '../contexts/FirebaseContext';
import type {
  DashboardSnapshot,
  EntryClassification,
  FilterBreakdown,
  PairSymbol,
  Timeframe,
  TradeSignal,
} from '../types/trading';

interface DeskViewProps {
  snapshot: DashboardSnapshot;
  selectedPair: PairSymbol;
  onSelectPair: (pair: PairSymbol) => void;
  timeframe: Timeframe;
  onTimeframeChange: (tf: Timeframe) => void;
  onManualTick: () => void;
  tickLoading: boolean;
  isDark: boolean;
  onToggleTheme: () => void;
  alertsEnabled: boolean;
  onToggleAlerts: () => void;
  onSavedToJournal: (msg: string) => void;
}

const PAIRS_ORDER: PairSymbol[] = ['GBP/USD', 'EUR/USD', 'USD/JPY', 'USD/CAD', 'AUD/USD'];

function formatPrice(pair: PairSymbol, val: number): string {
  if (!Number.isFinite(val) || val <= 0) return '—';
  return val.toFixed(pair === 'USD/JPY' ? 3 : 5);
}

function countFiltersPassed(f: FilterBreakdown): number {
  return [
    f.filter1.passed,
    f.filter2.passed,
    f.filter3.passed,
    f.filter4.passed,
    f.filter5.passed,
  ].filter(Boolean).length;
}

function classificationTone(cls: EntryClassification): string {
  switch (cls) {
    case 'M15 CONFIRMED':
    case 'M5 CONFIRMED':
      return 'text-emerald-500 dark:text-emerald-400';
    case 'WAITING FOR M5 BOS':
    case 'WAITING FOR FVG':
      return 'text-amber-500 dark:text-amber-400';
    default:
      return 'text-slate-500 dark:text-slate-400';
  }
}

function statusTone(status: TradeSignal['status']): string {
  switch (status) {
    case 'ACTIVE':
    case 'TP1_BE':
    case 'TP2_HIT':
      return 'border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400';
    case 'PENDING':
      return 'border-amber-500/30 bg-amber-500/10 text-amber-600 dark:text-amber-400';
    case 'SL_HIT':
      return 'border-red-500/30 bg-red-500/10 text-red-600 dark:text-red-400';
    default:
      return 'border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400';
  }
}

export const DeskView: React.FC<DeskViewProps> = ({
  snapshot,
  selectedPair,
  onSelectPair,
  timeframe,
  onTimeframeChange,
  onManualTick,
  tickLoading,
  isDark,
  onToggleTheme,
  alertsEnabled,
  onToggleAlerts,
  onSavedToJournal,
}) => {
  const { user, mirroredSignals, saveJournalEntry, signIn } = useFirebase();
  const [savingSignalId, setSavingSignalId] = useState<string | null>(null);
  const [historyScope, setHistoryScope] = useState<'ALL' | 'PAIR'>('ALL');

  const pairState = snapshot.pairs[selectedPair];
  const candles = pairState?.candles?.[timeframe] ?? [];
  const filters = pairState?.filters;
  const activeSignal = pairState?.activeSignal;

  const upcomingNews = useMemo(() => {
    const now = snapshot.serverTime;
    return snapshot.newsCalendar
      .filter((n) => n.timestamp >= now - 60 * 60 * 1000)
      .slice(0, 6);
  }, [snapshot.newsCalendar, snapshot.serverTime]);

  const combinedSignals = useMemo(() => {
    const map = new Map<string, TradeSignal>();
    for (const s of mirroredSignals) map.set(s.id, s);
    for (const s of snapshot.signals) map.set(s.id, s);
    const list = Array.from(map.values()).sort((a, b) => b.createdAt - a.createdAt);
    return historyScope === 'PAIR' ? list.filter((s) => s.pair === selectedPair) : list;
  }, [snapshot.signals, mirroredSignals, historyScope, selectedPair]);

  const openSignalsForPair = useMemo(() => {
    return snapshot.signals.filter(
      (s) =>
        s.pair === selectedPair &&
        !s.closedAt &&
        (s.status === 'PENDING' || s.status === 'ACTIVE' || s.status === 'TP1_BE')
    );
  }, [snapshot.signals, selectedPair]);

  const handleSaveSignal = async (sig: TradeSignal) => {
    if (!user) {
      await signIn();
      return;
    }
    setSavingSignalId(sig.id);
    try {
      await saveJournalEntry({
        pair: sig.pair,
        direction: sig.direction,
        entryMode: sig.entryMode,
        entryPrice: sig.entryPrice,
        stopLoss: sig.stopLoss,
        takeProfit1: sig.takeProfit1,
        takeProfit2: sig.takeProfit2,
        outcome: sig.status,
        pnlPips: sig.pnlPips,
        rMultiple: sig.rMultiple,
        session: sig.session,
        notes: sig.rationale,
        signalId: sig.id,
      });
      onSavedToJournal(`${sig.pair} ${sig.direction} saved to Trade Journal`);
    } finally {
      setSavingSignalId(null);
    }
  };

  if (!pairState || !filters) {
    return (
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-8 text-center text-sm text-slate-600 dark:text-slate-300">
        Initializing 5-pair market feeds...
      </div>
    );
  }

  const filterRows = [
    {
      num: '01',
      name: 'H4 Trend Structure (EMA 50 / 200)',
      passed: filters.filter1.passed,
      summary: `${filters.filter1.bias} · EMA50 ${formatPrice(selectedPair, filters.filter1.ema50)} · EMA200 ${formatPrice(selectedPair, filters.filter1.ema200)}`,
      detail: filters.filter1.detail,
    },
    {
      num: '02',
      name: 'H1 Fresh Order Block (> 1.5x ATR)',
      passed: filters.filter2.passed,
      summary: filters.filter2.activeZone
        ? `${formatPrice(selectedPair, filters.filter2.activeZone.low)} – ${formatPrice(selectedPair, filters.filter2.activeZone.high)}`
        : `${filters.filter2.zonesFound} active zones`,
      detail: filters.filter2.detail,
    },
    {
      num: '03',
      name: 'Liquidity Sweep & Wick Reclaim',
      passed: filters.filter3.passed,
      summary: filters.filter3.sweep
        ? `${filters.filter3.sweep.method.replace(/_/g, ' ')} @ ${formatPrice(selectedPair, filters.filter3.sweep.sweptLevel)}`
        : 'Scanning swings',
      detail: filters.filter3.detail,
    },
    {
      num: '04',
      name: 'Dual-Timeframe BOS & FVG Confirmation',
      passed: filters.filter4.passed,
      summary: filters.filter4.classification,
      detail: filters.filter4.detail,
    },
    {
      num: '05',
      name: 'Killzones, 6-Currency News Guard & Limits',
      passed: filters.filter5.passed,
      summary: `${filters.filter5.session.replace('_', ' ')} · ${filters.filter5.dailySignalsUsed} today (No Cap)`,
      detail: filters.filter5.detail,
    },
  ];

  const inAnyKillzone = filters.filter5.inKillzone;

  return (
    <div className="space-y-6">
      {/* Main Split: Left (Desk Face -> Instruments -> 5-Filter Pipeline -> Signal History) | Right (Chart -> Active Execution -> Risk & News) */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Left 5 cols */}
        <div className="xl:col-span-5 space-y-5">
          {/* Desk Face Panel */}
          <div className="relative overflow-hidden rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1320] p-5">
            <svg
              viewBox="0 0 480 220"
              preserveAspectRatio="none"
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 w-full h-full opacity-[0.07] dark:opacity-[0.22]"
            >
              <defs>
                <linearGradient id="skyGlow" x1="0" y1="0" x2="1" y2="1">
                  <stop offset="0%" stopColor="#0EA5E9" stopOpacity="0.25" />
                  <stop offset="100%" stopColor="#0F172A" stopOpacity="0" />
                </linearGradient>
              </defs>
              <rect width="480" height="220" fill="url(#skyGlow)" />
              <path
                d="M0 220V155H24V125H54V160H76V95H112V145H138V72H172V135H194V102H228V152H256V62H292V128H318V88H352V142H384V105H418V150H448V118H480V220Z"
                fill="#1E293B"
              />
              <rect x="148" y="84" width="6" height="6" fill="#F59E0B" opacity="0.7" />
              <rect x="158" y="96" width="6" height="6" fill="#F59E0B" opacity="0.5" />
              <rect x="266" y="74" width="6" height="6" fill="#F59E0B" opacity="0.6" />
              <rect x="276" y="90" width="6" height="6" fill="#F59E0B" opacity="0.4" />
              <rect x="330" y="102" width="6" height="6" fill="#F59E0B" opacity="0.5" />
              <rect x="396" y="120" width="6" height="6" fill="#F59E0B" opacity="0.5" />
            </svg>

            <div className="relative z-10 space-y-4">
              <div className="space-y-2">
                <div className="inline-flex items-center gap-2 rounded-full border border-emerald-500/40 bg-emerald-500/10 px-3 py-1 text-xs font-medium text-emerald-700 dark:text-emerald-300">
                  <span className="h-2 w-2 rounded-full bg-emerald-500 animate-pulse" />
                  Automated Signal Engine
                </div>
                <p className="font-mono text-xs text-slate-600 dark:text-slate-300">
                  Model: Smart Money Concepts (SMC)
                </p>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div className="rounded-xl border border-slate-200 dark:border-white/10 bg-slate-50/90 dark:bg-white/[0.04] backdrop-blur-xs p-3">
                  <div className="text-[10px] font-mono tracking-wider text-slate-500 dark:text-slate-400">
                    SCANNER ENGINE
                  </div>
                  <div className="mt-1 flex items-center gap-1.5 text-sm font-semibold text-slate-900 dark:text-white">
                    <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                    24/5 Active
                  </div>
                </div>

                <div className="rounded-xl border border-slate-200 dark:border-white/10 bg-slate-50/90 dark:bg-white/[0.04] backdrop-blur-xs p-3">
                  <div className="text-[10px] font-mono tracking-wider text-slate-500 dark:text-slate-400">
                    KILLZONE
                  </div>
                  <div
                    className={`mt-1 text-sm font-semibold ${
                      inAnyKillzone
                        ? 'text-slate-900 dark:text-white'
                        : 'text-amber-600 dark:text-amber-400'
                    }`}
                  >
                    {inAnyKillzone ? 'In Window' : 'Off Session'}
                  </div>
                </div>

                <div className="rounded-xl border border-slate-200 dark:border-white/10 bg-slate-50/90 dark:bg-white/[0.04] backdrop-blur-xs p-3">
                  <div className="text-[10px] font-mono tracking-wider text-slate-500 dark:text-slate-400">
                    SIGNALS TODAY
                  </div>
                  <div className="mt-1 text-sm font-mono font-semibold tabular-nums text-slate-900 dark:text-white">
                    {snapshot.dailyStats.signalsToday} · {snapshot.dailyStats.dailyCap ? `/ ${snapshot.dailyStats.dailyCap}` : 'No Cap'}
                  </div>
                </div>

                <div className="rounded-xl border border-slate-200 dark:border-white/10 bg-slate-50/90 dark:bg-white/[0.04] backdrop-blur-xs p-3">
                  <div className="text-[10px] font-mono tracking-wider text-slate-500 dark:text-slate-400">
                    MULTI-PAIR MODE
                  </div>
                  <div className="mt-1 text-sm font-semibold text-emerald-600 dark:text-emerald-400">
                    Independent
                  </div>
                </div>
              </div>

              <div className="space-y-2 pt-1">
                <button
                  type="button"
                  onClick={onManualTick}
                  disabled={tickLoading}
                  className="inline-flex items-center gap-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold px-4 py-2.5 text-xs transition-colors disabled:opacity-60 whitespace-nowrap shrink-0"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${tickLoading ? 'animate-spin' : ''}`} />
                  {tickLoading ? 'Evaluating 5 Pairs...' : 'Run 1-Min Tick Check'}
                </button>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={onToggleAlerts}
                    className={`inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                      alertsEnabled
                        ? 'border-emerald-500/50 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                        : 'border-slate-300 dark:border-white/15 bg-white/80 dark:bg-white/[0.04] text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/[0.08]'
                    }`}
                  >
                    <Bell className="w-3.5 h-3.5 text-amber-500 dark:text-amber-400" />
                    {alertsEnabled ? 'Alerts Active' : 'Push Alerts'}
                  </button>

                  <button
                    type="button"
                    onClick={onToggleTheme}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 dark:border-white/15 bg-white/80 dark:bg-white/[0.04] px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/[0.08] transition-colors whitespace-nowrap shrink-0"
                  >
                    {isDark ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
                    {isDark ? 'Light' : 'Dark'}
                  </button>
                </div>
              </div>
            </div>
          </div>

          {/* Vertically Arranged 2-Column Instrument Cards */}
          <div className="grid grid-cols-2 gap-2.5 sm:gap-3">
            {PAIRS_ORDER.map((p) => {
              const st = snapshot.pairs[p];
              const isSelected = p === selectedPair;
              const passedCount = countFiltersPassed(st.filters);
              const hasFullConfluence = passedCount === 5;
              return (
                <button
                  key={p}
                  type="button"
                  onClick={() => onSelectPair(p)}
                  className={`text-left rounded-2xl border p-3 sm:p-4 transition-colors min-w-0 overflow-hidden ${
                    isSelected
                      ? 'border-emerald-500 bg-emerald-50/70 dark:bg-[#09221D] dark:border-emerald-500'
                      : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] hover:border-slate-300 dark:hover:border-slate-700'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1.5 min-w-0">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <PairFlagStack pair={p} />
                      <span className="text-xs sm:text-sm font-bold tracking-tight text-slate-900 dark:text-white truncate">
                        {p}
                      </span>
                    </div>
                    <span
                      className={`px-1.5 py-0.5 rounded-md text-[10px] sm:text-[11px] font-mono font-semibold border whitespace-nowrap shrink-0 ${
                        st.bias === 'BUY'
                          ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                          : st.bias === 'SELL'
                          ? 'border-red-500/30 bg-red-500/10 text-red-600 dark:text-red-400'
                          : 'border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      {st.bias === 'NEUTRAL' ? 'WAIT' : st.bias}
                    </span>
                  </div>

                  <div
                    className={`mt-2.5 sm:mt-3 text-lg sm:text-xl font-mono font-bold tabular-nums tracking-tight ${
                      hasFullConfluence
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-slate-900 dark:text-white'
                    }`}
                  >
                    {formatPrice(p, st.quote.mid)}
                  </div>

                  <div className="mt-1 text-[11px] sm:text-xs text-slate-500 dark:text-slate-400 truncate">
                    {PAIR_FULL_NAMES[p]}
                  </div>

                  <div className="mt-2 sm:mt-2.5 flex items-center justify-between gap-1.5 text-[11px] sm:text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                    <span className="truncate">{passedCount}/5 filters passed</span>
                    <span className="shrink-0">{st.quote.spreadPips.toFixed(1)}p</span>
                  </div>
                </button>
              );
            })}
          </div>

          {/* 5-Filter Strategy Pipeline Directly Below Instruments */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                5-Filter Strategy Pipeline ({selectedPair})
              </h3>
              <span className={`text-xs font-semibold ${classificationTone(pairState.classification)}`}>
                {pairState.classification}
              </span>
            </div>

            <div className="divide-y divide-slate-200 dark:divide-slate-800">
              {filterRows.map((row) => (
                <div
                  key={row.num}
                  className="px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                >
                  <div className="flex items-start gap-3 min-w-0">
                    <span className="font-mono text-xs text-slate-400 dark:text-slate-500 pt-0.5">
                      {row.num}
                    </span>
                    <div className="min-w-0">
                      <div className="text-sm font-medium text-slate-900 dark:text-slate-100">
                        {row.name}
                      </div>
                      <div className="text-xs text-slate-500 dark:text-slate-400">
                        {row.detail}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center justify-between sm:justify-end gap-3 shrink-0 sm:text-right">
                    <span className="text-xs font-mono tabular-nums text-slate-600 dark:text-slate-300 truncate max-w-[210px] sm:max-w-none">
                      {row.summary}
                    </span>
                    <span
                      className={`inline-flex items-center gap-1 text-xs font-semibold shrink-0 ${
                        row.passed
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      {row.passed ? (
                        <>
                          <Check className="w-3.5 h-3.5" />
                          PASS
                        </>
                      ) : (
                        <>
                          <X className="w-3.5 h-3.5" />
                          HOLD
                        </>
                      )}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Signal History (Buy/Sell, Entry, SL, TP1, TP2, PnL, Status) Directly Below 5-Filter Pipeline */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Signal History ({combinedSignals.length})
                </h3>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Live BUY/SELL signals with Entry, SL, TP1 (1.5R) & TP2 (3.0R)
                </p>
              </div>

              <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 p-0.5 bg-slate-100 dark:bg-slate-800 text-[11px] font-medium">
                <button
                  type="button"
                  onClick={() => setHistoryScope('ALL')}
                  className={`px-2.5 py-1 rounded-md transition-colors ${
                    historyScope === 'ALL'
                      ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  All Pairs
                </button>
                <button
                  type="button"
                  onClick={() => setHistoryScope('PAIR')}
                  className={`px-2.5 py-1 rounded-md transition-colors ${
                    historyScope === 'PAIR'
                      ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  {selectedPair}
                </button>
              </div>
            </div>

            {combinedSignals.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-500 dark:text-slate-400">
                No signals logged yet. Confirmed intraday BUY/SELL setups activate automatically across all 5 pairs.
              </div>
            ) : (
              <div className="divide-y divide-slate-200 dark:divide-slate-800 max-h-[420px] overflow-y-auto">
                {combinedSignals.slice(0, 20).map((sig) => (
                  <div key={sig.id} className="p-3.5 space-y-2 hover:bg-slate-50/70 dark:hover:bg-slate-800/30 transition-colors">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="text-xs font-bold text-slate-900 dark:text-white">
                          {sig.pair}
                        </span>
                        <span
                          className={`px-1.5 py-0.5 rounded text-[10px] font-mono font-bold border ${
                            sig.direction === 'BUY'
                              ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                              : 'border-red-500/30 bg-red-500/10 text-red-600 dark:text-red-400'
                          }`}
                        >
                          {sig.direction}
                        </span>
                        <span className={`px-1.5 py-0.5 rounded text-[10px] font-mono font-semibold border ${statusTone(sig.status)}`}>
                          {sig.status}
                        </span>
                      </div>

                      <div className="flex items-center gap-2 text-[11px] font-mono tabular-nums">
                        <span
                          className={`font-semibold ${
                            sig.pnlPips >= 0
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-red-600 dark:text-red-400'
                          }`}
                        >
                          {sig.pnlPips >= 0 ? '+' : ''}
                          {sig.pnlPips}p ({sig.rMultiple}R)
                        </span>
                        <span className="text-slate-400 dark:text-slate-500">
                          {new Date(sig.createdAt).toISOString().slice(11, 16)} UTC
                        </span>
                      </div>
                    </div>

                    <div className="grid grid-cols-4 gap-2 text-[11px] font-mono tabular-nums">
                      <div>
                        <div className="text-slate-500 dark:text-slate-400">Entry</div>
                        <div className="font-semibold text-slate-900 dark:text-slate-100">
                          {formatPrice(sig.pair, sig.entryPrice)}
                        </div>
                      </div>
                      <div>
                        <div className="text-slate-500 dark:text-slate-400">SL</div>
                        <div className="font-semibold text-red-600 dark:text-red-400">
                          {formatPrice(sig.pair, sig.activeStopLoss)}
                        </div>
                      </div>
                      <div>
                        <div className="text-slate-500 dark:text-slate-400">TP1</div>
                        <div className="font-semibold text-emerald-600 dark:text-emerald-400">
                          {formatPrice(sig.pair, sig.takeProfit1)}
                        </div>
                      </div>
                      <div>
                        <div className="text-slate-500 dark:text-slate-400">TP2</div>
                        <div className="font-semibold text-emerald-600 dark:text-emerald-400">
                          {formatPrice(sig.pair, sig.takeProfit2)}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-2 text-[11px]">
                      <span className="text-slate-500 dark:text-slate-400 truncate">
                        {sig.classification} · {sig.session.replace('_', ' ')}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleSaveSignal(sig)}
                        disabled={savingSignalId === sig.id}
                        className="inline-flex items-center gap-1 text-blue-600 dark:text-blue-400 hover:underline font-medium shrink-0 disabled:opacity-50"
                      >
                        <BookmarkPlus className="w-3 h-3" />
                        Journal
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Right 7 cols: Followed by Chart, Active Execution Setup & Risk/News Features */}
        <div className="xl:col-span-7 space-y-5">
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] px-4 py-3 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
                {selectedPair} Institutional Price & SMC Structure
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                Bid {formatPrice(selectedPair, pairState.quote.bid)} · Ask {formatPrice(selectedPair, pairState.quote.ask)} · Spread {pairState.quote.spreadPips.toFixed(1)} pips · Feed {pairState.quote.source}
              </p>
            </div>
            <span className={`text-xs font-mono font-semibold ${classificationTone(pairState.classification)}`}>
              {pairState.classification}
            </span>
          </div>

          <CandlestickChart
            pair={selectedPair}
            timeframe={timeframe}
            onTimeframeChange={onTimeframeChange}
            candles={candles}
            quote={pairState.quote}
            ema50H4={pairState.ema50H4}
            ema200H4={pairState.ema200H4}
            activeZone={filters.filter2.activeZone}
            activeFvg={filters.filter4.activeFvg}
            sweep={filters.filter3.sweep}
            activeSignal={activeSignal}
            isDark={isDark}
          />

          {/* Active Execution Setup (supports multiple concurrent positions on the same pair) */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Active Execution Setup ({selectedPair})
              </h3>
              {openSignalsForPair.length > 0 && (
                <span className="text-xs font-mono font-semibold text-blue-600 dark:text-blue-400">
                  {openSignalsForPair.length} Open {openSignalsForPair.length === 1 ? 'Position' : 'Positions'}
                </span>
              )}
            </div>

            {openSignalsForPair.length > 0 ? (
              <div className="divide-y divide-slate-200 dark:divide-slate-800">
                {openSignalsForPair.map((sig) => (
                  <div key={sig.id} className="py-3 first:pt-0 last:pb-0 space-y-3">
                    <div className="flex items-center justify-between gap-2 text-xs font-mono">
                      <div className="flex items-center gap-2">
                        <span
                          className={`font-bold ${
                            sig.direction === 'BUY'
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-red-600 dark:text-red-400'
                          }`}
                        >
                          {sig.direction}
                        </span>
                        <span className="text-slate-500 dark:text-slate-400">{sig.classification}</span>
                      </div>
                      <span className={`px-2 py-0.5 rounded border text-[11px] font-semibold ${statusTone(sig.status)}`}>
                        {sig.status}
                      </span>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs font-mono tabular-nums border-y border-slate-200 dark:border-slate-800 py-3">
                      <div>
                        <div className="text-slate-500 dark:text-slate-400">Entry</div>
                        <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                          {formatPrice(sig.pair, sig.entryPrice)}
                        </div>
                      </div>
                      <div>
                        <div className="text-slate-500 dark:text-slate-400">
                          {sig.status === 'TP1_BE' ? 'Active SL (BE)' : 'Stop Loss'}
                        </div>
                        <div className="text-sm font-semibold text-red-600 dark:text-red-400">
                          {formatPrice(sig.pair, sig.activeStopLoss)}
                        </div>
                      </div>
                      <div>
                        <div className="text-slate-500 dark:text-slate-400">TP1 / TP2</div>
                        <div className="text-sm font-semibold text-emerald-600 dark:text-emerald-400">
                          {formatPrice(sig.pair, sig.takeProfit1)} / {formatPrice(sig.pair, sig.takeProfit2)}
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <p className="text-xs text-slate-600 dark:text-slate-400">
                        {sig.rationale}
                      </p>
                      <button
                        type="button"
                        onClick={() => handleSaveSignal(sig)}
                        disabled={savingSignalId === sig.id}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-medium text-white hover:bg-blue-700 transition-colors disabled:opacity-50 whitespace-nowrap shrink-0"
                      >
                        <BookmarkPlus className="w-3.5 h-3.5" />
                        {user ? 'Log to Journal' : 'Sign In to Log'}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-xs text-slate-500 dark:text-slate-400">
                No open position on {selectedPair}. Setups activate automatically when all 5 filters confirm on closed candles, with unlimited same-direction re-entries as new structures form.
              </p>
            )}
          </div>

          {/* Desk Risk Governance & 6-Currency News Guard */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Risk & 6-Currency News Guard
              </h3>
              {snapshot.dailyStats.halted && (
                <span className="inline-flex items-center gap-1 text-xs font-semibold text-red-600 dark:text-red-400">
                  <ShieldAlert className="w-3.5 h-3.5" />
                  HALTED
                </span>
              )}
            </div>

            <div className="grid grid-cols-2 gap-3 text-xs font-mono tabular-nums">
              <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-3">
                <div className="text-slate-500 dark:text-slate-400">Daily SL Hits</div>
                <div
                  className={`mt-1 text-base font-semibold ${
                    snapshot.dailyStats.halted
                      ? 'text-red-600 dark:text-red-400'
                      : 'text-slate-900 dark:text-white'
                  }`}
                >
                  {snapshot.dailyStats.lossesToday} / {snapshot.dailyStats.maxLosses}
                </div>
              </div>
              <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-3">
                <div className="text-slate-500 dark:text-slate-400">Active Session</div>
                <div className="mt-1 text-base font-semibold text-slate-900 dark:text-white">
                  {filters.filter5.session.replace('_', ' ')}
                </div>
              </div>
            </div>

            <div className="divide-y divide-slate-200 dark:divide-slate-800 border-t border-slate-200 dark:border-slate-800 pt-1">
              {upcomingNews.length === 0 ? (
                <div className="py-3 text-xs text-slate-500 dark:text-slate-400">
                  No high-impact events scheduled in immediate window.
                </div>
              ) : (
                upcomingNews.slice(0, 4).map((ev) => {
                  const diffMins = Math.round((ev.timestamp - snapshot.serverTime) / 60000);
                  const active = Math.abs(diffMins) <= 30;
                  return (
                    <div key={ev.id} className="py-2 flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <div className="text-xs font-medium text-slate-900 dark:text-slate-100 truncate">
                          {ev.currency} · {ev.title}
                        </div>
                        <div className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                          {new Date(ev.timestamp).toISOString().slice(11, 16)} UTC · {ev.impact}
                        </div>
                      </div>
                      <span
                        className={`inline-flex items-center gap-1 text-xs font-mono tabular-nums whitespace-nowrap shrink-0 ${
                          active
                            ? 'text-red-600 dark:text-red-400 font-semibold'
                            : 'text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        <Clock className="w-3 h-3" />
                        {diffMins >= 0 ? `in ${diffMins}m` : `${Math.abs(diffMins)}m ago`}
                      </span>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
