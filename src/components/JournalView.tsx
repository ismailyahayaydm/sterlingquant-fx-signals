import React, { useMemo, useState } from 'react';
import { Plus, Trash2, Save } from 'lucide-react';
import { useFirebase } from '../contexts/FirebaseContext';
import type { Direction, PairSymbol, SessionName, SignalStatus } from '../types/trading';

const PAIRS: PairSymbol[] = ['GBP/USD', 'EUR/USD', 'USD/JPY', 'USD/CAD', 'AUD/USD'];
const OUTCOMES: SignalStatus[] = ['PENDING', 'ACTIVE', 'TP1_BE', 'TP2_HIT', 'SL_HIT', 'EXPIRED', 'CANCELLED'];
const TERMINAL = new Set<SignalStatus>(['TP2_HIT', 'SL_HIT', 'EXPIRED', 'CANCELLED']);

export const JournalView: React.FC = () => {
  const {
    authReady,
    user,
    profile,
    journalEntries,
    authError,
    signIn,
    updateProfilePrefs,
    saveJournalEntry,
    updateJournalEntry,
    deleteJournalEntry,
  } = useFirebase();

  const [showForm, setShowForm] = useState(false);
  const [pair, setPair] = useState<PairSymbol>('GBP/USD');
  const [direction, setDirection] = useState<Direction>('BUY');
  const [entryPrice, setEntryPrice] = useState('1.27000');
  const [stopLoss, setStopLoss] = useState('1.26800');
  const [takeProfit1, setTakeProfit1] = useState('1.27300');
  const [takeProfit2, setTakeProfit2] = useState('1.27600');
  const [outcome, setOutcome] = useState<SignalStatus>('TP2_HIT');
  const [pnlPips, setPnlPips] = useState('45');
  const [rMultiple, setRMultiple] = useState('2.25');
  const [session, setSession] = useState<SessionName>('LONDON');
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [editingNotes, setEditingNotes] = useState<Record<string, string>>({});

  const stats = useMemo(() => {
    const total = journalEntries.length;
    const wins = journalEntries.filter((e) => e.rMultiple > 0).length;
    const netPips = journalEntries.reduce((acc, e) => acc + e.pnlPips, 0);
    const avgR = total > 0 ? journalEntries.reduce((acc, e) => acc + e.rMultiple, 0) / total : 0;
    return {
      total,
      winRate: total > 0 ? ((wins / total) * 100).toFixed(1) : '0.0',
      netPips: netPips.toFixed(1),
      avgR: avgR.toFixed(2),
    };
  }, [journalEntries]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      await saveJournalEntry({
        pair,
        direction,
        entryMode: 'MANUAL',
        entryPrice: Number(entryPrice) || 1.27,
        stopLoss: Number(stopLoss) || 1.268,
        takeProfit1: Number(takeProfit1) || 1.273,
        takeProfit2: Number(takeProfit2) || 1.276,
        outcome,
        pnlPips: Number(pnlPips) || 0,
        rMultiple: Number(rMultiple) || 0,
        session,
        notes: notes.slice(0, 1000),
      });
      setNotes('');
      setShowForm(false);
    } finally {
      setSubmitting(false);
    }
  };

  if (!authReady) {
    return (
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-8 text-center text-sm text-slate-600 dark:text-slate-300">
        Connecting to trader workspace...
      </div>
    );
  }

  if (!user) {
    return (
      <div className="max-w-lg mx-auto rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-8 text-center space-y-4">
        <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
          Trader Journal & Cross-Session Sync
        </h2>
        <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
          Sign in with your Google account to persist execution notes, custom risk preferences, and cross-session signal snapshots in Firestore.
        </p>
        {authError && (
          <p className="text-xs text-red-600 dark:text-red-400">{authError}</p>
        )}
        <button
          type="button"
          onClick={signIn}
          className="inline-flex items-center justify-center rounded-lg bg-blue-600 px-5 py-2.5 text-sm font-medium text-white hover:bg-blue-700 transition-colors"
        >
          Sign In with Google
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Profile & Summary Bar */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-4 flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              {profile?.displayName || user.displayName}
            </div>
            <div className="text-xs text-slate-500 dark:text-slate-400">
              {profile?.email || user.email}
            </div>
          </div>
          <div className="flex items-center gap-3">
            <label className="text-xs text-slate-500 dark:text-slate-400">
              Risk %
              <input
                type="number"
                min={0.1}
                max={5}
                step={0.25}
                value={profile?.defaultRiskPct ?? 1.0}
                onChange={(e) =>
                  updateProfilePrefs({ defaultRiskPct: Number(e.target.value) || 1.0 })
                }
                className="ml-2 w-16 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-2 py-1 text-xs font-mono tabular-nums text-slate-900 dark:text-slate-100"
              />
            </label>
          </div>
        </div>

        <div className="lg:col-span-7 grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-3.5">
            <div className="text-xs text-slate-500 dark:text-slate-400">Logged Trades</div>
            <div className="mt-1 text-lg font-mono font-semibold tabular-nums text-slate-900 dark:text-white">
              {stats.total}
            </div>
          </div>
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-3.5">
            <div className="text-xs text-slate-500 dark:text-slate-400">Win Rate</div>
            <div className="mt-1 text-lg font-mono font-semibold tabular-nums text-slate-900 dark:text-white">
              {stats.winRate}%
            </div>
          </div>
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-3.5">
            <div className="text-xs text-slate-500 dark:text-slate-400">Net Pips</div>
            <div className="mt-1 text-lg font-mono font-semibold tabular-nums text-emerald-600 dark:text-emerald-400">
              {Number(stats.netPips) >= 0 ? '+' : ''}
              {stats.netPips}p
            </div>
          </div>
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-3.5">
            <div className="text-xs text-slate-500 dark:text-slate-400">Avg R</div>
            <div className="mt-1 text-lg font-mono font-semibold tabular-nums text-slate-900 dark:text-white">
              {stats.avgR}R
            </div>
          </div>
        </div>
      </div>

      {/* Header + Add Button */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] px-4 py-3 flex items-center justify-between gap-4">
        <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
          Trade Execution Journal
        </h2>
        <button
          type="button"
          onClick={() => setShowForm((v) => !v)}
          className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-medium text-white hover:bg-blue-700 transition-colors whitespace-nowrap shrink-0"
        >
          <Plus className="w-3.5 h-3.5" />
          {showForm ? 'Cancel' : 'Log Trade'}
        </button>
      </div>

      {showForm && (
        <form
          onSubmit={handleCreate}
          className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3"
        >
          <div>
            <label className="block text-xs text-slate-500 dark:text-slate-400 mb-1">Pair</label>
            <select
              value={pair}
              onChange={(e) => setPair(e.target.value as PairSymbol)}
              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-1.5 text-xs text-slate-900 dark:text-slate-100"
            >
              {PAIRS.map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs text-slate-500 dark:text-slate-400 mb-1">Direction</label>
            <select
              value={direction}
              onChange={(e) => setDirection(e.target.value as Direction)}
              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-1.5 text-xs text-slate-900 dark:text-slate-100"
            >
              <option value="BUY">BUY</option>
              <option value="SELL">SELL</option>
            </select>
          </div>
          <div>
            <label className="block text-xs text-slate-500 dark:text-slate-400 mb-1">Outcome</label>
            <select
              value={outcome}
              onChange={(e) => setOutcome(e.target.value as SignalStatus)}
              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-1.5 text-xs text-slate-900 dark:text-slate-100"
            >
              {OUTCOMES.map((o) => (
                <option key={o} value={o}>
                  {o}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs text-slate-500 dark:text-slate-400 mb-1">Session</label>
            <select
              value={session}
              onChange={(e) => setSession(e.target.value as SessionName)}
              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-1.5 text-xs text-slate-900 dark:text-slate-100"
            >
              <option value="LONDON">LONDON</option>
              <option value="NEW_YORK">NEW_YORK</option>
              <option value="OFF_SESSION">OFF_SESSION</option>
            </select>
          </div>
          <div>
            <label className="block text-xs text-slate-500 dark:text-slate-400 mb-1">Entry Price</label>
            <input
              type="number"
              step="any"
              value={entryPrice}
              onChange={(e) => setEntryPrice(e.target.value)}
              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-1.5 text-xs font-mono text-slate-900 dark:text-slate-100"
            />
          </div>
          <div>
            <label className="block text-xs text-slate-500 dark:text-slate-400 mb-1">Stop Loss</label>
            <input
              type="number"
              step="any"
              value={stopLoss}
              onChange={(e) => setStopLoss(e.target.value)}
              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-1.5 text-xs font-mono text-slate-900 dark:text-slate-100"
            />
          </div>
          <div>
            <label className="block text-xs text-slate-500 dark:text-slate-400 mb-1">TP1 / TP2</label>
            <div className="flex gap-2">
              <input
                type="number"
                step="any"
                value={takeProfit1}
                onChange={(e) => setTakeProfit1(e.target.value)}
                className="w-1/2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-2 py-1.5 text-xs font-mono text-slate-900 dark:text-slate-100"
              />
              <input
                type="number"
                step="any"
                value={takeProfit2}
                onChange={(e) => setTakeProfit2(e.target.value)}
                className="w-1/2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-2 py-1.5 text-xs font-mono text-slate-900 dark:text-slate-100"
              />
            </div>
          </div>
          <div>
            <label className="block text-xs text-slate-500 dark:text-slate-400 mb-1">PnL (Pips / R)</label>
            <div className="flex gap-2">
              <input
                type="number"
                step="any"
                value={pnlPips}
                onChange={(e) => setPnlPips(e.target.value)}
                className="w-1/2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-2 py-1.5 text-xs font-mono text-slate-900 dark:text-slate-100"
              />
              <input
                type="number"
                step="any"
                value={rMultiple}
                onChange={(e) => setRMultiple(e.target.value)}
                className="w-1/2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-2 py-1.5 text-xs font-mono text-slate-900 dark:text-slate-100"
              />
            </div>
          </div>
          <div className="sm:col-span-2 lg:col-span-3">
            <label className="block text-xs text-slate-500 dark:text-slate-400 mb-1">
              Execution Notes
            </label>
            <input
              type="text"
              maxLength={1000}
              placeholder="H4 bias, H1 OB reaction, sweep timing, FVG midpoint fill notes..."
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-1.5 text-xs text-slate-900 dark:text-slate-100"
            />
          </div>
          <div className="flex items-end">
            <button
              type="submit"
              disabled={submitting}
              className="w-full rounded-lg bg-blue-600 py-1.5 text-xs font-medium text-white hover:bg-blue-700 disabled:opacity-50"
            >
              {submitting ? 'Saving...' : 'Save Entry'}
            </button>
          </div>
        </form>
      )}

      {/* Journal List */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] divide-y divide-slate-200 dark:divide-slate-800">
        {journalEntries.length === 0 ? (
          <div className="p-8 text-center space-y-2">
            <p className="text-sm font-medium text-slate-700 dark:text-slate-200">
              Your Trade Journal is empty.
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Log trades directly from live Desk signals or use the Log Trade button above.
            </p>
          </div>
        ) : (
          journalEntries.map((entry) => {
            const isTerminal = TERMINAL.has(entry.outcome);
            const draftNote = editingNotes[entry.id] ?? entry.notes;
            return (
              <div key={entry.id} className="p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-3 text-sm">
                    <span className="font-semibold text-slate-900 dark:text-slate-100">
                      {entry.pair}
                    </span>
                    <span
                      className={`font-semibold text-xs ${
                        entry.direction === 'BUY'
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-red-600 dark:text-red-400'
                      }`}
                    >
                      {entry.direction}
                    </span>
                    <span className="text-xs text-slate-500 dark:text-slate-400">
                      {entry.entryMode} · {entry.session} · {entry.createdAt.slice(0, 10)}
                    </span>
                  </div>

                  <div className="flex items-center gap-3 font-mono tabular-nums text-xs">
                    <span
                      className={`font-semibold ${
                        entry.pnlPips >= 0
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-red-600 dark:text-red-400'
                      }`}
                    >
                      {entry.pnlPips >= 0 ? '+' : ''}
                      {entry.pnlPips}p ({entry.rMultiple}R)
                    </span>
                    {!isTerminal ? (
                      <select
                        value={entry.outcome}
                        onChange={(e) =>
                          updateJournalEntry(entry.id, { outcome: e.target.value as SignalStatus })
                        }
                        className="rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-2 py-1 text-xs text-slate-800 dark:text-slate-200"
                      >
                        {OUTCOMES.map((o) => (
                          <option key={o} value={o}>
                            {o}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <span className="text-slate-600 dark:text-slate-300">{entry.outcome}</span>
                    )}
                    <button
                      type="button"
                      onClick={() => deleteJournalEntry(entry.id)}
                      aria-label="Delete journal entry"
                      className="text-slate-400 hover:text-red-500 transition-colors"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-4 text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                  <span>Entry {entry.entryPrice}</span>
                  <span>SL {entry.stopLoss}</span>
                  <span>TP1 {entry.takeProfit1}</span>
                  <span>TP2 {entry.takeProfit2}</span>
                </div>

                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    maxLength={1000}
                    value={draftNote}
                    onChange={(e) =>
                      setEditingNotes((prev) => ({ ...prev, [entry.id]: e.target.value }))
                    }
                    placeholder="Add execution review notes..."
                    className="flex-1 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 px-3 py-1.5 text-xs text-slate-800 dark:text-slate-200"
                  />
                  {draftNote !== entry.notes && (
                    <button
                      type="button"
                      onClick={() => updateJournalEntry(entry.id, { notes: draftNote })}
                      className="inline-flex items-center gap-1 rounded-lg border border-blue-500/40 bg-blue-500/10 px-3 py-1.5 text-xs font-medium text-blue-600 dark:text-blue-400"
                    >
                      <Save className="w-3.5 h-3.5" />
                      Save
                    </button>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};
