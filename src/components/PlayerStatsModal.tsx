import React, { useMemo } from 'react';
import { BarChart3, CheckCircle2, Flame, Keyboard, Lightbulb, Trophy, X } from 'lucide-react';
import { AppLanguage, formatNumberLocale } from '../i18n/translations';
import { computeLocalPlayerStats, StoredDaySnapshot } from '../utils/playerStats';

interface PlayerStatsModalProps {
  isOpen: boolean;
  onClose: () => void;
  todayDate: string;
  playedDates: string[];
  liveDayState: StoredDaySnapshot;
  lang: AppLanguage;
}

export const PlayerStatsModal: React.FC<PlayerStatsModalProps> = ({
  isOpen,
  onClose,
  todayDate,
  playedDates,
  liveDayState,
  lang,
}) => {
  const isEn = lang === 'en';

  const stats = useMemo(() => {
    if (!isOpen) return null;
    return computeLocalPlayerStats({
      todayDate,
      playedDates,
      liveDayState,
    });
  }, [isOpen, todayDate, playedDates, liveDayState]);

  if (!isOpen || !stats) return null;

  const maxBucketCount = Math.max(1, ...stats.guessDistribution.map((b) => b.count));

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center overflow-hidden bg-black/55 p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="player-stats-title"
        className="flex max-h-[88vh] w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-[#E6E2DA] dark:border-[#2C323E] bg-white dark:bg-[#191D24] shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex shrink-0 items-center justify-between border-b border-[#EFECE4] dark:border-[#262B35] px-5 py-4">
          <div className="flex items-center gap-2">
            <BarChart3 className="h-4.5 w-4.5 text-[#F59E0B]" />
            <div>
              <h2
                id="player-stats-title"
                className="font-display text-lg font-bold leading-tight text-[#16191D] dark:text-[#F8FAFC]"
              >
                {isEn ? 'Your Personal Statistics' : 'Deine persönliche Statistik'}
              </h2>
              <p className="text-[11px] text-[#6B7280] dark:text-[#9CA3AF]">
                {isEn
                  ? 'Saved locally in your browser'
                  : 'Lokal in deinem Browser gespeichert'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label={isEn ? 'Close statistics' : 'Statistik schließen'}
            className="rounded-lg p-1.5 text-[#6B7280] dark:text-[#9CA3AF] hover:bg-[#F7F5F0] dark:hover:bg-[#232832] hover:text-[#16191D] dark:hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto overscroll-contain px-5 py-4 space-y-4">
          {stats.totalRoundsFinished === 0 && stats.completedDaysCount === 0 ? (
            <div className="rounded-xl border border-dashed border-[#E6E2DA] dark:border-[#2C323E] bg-[#FAF9F6] dark:bg-[#111317] px-4 py-8 text-center">
              <Trophy className="mx-auto mb-2 h-7 w-7 text-[#F59E0B]/80" />
              <p className="text-sm font-semibold text-[#16191D] dark:text-[#F8FAFC]">
                {isEn ? 'No completed rounds yet' : 'Noch keine abgeschlossenen Runden'}
              </p>
              <p className="mt-1 text-xs leading-relaxed text-[#6B7280] dark:text-[#9CA3AF]">
                {isEn
                  ? 'Play your first invention round — your personal solve rate, streak, best score, and guess distribution will appear right here.'
                  : 'Spiele deine erste Runde – hier siehst du anschließend deine echte Lösungsquote, Serie, Bestpunktzahl und Versuchsverteilung.'}
              </p>
            </div>
          ) : (
            <>
              {/* 4 KPI Summary Cells */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                <div className="rounded-xl border border-[#EFECE4] dark:border-[#262B35] bg-[#FAF9F6] dark:bg-[#111317] p-3">
                  <div className="text-[11px] font-medium text-[#6B7280] dark:text-[#9CA3AF]">
                    {isEn ? 'Completed Days' : 'Gespielte Tage'}
                  </div>
                  <div className="mt-1 font-mono-tabular text-2xl font-extrabold text-[#16191D] dark:text-[#F8FAFC]">
                    {formatNumberLocale(stats.completedDaysCount, lang)}
                  </div>
                  <div className="mt-0.5 font-mono-tabular text-[10.5px] text-[#6B7280] dark:text-[#9CA3AF]">
                    {isEn
                      ? `${stats.totalRoundsFinished} rounds`
                      : `${stats.totalRoundsFinished} Runden`}
                  </div>
                </div>

                <div className="rounded-xl border border-[#EFECE4] dark:border-[#262B35] bg-[#FAF9F6] dark:bg-[#111317] p-3">
                  <div className="text-[11px] font-medium text-[#6B7280] dark:text-[#9CA3AF]">
                    {isEn ? 'Solve Rate' : 'Lösungsquote'}
                  </div>
                  <div className="mt-1 font-mono-tabular text-2xl font-extrabold text-[#15803D] dark:text-[#4ADE80]">
                    {stats.solveRatePercent} %
                  </div>
                  <div className="mt-0.5 font-mono-tabular text-[10.5px] text-[#6B7280] dark:text-[#9CA3AF]">
                    {stats.solvedRounds} / {stats.totalRoundsFinished}{' '}
                    {isEn ? 'solved' : 'gelöst'}
                  </div>
                </div>

                <div className="rounded-xl border border-[#EFECE4] dark:border-[#262B35] bg-[#FAF9F6] dark:bg-[#111317] p-3">
                  <div className="flex items-center gap-1 text-[11px] font-medium text-[#6B7280] dark:text-[#9CA3AF]">
                    <Flame className="h-3 w-3 text-[#F59E0B]" />
                    <span>{isEn ? 'Current Streak' : 'Aktuelle Serie'}</span>
                  </div>
                  <div className="mt-1 font-mono-tabular text-2xl font-extrabold text-[#16191D] dark:text-[#F8FAFC]">
                    {formatNumberLocale(stats.currentStreak, lang)}
                  </div>
                  <div className="mt-0.5 font-mono-tabular text-[10.5px] text-[#6B7280] dark:text-[#9CA3AF]">
                    {isEn
                      ? `Best: ${stats.longestStreak} d`
                      : `Rekord: ${stats.longestStreak} T`}
                  </div>
                </div>

                <div className="rounded-xl border border-[#EFECE4] dark:border-[#262B35] bg-[#FAF9F6] dark:bg-[#111317] p-3">
                  <div className="text-[11px] font-medium text-[#6B7280] dark:text-[#9CA3AF]">
                    {isEn ? 'Best Day' : 'Bester Tag'}
                  </div>
                  <div className="mt-1 font-mono-tabular text-2xl font-extrabold text-[#B45309] dark:text-[#FBBF24]">
                    {stats.bestDayScore !== null
                      ? formatNumberLocale(stats.bestDayScore, lang)
                      : '–'}
                  </div>
                  <div className="mt-0.5 font-mono-tabular text-[10.5px] text-[#6B7280] dark:text-[#9CA3AF]">
                    {stats.averageDayScore !== null
                      ? isEn
                        ? `Avg: ${stats.averageDayScore} pts`
                        : `Ø ${stats.averageDayScore} Pkt`
                      : isEn
                      ? 'Finish 5 rounds'
                      : 'Ab 5 Runden'}
                  </div>
                </div>
              </div>

              {/* Guess Distribution Bar Chart */}
              <div className="rounded-xl border border-[#EFECE4] dark:border-[#262B35] bg-[#FAF9F6] dark:bg-[#111317] p-3.5">
                <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-xs font-bold text-[#16191D] dark:text-[#F8FAFC]">
                    <CheckCircle2 className="h-3.5 w-3.5 text-[#16A34A]" />
                    <span>
                      {isEn ? 'Guess Distribution (per Round)' : 'Versuchsverteilung (pro Runde)'}
                    </span>
                  </div>
                  {stats.averageGuessesWhenSolved !== null && (
                    <span className="font-mono-tabular text-[11px] font-medium text-[#6B7280] dark:text-[#9CA3AF]">
                      {isEn
                        ? `Avg: ${stats.averageGuessesWhenSolved} guesses`
                        : `Ø ${String(stats.averageGuessesWhenSolved).replace('.', ',')} Versuche`}
                    </span>
                  )}
                </div>

                <div className="space-y-1.5">
                  {stats.guessDistribution.map((row) => {
                    const widthPct =
                      row.count > 0 ? Math.max(8, Math.round((row.count / maxBucketCount) * 100)) : 0;

                    return (
                      <div key={row.key} className="flex items-center gap-2.5 text-xs">
                        <span
                          className={`w-6 shrink-0 text-right font-mono-tabular font-semibold ${
                            row.isFailed
                              ? 'text-[#B91C1C] dark:text-[#F87171]'
                              : 'text-[#474D54] dark:text-[#CBD5E1]'
                          }`}
                          title={
                            row.isFailed
                              ? isEn
                                ? 'Unsolved / Given up'
                                : 'Nicht gelöst / Aufgegeben'
                              : isEn
                              ? `Solved in ${row.key}`
                              : `Gelöst in ${row.key}`
                          }
                        >
                          {row.isFailed ? '✕' : `${row.key}.`}
                        </span>

                        <div className="relative flex h-6 flex-1 items-center rounded-md bg-[#EDEAE2]/70 dark:bg-[#1E222A] px-1">
                          {row.count > 0 ? (
                            <div
                              className={`flex h-4.5 items-center justify-end rounded-sm px-2 font-mono-tabular text-[11px] font-bold text-white transition-all ${
                                row.isFailed
                                  ? 'bg-[#DC2626] dark:bg-[#EF4444]'
                                  : row.guesses && row.guesses <= 2
                                  ? 'bg-[#16A34A] dark:bg-[#22C55E]'
                                  : 'bg-[#F59E0B]'
                              }`}
                              style={{ width: `${widthPct}%` }}
                            >
                              {row.count}
                            </div>
                          ) : (
                            <span className="px-1.5 font-mono-tabular text-[11px] text-[#94A3B8] dark:text-[#64748B]">
                              0
                            </span>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>

                {stats.hintsUsedCount > 0 && (
                  <div className="mt-3 flex items-center gap-1.5 border-t border-[#E6E2DA] dark:border-[#262B35] pt-2.5 text-[11px] text-[#6B7280] dark:text-[#9CA3AF]">
                    <Lightbulb className="h-3.5 w-3.5 text-[#D97706] dark:text-[#FBBF24]" />
                    <span>
                      {isEn
                        ? `Optional hint used in ${stats.hintsUsedCount} ${
                            stats.hintsUsedCount === 1 ? 'round' : 'rounds'
                          }`
                        : `Optionaler Tipp in ${stats.hintsUsedCount} ${
                            stats.hintsUsedCount === 1 ? 'Runde' : 'Runden'
                          } genutzt`}
                    </span>
                  </div>
                )}
              </div>
            </>
          )}

          {/* Desktop Keyboard Shortcuts Reference */}
          <div className="hidden sm:block rounded-xl border border-[#EFECE4] dark:border-[#262B35] bg-[#FAF9F6] dark:bg-[#111317] p-3.5">
            <div className="mb-2 flex items-center gap-1.5 text-xs font-bold text-[#16191D] dark:text-[#F8FAFC]">
              <Keyboard className="h-3.5 w-3.5 text-[#F59E0B]" />
              <span>{isEn ? 'Desktop Keyboard Shortcuts' : 'Tastaturkürzel am Desktop'}</span>
            </div>
            <div className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-[11px] text-[#474D54] dark:text-[#CBD5E1]">
              <div className="flex items-center justify-between gap-2">
                <span>{isEn ? 'Focus country search' : 'Ländersuche fokussieren'}</span>
                <kbd className="rounded border border-[#D8D2C5] dark:border-[#2C323E] bg-white dark:bg-[#191D24] px-1.5 py-0.5 font-mono-tabular text-[10px] font-semibold">
                  /
                </kbd>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span>{isEn ? 'Switch rounds' : 'Runde wechseln'}</span>
                <kbd className="rounded border border-[#D8D2C5] dark:border-[#2C323E] bg-white dark:bg-[#191D24] px-1.5 py-0.5 font-mono-tabular text-[10px] font-semibold">
                  1–5 · ←/→
                </kbd>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span>{isEn ? 'Next round / Summary' : 'Weiter / Übersicht'}</span>
                <kbd className="rounded border border-[#D8D2C5] dark:border-[#2C323E] bg-white dark:bg-[#191D24] px-1.5 py-0.5 font-mono-tabular text-[10px] font-semibold">
                  Enter / O
                </kbd>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span>{isEn ? 'Hint · Stats · Rules' : 'Tipp · Statistik · Regeln'}</span>
                <kbd className="rounded border border-[#D8D2C5] dark:border-[#2C323E] bg-white dark:bg-[#191D24] px-1.5 py-0.5 font-mono-tabular text-[10px] font-semibold">
                  H · S · ?
                </kbd>
              </div>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="flex shrink-0 justify-end border-t border-[#EFECE4] dark:border-[#262B35] px-5 py-3">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl bg-[#F7A94B] px-4 py-2 text-xs sm:text-sm font-semibold text-[#16191D] hover:bg-[#F59E0B]"
          >
            {isEn ? 'Close' : 'Schließen'}
          </button>
        </div>
      </div>
    </div>
  );
};
