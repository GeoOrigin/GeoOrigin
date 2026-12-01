import { getDailyInventions } from '../data/inventions';

export const PLAYER_DAY_STORAGE_PREFIX = 'erfunden_wo_day_v1_';
export const PLAYER_STREAK_STORAGE_KEY = 'erfunden_wo_streak_v1';

export interface StoredRoundSnapshot {
  guessIds: string[];
  status: 'playing' | 'solved' | 'failed';
  score: number;
  hintUsed?: boolean;
}

export interface StoredDaySnapshot {
  date: string;
  activeRoundIndex: number;
  rounds: Record<string, StoredRoundSnapshot>;
}

export interface GuessDistributionRow {
  key: '1' | '2' | '3' | '4' | '5' | '6' | '7' | 'failed';
  guesses: number | null;
  count: number;
  isFailed: boolean;
}

export interface LocalPlayerStats {
  completedDaysCount: number;
  startedDaysCount: number;
  currentStreak: number;
  longestStreak: number;
  bestDayScore: number | null;
  averageDayScore: number | null;
  totalRoundsFinished: number;
  solvedRounds: number;
  failedRounds: number;
  hintsUsedCount: number;
  solveRatePercent: number;
  averageGuessesWhenSolved: number | null;
  guessDistribution: GuessDistributionRow[];
}

function shiftDateUtc(dateStr: string, deltaDays: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  if (!y || !m || !d) return dateStr;
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  return dt.toISOString().slice(0, 10);
}

function parseDayKey(key: string): string | null {
  if (!key.startsWith(PLAYER_DAY_STORAGE_PREFIX)) return null;
  const datePart = key.slice(PLAYER_DAY_STORAGE_PREFIX.length);
  return /^\d{4}-\d{2}-\d{2}$/.test(datePart) ? datePart : null;
}

export function computeLocalPlayerStats(params: {
  todayDate: string;
  playedDates: string[];
  liveDayState?: StoredDaySnapshot;
}): LocalPlayerStats {
  const { todayDate, playedDates, liveDayState } = params;
  const dayMap = new Map<string, StoredDaySnapshot>();

  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      for (let i = 0; i < window.localStorage.length; i++) {
        const key = window.localStorage.key(i);
        if (!key) continue;
        const dateStr = parseDayKey(key);
        if (!dateStr) continue;
        const raw = window.localStorage.getItem(key);
        if (!raw) continue;
        try {
          const parsed = JSON.parse(raw) as StoredDaySnapshot;
          if (parsed && parsed.date === dateStr && parsed.rounds && typeof parsed.rounds === 'object') {
            dayMap.set(dateStr, parsed);
          }
        } catch {
          // skip malformed day entries
        }
      }
    } catch {
      // ignore localStorage access restrictions
    }
  }

  if (liveDayState && /^\d{4}-\d{2}-\d{2}$/.test(liveDayState.date)) {
    dayMap.set(liveDayState.date, liveDayState);
  }

  const completedDatesSet = new Set<string>(
    playedDates.filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d))
  );

  let completedDaysCount = 0;
  let startedDaysCount = 0;
  let bestDayScore: number | null = null;
  let completedScoreSum = 0;

  let totalRoundsFinished = 0;
  let solvedRounds = 0;
  let failedRounds = 0;
  let hintsUsedCount = 0;
  let totalSolvedGuesses = 0;
  const guessCounts = [0, 0, 0, 0, 0, 0, 0];

  for (const [dateStr, day] of dayMap.entries()) {
    const dayInventions = getDailyInventions(dateStr);
    let finishedInDay = 0;
    let startedInDay = false;
    let dayScore = 0;

    for (const inv of dayInventions) {
      const round = day.rounds[inv.id];
      if (!round) continue;
      const attempts = Array.isArray(round.guessIds) ? round.guessIds.length : 0;
      if (attempts > 0 || round.status === 'solved' || round.status === 'failed') {
        startedInDay = true;
      }

      if (round.status === 'solved' || round.status === 'failed') {
        finishedInDay++;
        totalRoundsFinished++;
        const roundScore = Number.isFinite(round.score) ? Number(round.score) : 0;
        dayScore += roundScore;
        if (round.hintUsed) {
          hintsUsedCount++;
        }

        if (round.status === 'solved') {
          solvedRounds++;
          const clampedAttempts = Math.min(7, Math.max(1, attempts || 1));
          guessCounts[clampedAttempts - 1]++;
          totalSolvedGuesses += clampedAttempts;
        } else {
          failedRounds++;
        }
      }
    }

    if (startedInDay) {
      startedDaysCount++;
    }

    if (dayInventions.length > 0 && finishedInDay === dayInventions.length) {
      completedDaysCount++;
      completedDatesSet.add(dateStr);
      completedScoreSum += dayScore;
      if (bestDayScore === null || dayScore > bestDayScore) {
        bestDayScore = dayScore;
      }
    }
  }

  // Current consecutive streak ending today (or yesterday if today isn't completed yet)
  let currentStreak = 0;
  let cursor = completedDatesSet.has(todayDate)
    ? todayDate
    : shiftDateUtc(todayDate, -1);
  while (completedDatesSet.has(cursor)) {
    currentStreak++;
    cursor = shiftDateUtc(cursor, -1);
  }

  // Longest consecutive streak across all completed dates
  const sortedCompletedDates = Array.from(completedDatesSet).sort();
  let longestStreak = 0;
  let run = 0;
  let prevDate: string | null = null;
  for (const d of sortedCompletedDates) {
    if (prevDate && shiftDateUtc(prevDate, 1) === d) {
      run++;
    } else {
      run = 1;
    }
    if (run > longestStreak) {
      longestStreak = run;
    }
    prevDate = d;
  }

  const averageDayScore =
    completedDaysCount > 0 ? Math.round(completedScoreSum / completedDaysCount) : null;
  const solveRatePercent =
    totalRoundsFinished > 0 ? Math.round((solvedRounds / totalRoundsFinished) * 100) : 0;
  const averageGuessesWhenSolved =
    solvedRounds > 0 ? Number((totalSolvedGuesses / solvedRounds).toFixed(1)) : null;

  const guessDistribution: GuessDistributionRow[] = [
    ...([1, 2, 3, 4, 5, 6, 7] as const).map((n, idx) => ({
      key: String(n) as GuessDistributionRow['key'],
      guesses: n,
      count: guessCounts[idx],
      isFailed: false,
    })),
    {
      key: 'failed',
      guesses: null,
      count: failedRounds,
      isFailed: true,
    },
  ];

  return {
    completedDaysCount: Math.max(completedDaysCount, sortedCompletedDates.length),
    startedDaysCount: Math.max(startedDaysCount, sortedCompletedDates.length),
    currentStreak,
    longestStreak,
    bestDayScore,
    averageDayScore,
    totalRoundsFinished,
    solvedRounds,
    failedRounds,
    hintsUsedCount,
    solveRatePercent,
    averageGuessesWhenSolved,
    guessDistribution,
  };
}
