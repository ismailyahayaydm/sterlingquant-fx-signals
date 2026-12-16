import React, { useMemo, useState } from 'react';
import { BookmarkPlus, Download } from 'lucide-react';
import { useFirebase } from '../contexts/FirebaseContext';
import type { PairSymbol, SignalStatus, TradeSignal } from '../types/trading';

interface SignalsViewProps {
  liveSignals: TradeSignal[];
  onSavedToJournal: (msg: string) => void;
}

const PAIR_FILTERS: Array<'ALL' | PairSymbol> = [
  'ALL',
  'GBP/USD',
  'EUR/USD',
  'USD/JPY',
  'USD/CAD',
  'AUD/USD',
];

const STATUS_FILTERS: Array<'ALL' | SignalStatus> = [
  'ALL',
  'PENDING',
  'ACTIVE',
  'TP1_BE',
  'TP2_HIT',
  'SL_HIT',
  'EXPIRED',
  'CANCELLED',
];

function formatPrice(pair: PairSymbol, val: number): string {
  return Number.isFinite(val) ? val.toFixed(pair === 'USD/JPY' ? 3 : 5) : '—';
}

export const SignalsView: React.FC<SignalsViewProps> = ({ liveSignals, onSavedToJournal }) => {
  const { user, mirroredSignals, saveJournalEntry, signIn } = useFirebase();
  const [pairFilter, setPairFilter] = useState<'ALL' | PairSymbol>('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | SignalStatus>('ALL');
  const [savingId, setSavingId] = useState<string | null>(null);

  // Merge live server signals with cross-session Firestore mirrored signals
  const mergedSignals = useMemo(() => {
    const map = new Map<string, TradeSignal>();
    for (const s of mirroredSignals) map.set(s.id, s);
    for (const s of liveSignals) map.set(s.id, s);
    return Array.from(map.values()).sort((a, b) => b.createdAt - a.createdAt);
  }, [liveSignals, mirroredSignals]);

  const filtered = useMemo(() => {
    return mergedSignals.filter((s) => {
      if (pairFilter !== 'ALL' && s.pair !== pairFilter) return false;
      if (statusFilter !== 'ALL' && s.status !== statusFilter) return false;
      return true;
    });
  }, [mergedSignals, pairFilter, statusFilter]);

  const handleLog = async (sig: TradeSignal) => {
    if (!user) {
      await signIn();
      return;
    }
    setSavingId(sig.id);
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
      onSavedToJournal(`${sig.pair} signal added to Trade Journal`);
    } finally {
      setSavingId(null);
    }
  };

  return (
    <div className="space-y-5">
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] px-4 py-3 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
            Signal Ledger & Cross-Session Feed
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {mergedSignals.length} total signals tracked · {user ? 'Mirrored to your Firestore feed' : 'Sign in to mirror across sessions'}
          </p>
        </div>

        <a
          href="/api/signals/csv"
          download="sterlingquant-signals.csv"
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111827] px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
        >
          <Download className="w-3.5 h-3.5" />
          Export Signals CSV
        </a>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800/80">
          {PAIR_FILTERS.map((p) => (
            <button
              key={p}
              type="button"
              onClick={() => setPairFilter(p)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                pairFilter === p
                  ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              {p}
            </button>
          ))}
        </div>

        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as 'ALL' | SignalStatus)}
          className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111827] px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200"
        >
          {STATUS_FILTERS.map((st) => (
            <option key={st} value={st}>
              Status: {st}
            </option>
          ))}
        </select>
      </div>

      {/* Signal Table */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] overflow-hidden">
        {filtered.length === 0 ? (
          <div className="p-10 text-center space-y-2">
            <p className="text-sm font-medium text-slate-700 dark:text-slate-200">
              No institutional setups triggered yet for the selected filter.
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
              Signals emit strictly when all 5 filters align on closed M5/M15/H1/H4 candles inside London or New York Killzones outside ±30m news windows.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  <th className="py-2.5 px-4">Time (UTC)</th>
                  <th className="py-2.5 px-4">Pair</th>
                  <th className="py-2.5 px-4">Bias / Mode</th>
                  <th className="py-2.5 px-4 text-right">Entry</th>
                  <th className="py-2.5 px-4 text-right">Active SL</th>
                  <th className="py-2.5 px-4 text-right">TP1 / TP2</th>
                  <th className="py-2.5 px-4 text-right">PnL</th>
                  <th className="py-2.5 px-4">Status</th>
                  <th className="py-2.5 px-4 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800 text-xs">
                {filtered.map((sig) => (
                  <tr
                    key={sig.id}
                    className="hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors"
                  >
                    <td className="py-2.5 px-4 font-mono tabular-nums text-slate-500 dark:text-slate-400 whitespace-nowrap">
                      {new Date(sig.createdAt).toISOString().slice(5, 16).replace('T', ' ')}
                    </td>
                    <td className="py-2.5 px-4 font-semibold text-slate-900 dark:text-slate-100 whitespace-nowrap">
                      {sig.pair}
                    </td>
                    <td className="py-2.5 px-4 whitespace-nowrap">
                      <span
                        className={`font-semibold ${
                          sig.direction === 'BUY'
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-red-600 dark:text-red-400'
                        }`}
                      >
                        {sig.direction}
                      </span>
                      <span className="text-slate-400 mx-1.5">·</span>
                      <span className="text-slate-600 dark:text-slate-300">{sig.classification}</span>
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-900 dark:text-slate-100">
                      {formatPrice(sig.pair, sig.entryPrice)}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-red-600 dark:text-red-400">
                      {formatPrice(sig.pair, sig.activeStopLoss)}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-emerald-600 dark:text-emerald-400">
                      {formatPrice(sig.pair, sig.takeProfit1)} / {formatPrice(sig.pair, sig.takeProfit2)}
                    </td>
                    <td
                      className={`py-2.5 px-4 text-right font-mono tabular-nums font-medium ${
                        sig.pnlPips >= 0
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-red-600 dark:text-red-400'
                      }`}
                    >
                      {sig.pnlPips >= 0 ? '+' : ''}
                      {sig.pnlPips}p ({sig.rMultiple}R)
                    </td>
                    <td className="py-2.5 px-4 font-mono text-slate-700 dark:text-slate-200 whitespace-nowrap">
                      {sig.status}
                    </td>
                    <td className="py-2.5 px-4 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => handleLog(sig)}
                        disabled={savingId === sig.id}
                        className="inline-flex items-center gap-1 text-blue-600 dark:text-blue-400 hover:underline font-medium disabled:opacity-50"
                      >
                        <BookmarkPlus className="w-3.5 h-3.5" />
                        Journal
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
