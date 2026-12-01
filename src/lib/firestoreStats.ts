import {
  collection,
  doc,
  getDocs,
  increment,
  limit,
  query,
  serverTimestamp,
  setDoc,
  where,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from './firebase';

export interface ScoreBin {
  min: number;
  max: number;
  count: number;
}

export interface DayStatsResult {
  date: string;
  myScore: number;
  rank: number;
  totalPlayers: number;
  betterThanPercent: number;
  worseThanPercent: number;
  mean: number;
  stdDev: number;
  bins: ScoreBin[];
}

export type TrackEventName =
  | 'page_view'
  | 'round_guess'
  | 'round_solved'
  | 'round_failed'
  | 'hint_used'
  | 'share_opened'
  | 'share_downloaded'
  | 'hub_opened';

export interface DailySeriesPoint {
  date: string;
  pageViews: number;
  uniqueVisitors: number;
  completedPlayers: number;
  avgScore: number;
  guesses: number;
  solvedRounds: number;
  hintsUsed: number;
  sharesOpened: number;
}

export interface InventionStatPoint {
  id: string;
  guesses: number;
  solved: number;
  failed: number;
  hints: number;
  solveRate: number | null;
}

export interface AdminMetricsData {
  generatedAt: string;
  today: string;
  authMode: 'env' | 'claimed' | 'google';
  summary: {
    totalPageViews: number;
    todayPageViews: number;
    totalUniqueVisitors: number;
    todayUniqueVisitors: number;
    totalCompletedDays: number;
    todayCompletedDays: number;
    avgDailyScore: number;
    avgSolvedPerDay: number;
    completionRatePercent: number;
    totalGuesses: number;
    totalSolvedRounds: number;
    totalFailedRounds: number;
    totalHintsUsed: number;
    totalSharesOpened: number;
    totalSharesDownloaded: number;
    totalHubOpens: number;
  };
  devices: {
    mobile: number;
    desktop: number;
  };
  themes: {
    light: number;
    dark: number;
  };
  dailySeries: DailySeriesPoint[];
  topInventions: InventionStatPoint[];
}

const DATE_RE = /^20[2-9][0-9]-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$/;
const VISITOR_FLAG_PREFIX = 'geoorigin_fs_visited_v1_';

function isValidDateStr(date: string): boolean {
  return DATE_RE.test(date);
}

function sanitizePlayerId(raw: string): string {
  const cleaned = (raw || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 80);
  if (cleaned.length >= 6) return cleaned;
  return `sp_${cleaned}`.padEnd(10, '0');
}

function sanitizeInventionId(raw?: string): string | null {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim().slice(0, 64);
  if (trimmed.length < 2) return null;
  if (!/^[a-zA-Z0-9_\-äöüÄÖÜß]+$/.test(trimmed)) return null;
  return trimmed;
}

function shiftDate(dateStr: string, deltaDays: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  return dt.toISOString().slice(0, 10);
}

export function getBerlinTodayDate(): string {
  try {
    return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Berlin' }).format(new Date());
  } catch {
    return new Date().toISOString().slice(0, 10);
  }
}

async function computeVisitorHash(date: string, visitorId: string): Promise<string> {
  const input = `geoorigin-v1:${date}:${visitorId}`;
  try {
    if (typeof crypto !== 'undefined' && crypto.subtle) {
      const bytes = new TextEncoder().encode(input);
      const digest = await crypto.subtle.digest('SHA-256', bytes);
      const hex = Array.from(new Uint8Array(digest))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
      return hex.slice(0, 16);
    }
  } catch {
    // Fallback deterministic 16-hex hash below
  }
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < input.length; i++) {
    const ch = input.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ ch, 0x85ebca6b) >>> 0;
  }
  return (h1.toString(16).padStart(8, '0') + h2.toString(16).padStart(8, '0')).slice(0, 16);
}

function computeRankSummary(scores: number[], myScore: number) {
  const totalPlayers = scores.length;
  if (totalPlayers === 0) {
    return {
      rank: 1,
      totalPlayers: 0,
      betterThanPercent: 0,
      worseThanPercent: 0,
    };
  }
  if (totalPlayers === 1) {
    return {
      rank: 1,
      totalPlayers: 1,
      betterThanPercent: 100,
      worseThanPercent: 0,
    };
  }

  let strictlyBetter = 0;
  let strictlyWorse = 0;
  let equalCount = 0;

  for (const s of scores) {
    if (s > myScore) strictlyBetter++;
    else if (s < myScore) strictlyWorse++;
    else equalCount++;
  }

  const rank = strictlyBetter + 1;
  const betterThanPercent =
    Math.round(((strictlyWorse + Math.max(0, equalCount - 1) * 0.5) / (totalPlayers - 1)) * 1000) /
    10;
  const worseThanPercent = Math.round((100 - betterThanPercent) * 10) / 10;

  return {
    rank,
    totalPlayers,
    betterThanPercent,
    worseThanPercent,
  };
}

function computeDistributionStats(scores: number[]) {
  const n = scores.length;
  const binSize = 40;
  const binCount = 15;
  const bins: ScoreBin[] = Array.from({ length: binCount }, (_, idx) => ({
    min: idx * binSize,
    max: (idx + 1) * binSize,
    count: 0,
  }));

  if (n === 0) {
    return {
      mean: 0,
      stdDev: 0,
      bins,
    };
  }

  const mean = scores.reduce((acc, v) => acc + v, 0) / n;
  const variance = scores.reduce((acc, v) => acc + (v - mean) ** 2, 0) / n;
  const stdDev = Math.sqrt(variance);

  for (const s of scores) {
    const idx = Math.min(binCount - 1, Math.max(0, Math.floor(s / binSize)));
    bins[idx].count++;
  }

  return {
    mean: Math.round(mean * 10) / 10,
    stdDev: Math.round(stdDev * 10) / 10,
    bins,
  };
}

export async function submitDayStatsFirestore(params: {
  date: string;
  playerId: string;
  totalScore: number;
  totalAttempts: number;
  solvedCount: number;
}): Promise<DayStatsResult | null> {
  if (!isValidDateStr(params.date)) return null;

  const safePlayerId = sanitizePlayerId(params.playerId);
  const clampedScore = Math.max(0, Math.min(600, Math.round(params.totalScore)));
  const clampedAttempts = Math.max(0, Math.min(35, Math.round(params.totalAttempts)));
  const clampedSolved = Math.max(0, Math.min(5, Math.round(params.solvedCount)));

  const subPath = `dailyDays/${params.date}/submissions/${safePlayerId}`;
  try {
    await setDoc(doc(db, 'dailyDays', params.date, 'submissions', safePlayerId), {
      date: params.date,
      playerId: safePlayerId,
      totalScore: clampedScore,
      totalAttempts: clampedAttempts,
      solvedCount: clampedSolved,
      submittedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, subPath);
  }

  const listPath = `dailyDays/${params.date}/submissions`;
  let scores: number[] = [];
  try {
    const q = query(
      collection(db, 'dailyDays', params.date, 'submissions'),
      where('date', '==', params.date),
      limit(5000)
    );
    const snap = await getDocs(q);
    scores = snap.docs
      .map((d) => d.data()?.totalScore)
      .filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, listPath);
  }

  if (scores.length === 0) {
    scores = [clampedScore];
  }

  const rankSummary = computeRankSummary(scores, clampedScore);
  const dist = computeDistributionStats(scores);

  return {
    date: params.date,
    myScore: clampedScore,
    ...rankSummary,
    ...dist,
  };
}

export async function trackEventFirestore(params: {
  event: TrackEventName;
  date: string;
  visitorId: string;
  device: 'mobile' | 'desktop';
  theme: 'light' | 'dark';
  inventionId?: string;
}): Promise<void> {
  if (!isValidDateStr(params.date)) return;

  const isPageView = params.event === 'page_view';
  const dailyPath = `analyticsDaily/${params.date}`;

  try {
    await setDoc(
      doc(db, 'analyticsDaily', params.date),
      {
        date: params.date,
        pageViews: increment(isPageView ? 1 : 0),
        guesses: increment(params.event === 'round_guess' ? 1 : 0),
        solvedRounds: increment(params.event === 'round_solved' ? 1 : 0),
        failedRounds: increment(params.event === 'round_failed' ? 1 : 0),
        hintsUsed: increment(params.event === 'hint_used' ? 1 : 0),
        sharesOpened: increment(params.event === 'share_opened' ? 1 : 0),
        sharesDownloaded: increment(params.event === 'share_downloaded' ? 1 : 0),
        hubOpens: increment(params.event === 'hub_opened' ? 1 : 0),
        mobileViews: increment(isPageView && params.device === 'mobile' ? 1 : 0),
        desktopViews: increment(isPageView && params.device === 'desktop' ? 1 : 0),
        lightViews: increment(isPageView && params.theme === 'light' ? 1 : 0),
        darkViews: increment(isPageView && params.theme === 'dark' ? 1 : 0),
      },
      { merge: true }
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, dailyPath);
  }

  if (isPageView) {
    const safeVisitorId = sanitizePlayerId(params.visitorId);
    const visitorHash = await computeVisitorHash(params.date, safeVisitorId);
    const visitKey = `${VISITOR_FLAG_PREFIX}${params.date}_${visitorHash}`;
    let alreadyRecordedLocally = false;
    try {
      alreadyRecordedLocally = localStorage.getItem(visitKey) === '1';
      if (!alreadyRecordedLocally) {
        localStorage.setItem(visitKey, '1');
      }
    } catch {
      // ignore storage errors
    }

    if (!alreadyRecordedLocally) {
      const visitorPath = `analyticsDaily/${params.date}/visitors/${visitorHash}`;
      try {
        await setDoc(doc(db, 'analyticsDaily', params.date, 'visitors', visitorHash), {
          date: params.date,
          visitorHash,
          firstSeenAt: serverTimestamp(),
        });
      } catch (error) {
        // Note: if the same visitorHash already existed on server (e.g. cleared site flag),
        // update rule requires isAdmin(). Only surface via handleFirestoreError if unexpected.
        const msg = error instanceof Error ? error.message : String(error);
        if (!msg.toLowerCase().includes('insufficient permissions')) {
          handleFirestoreError(error, OperationType.CREATE, visitorPath);
        }
      }
    }
  }

  const safeInventionId = sanitizeInventionId(params.inventionId);
  if (
    safeInventionId &&
    (params.event === 'round_guess' ||
      params.event === 'round_solved' ||
      params.event === 'round_failed' ||
      params.event === 'hint_used')
  ) {
    const invPath = `analyticsInventions/${safeInventionId}`;
    try {
      await setDoc(
        doc(db, 'analyticsInventions', safeInventionId),
        {
          inventionId: safeInventionId,
          guesses: increment(params.event === 'round_guess' ? 1 : 0),
          solved: increment(params.event === 'round_solved' ? 1 : 0),
          failed: increment(params.event === 'round_failed' ? 1 : 0),
          hints: increment(params.event === 'hint_used' ? 1 : 0),
        },
        { merge: true }
      );
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, invPath);
    }
  }
}

export async function fetchAdminMetricsFirestore(): Promise<AdminMetricsData> {
  const today = getBerlinTodayDate();

  let dailyDocsSnap;
  try {
    dailyDocsSnap = await getDocs(query(collection(db, 'analyticsDaily'), limit(90)));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'analyticsDaily');
  }

  const dailyMap = new Map<
    string,
    {
      pageViews: number;
      guesses: number;
      solvedRounds: number;
      failedRounds: number;
      hintsUsed: number;
      sharesOpened: number;
      sharesDownloaded: number;
      hubOpens: number;
      mobileViews: number;
      desktopViews: number;
      lightViews: number;
      darkViews: number;
    }
  >();

  let totalPageViews = 0;
  let totalGuesses = 0;
  let totalSolvedRounds = 0;
  let totalFailedRounds = 0;
  let totalHintsUsed = 0;
  let totalSharesOpened = 0;
  let totalSharesDownloaded = 0;
  let totalHubOpens = 0;
  let mobileDevices = 0;
  let desktopDevices = 0;
  let lightThemes = 0;
  let darkThemes = 0;

  for (const d of dailyDocsSnap.docs) {
    const data = d.data();
    const date = typeof data.date === 'string' ? data.date : d.id;
    const row = {
      pageViews: Number(data.pageViews || 0),
      guesses: Number(data.guesses || 0),
      solvedRounds: Number(data.solvedRounds || 0),
      failedRounds: Number(data.failedRounds || 0),
      hintsUsed: Number(data.hintsUsed || 0),
      sharesOpened: Number(data.sharesOpened || 0),
      sharesDownloaded: Number(data.sharesDownloaded || 0),
      hubOpens: Number(data.hubOpens || 0),
      mobileViews: Number(data.mobileViews || 0),
      desktopViews: Number(data.desktopViews || 0),
      lightViews: Number(data.lightViews || 0),
      darkViews: Number(data.darkViews || 0),
    };
    dailyMap.set(date, row);
    totalPageViews += row.pageViews;
    totalGuesses += row.guesses;
    totalSolvedRounds += row.solvedRounds;
    totalFailedRounds += row.failedRounds;
    totalHintsUsed += row.hintsUsed;
    totalSharesOpened += row.sharesOpened;
    totalSharesDownloaded += row.sharesDownloaded;
    totalHubOpens += row.hubOpens;
    mobileDevices += row.mobileViews;
    desktopDevices += row.desktopViews;
    lightThemes += row.lightViews;
    darkThemes += row.darkViews;
  }

  const last14Dates: string[] = [];
  for (let i = 13; i >= 0; i--) {
    last14Dates.push(shiftDate(today, -i));
  }

  const perDayResults = await Promise.all(
    last14Dates.map(async (d) => {
      const subPath = `dailyDays/${d}/submissions`;
      let subSnap;
      try {
        subSnap = await getDocs(
          query(collection(db, 'dailyDays', d, 'submissions'), where('date', '==', d), limit(5000))
        );
      } catch (error) {
        handleFirestoreError(error, OperationType.LIST, subPath);
      }

      const visPath = `analyticsDaily/${d}/visitors`;
      let visSnap;
      try {
        visSnap = await getDocs(query(collection(db, 'analyticsDaily', d, 'visitors'), limit(5000)));
      } catch (error) {
        handleFirestoreError(error, OperationType.LIST, visPath);
      }

      const scores = subSnap.docs
        .map((docSnap) => Number(docSnap.data()?.totalScore || 0))
        .filter((v) => Number.isFinite(v));
      const solvedCounts = subSnap.docs
        .map((docSnap) => Number(docSnap.data()?.solvedCount || 0))
        .filter((v) => Number.isFinite(v));

      return {
        date: d,
        completedPlayers: subSnap.size,
        uniqueVisitors: visSnap.size,
        scoreSum: scores.reduce((a, b) => a + b, 0),
        solvedSum: solvedCounts.reduce((a, b) => a + b, 0),
      };
    })
  );

  // Also include any older known analyticsDaily dates outside last 14 days for total sums
  const extraDates = Array.from(dailyMap.keys()).filter((d) => !last14Dates.includes(d));
  const extraResults = await Promise.all(
    extraDates.map(async (d) => {
      const subPath = `dailyDays/${d}/submissions`;
      let subSnap;
      try {
        subSnap = await getDocs(
          query(collection(db, 'dailyDays', d, 'submissions'), where('date', '==', d), limit(5000))
        );
      } catch (error) {
        handleFirestoreError(error, OperationType.LIST, subPath);
      }
      const visPath = `analyticsDaily/${d}/visitors`;
      let visSnap;
      try {
        visSnap = await getDocs(query(collection(db, 'analyticsDaily', d, 'visitors'), limit(5000)));
      } catch (error) {
        handleFirestoreError(error, OperationType.LIST, visPath);
      }
      const scores = subSnap.docs.map((docSnap) => Number(docSnap.data()?.totalScore || 0));
      const solvedCounts = subSnap.docs.map((docSnap) => Number(docSnap.data()?.solvedCount || 0));
      return {
        date: d,
        completedPlayers: subSnap.size,
        uniqueVisitors: visSnap.size,
        scoreSum: scores.reduce((a, b) => a + b, 0),
        solvedSum: solvedCounts.reduce((a, b) => a + b, 0),
      };
    })
  );

  const allDayResults = [...perDayResults, ...extraResults];
  const totalCompletedDays = allDayResults.reduce((acc, r) => acc + r.completedPlayers, 0);
  const totalUniqueVisitors = allDayResults.reduce((acc, r) => acc + r.uniqueVisitors, 0);
  const totalScoreSum = allDayResults.reduce((acc, r) => acc + r.scoreSum, 0);
  const totalSolvedCountSum = allDayResults.reduce((acc, r) => acc + r.solvedSum, 0);

  const todayRow = dailyMap.get(today);
  const todayStats = perDayResults.find((r) => r.date === today);

  const avgDailyScore =
    totalCompletedDays > 0 ? Math.round(totalScoreSum / totalCompletedDays) : 0;
  const avgSolvedPerDay =
    totalCompletedDays > 0 ? Math.round((totalSolvedCountSum / totalCompletedDays) * 10) / 10 : 0;
  const completionRatePercent =
    totalUniqueVisitors > 0
      ? Math.min(100, Math.round((totalCompletedDays / totalUniqueVisitors) * 1000) / 10)
      : 0;

  const dailySeries: DailySeriesPoint[] = perDayResults.map((r) => {
    const a = dailyMap.get(r.date);
    return {
      date: r.date,
      pageViews: a?.pageViews || 0,
      uniqueVisitors: r.uniqueVisitors,
      completedPlayers: r.completedPlayers,
      avgScore: r.completedPlayers > 0 ? Math.round(r.scoreSum / r.completedPlayers) : 0,
      guesses: a?.guesses || 0,
      solvedRounds: a?.solvedRounds || 0,
      hintsUsed: a?.hintsUsed || 0,
      sharesOpened: a?.sharesOpened || 0,
    };
  });

  let invSnap;
  try {
    invSnap = await getDocs(query(collection(db, 'analyticsInventions'), limit(100)));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'analyticsInventions');
  }

  const topInventions: InventionStatPoint[] = invSnap.docs
    .map((docSnap) => {
      const data = docSnap.data();
      const guesses = Number(data.guesses || 0);
      const solved = Number(data.solved || 0);
      const failed = Number(data.failed || 0);
      const hints = Number(data.hints || 0);
      const finished = solved + failed;
      return {
        id: typeof data.inventionId === 'string' ? data.inventionId : docSnap.id,
        guesses,
        solved,
        failed,
        hints,
        solveRate: finished > 0 ? Math.round((solved / finished) * 100) : null,
      };
    })
    .sort((a, b) => b.guesses - a.guesses)
    .slice(0, 12);

  return {
    generatedAt: new Date().toISOString(),
    today,
    authMode: 'google',
    summary: {
      totalPageViews,
      todayPageViews: todayRow?.pageViews || 0,
      totalUniqueVisitors,
      todayUniqueVisitors: todayStats?.uniqueVisitors || 0,
      totalCompletedDays,
      todayCompletedDays: todayStats?.completedPlayers || 0,
      avgDailyScore,
      avgSolvedPerDay,
      completionRatePercent,
      totalGuesses,
      totalSolvedRounds,
      totalFailedRounds,
      totalHintsUsed,
      totalSharesOpened,
      totalSharesDownloaded,
      totalHubOpens,
    },
    devices: {
      mobile: mobileDevices,
      desktop: desktopDevices,
    },
    themes: {
      light: lightThemes,
      dark: darkThemes,
    },
    dailySeries,
    topInventions,
  };
}
