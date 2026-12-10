/**
 * SM-2 Spaced Repetition Engine, Progress Persistence, and Custom Vocab helpers.
 * Pure ES module with zero external dependencies.
 */

export const STORAGE_KEY = "xopa_panama_spanish_v1";
export const DAILY_GOAL_DEFAULT = 15;
export const DAY_MS = 24 * 60 * 60 * 1000;

export const RATINGS = {
  again: { quality: 0, label: "Again", hint: "Forgot — see soon" },
  hard: { quality: 3, label: "Hard", hint: "Tricky — shorter gap" },
  good: { quality: 4, label: "Good", hint: "Got it — normal gap" },
  easy: { quality: 5, label: "Easy", hint: "Effortless — longer gap" },
};

/**
 * Create a fresh default card progress record.
 */
export function createInitialProgress(cardId) {
  return {
    cardId,
    repetitions: 0,
    intervalDays: 0,
    easeFactor: 2.5,
    lapses: 0,
    nextReviewAt: 0,
    lastReviewedAt: 0,
  };
}

/**
 * Create a fresh app state object.
 */
export function createInitialState() {
  return {
    version: 1,
    progress: {},
    customCards: [],
    streak: {
      count: 0,
      lastStudyDate: null,
    },
    dailyLog: {}, // { "YYYY-MM-DD": numberOfReviews }
    settings: {
      dailyGoal: DAILY_GOAL_DEFAULT,
      reverseMode: false, // false = Spanish -> English, true = English -> Spanish
      showPhonetic: true,
    },
  };
}

/**
 * Format a timestamp as local YYYY-MM-DD string.
 */
export function toDateKey(timestamp = Date.now()) {
  const d = new Date(timestamp);
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

/**
 * Compute next SM-2 scheduling state for a card given a rating key ("again" | "hard" | "good" | "easy").
 */
export function reviewCard(prevProgress, ratingKey, now = Date.now()) {
  const rating = RATINGS[ratingKey];
  if (!rating) {
    throw new Error(`Invalid rating: ${ratingKey}`);
  }

  const base = prevProgress
    ? { ...prevProgress }
    : createInitialProgress(prevProgress?.cardId || "");

  let { repetitions, intervalDays, easeFactor, lapses } = base;
  const q = rating.quality;

  if (q < 3) {
    // Again: reset repetition streak, re-queue in ~10 minutes
    repetitions = 0;
    intervalDays = 0;
    lapses += 1;
    easeFactor = Math.max(1.3, Number((easeFactor - 0.2).toFixed(2)));
    return {
      ...base,
      repetitions,
      intervalDays,
      easeFactor,
      lapses,
      lastReviewedAt: now,
      nextReviewAt: now + 10 * 60 * 1000,
    };
  }

  // Successful recall (Hard / Good / Easy)
  if (repetitions === 0) {
    intervalDays = ratingKey === "easy" ? 4 : ratingKey === "hard" ? 1 : 1;
  } else if (repetitions === 1) {
    intervalDays = ratingKey === "easy" ? 8 : ratingKey === "hard" ? 3 : 6;
  } else {
    const multiplier =
      ratingKey === "hard" ? 1.2 : ratingKey === "easy" ? easeFactor * 1.3 : easeFactor;
    intervalDays = Math.max(1, Math.round(intervalDays * multiplier));
  }

  repetitions += 1;

  // Standard SM-2 ease factor update with 1.3 floor
  const efDelta = 0.1 - (5 - q) * (0.08 + (5 - q) * 0.02);
  easeFactor = Math.max(1.3, Number((easeFactor + efDelta).toFixed(2)));

  return {
    ...base,
    repetitions,
    intervalDays,
    easeFactor,
    lapses,
    lastReviewedAt: now,
    nextReviewAt: now + intervalDays * DAY_MS,
  };
}

/**
 * Preview human-readable next interval label for each rating button.
 */
export function previewIntervals(prevProgress, now = Date.now()) {
  const out = {};
  for (const key of Object.keys(RATINGS)) {
    const next = reviewCard(prevProgress, key, now);
    if (next.intervalDays === 0) {
      out[key] = "10 min";
    } else if (next.intervalDays === 1) {
      out[key] = "1 day";
    } else if (next.intervalDays < 30) {
      out[key] = `${next.intervalDays} days`;
    } else {
      const months = Math.round(next.intervalDays / 30);
      out[key] = months === 1 ? "1 mo" : `${months} mos`;
    }
  }
  return out;
}

/**
 * Determine card mastery status: "new" | "learning" | "mastered".
 */
export function getCardStatus(progress) {
  if (!progress || progress.lastReviewedAt === 0) return "new";
  if (progress.repetitions >= 3 && progress.intervalDays >= 14) return "mastered";
  return "learning";
}

/**
 * Build the prioritized study queue.
 * Order:
 *  1. Due reviews (most overdue first)
 *  2. New cards ordered by level ascending (Level 1 survival first)
 */
export function buildStudyQueue(allCards, progressMap, { moduleFilter = "all", now = Date.now(), maxNew = 12 } = {}) {
  const filtered =
    moduleFilter === "all"
      ? allCards
      : allCards.filter((c) => c.module === moduleFilter);

  const due = [];
  const fresh = [];

  for (const card of filtered) {
    const p = progressMap[card.id];
    if (!p || p.lastReviewedAt === 0) {
      fresh.push(card);
    } else if (p.nextReviewAt <= now) {
      due.push({ card, nextReviewAt: p.nextReviewAt });
    }
  }

  due.sort((a, b) => a.nextReviewAt - b.nextReviewAt);
  fresh.sort((a, b) => (a.level || 1) - (b.level || 1));

  return [...due.map((item) => item.card), ...fresh.slice(0, maxNew)];
}

/**
 * Update streak and daily review count after completing a review.
 */
export function recordStudyActivity(state, now = Date.now()) {
  const todayKey = toDateKey(now);
  const yesterdayKey = toDateKey(now - DAY_MS);

  const prevCount = state.dailyLog[todayKey] || 0;
  const dailyLog = { ...state.dailyLog, [todayKey]: prevCount + 1 };

  let streakCount = state.streak?.count || 0;
  const lastDate = state.streak?.lastStudyDate || null;

  if (lastDate === todayKey) {
    // Already counted today
  } else if (lastDate === yesterdayKey) {
    streakCount += 1;
  } else {
    streakCount = 1;
  }

  return {
    ...state,
    dailyLog,
    streak: {
      count: streakCount,
      lastStudyDate: todayKey,
    },
  };
}

/**
 * Compute high-level summary statistics across all cards.
 */
export function computeStats(allCards, state, now = Date.now()) {
  let mastered = 0;
  let learning = 0;
  let dueNow = 0;
  let newCount = 0;

  const byModule = {};

  for (const card of allCards) {
    if (!byModule[card.module]) {
      byModule[card.module] = { total: 0, mastered: 0, learning: 0, due: 0 };
    }
    byModule[card.module].total += 1;

    const p = state.progress[card.id];
    const status = getCardStatus(p);
    if (status === "new") {
      newCount += 1;
    } else if (status === "mastered") {
      mastered += 1;
      byModule[card.module].mastered += 1;
    } else {
      learning += 1;
      byModule[card.module].learning += 1;
    }

    if (p && p.lastReviewedAt > 0 && p.nextReviewAt <= now) {
      dueNow += 1;
      byModule[card.module].due += 1;
    }
  }

  const todayKey = toDateKey(now);
  const todayReviews = state.dailyLog?.[todayKey] || 0;

  // Check if streak is still active (studied today or yesterday)
  const yesterdayKey = toDateKey(now - DAY_MS);
  const lastDate = state.streak?.lastStudyDate;
  const activeStreak =
    lastDate === todayKey || lastDate === yesterdayKey ? state.streak.count : 0;

  return {
    total: allCards.length,
    mastered,
    learning,
    newCount,
    dueNow,
    todayReviews,
    dailyGoal: state.settings?.dailyGoal || DAILY_GOAL_DEFAULT,
    streak: activeStreak,
    byModule,
  };
}

/**
 * Create a validated custom vocabulary card from user input.
 */
export function createCustomCard(input, now = Date.now()) {
  const spanish = String(input?.spanish || "").trim();
  const english = String(input?.english || "").trim();
  if (!spanish || !english) {
    throw new Error("Both Spanish and English fields are required.");
  }

  const phonetic = String(input?.phonetic || "").trim();
  const tip = String(input?.tip || "").trim() || "Added from your personal Panama vocabulary notebook.";
  const module = String(input?.module || "custom").trim() || "custom";
  const level = Number(input?.level) || 1;
  const isPanamanian = Boolean(input?.isPanamanian);

  let breakdown = [];
  if (Array.isArray(input?.breakdown) && input.breakdown.length > 0) {
    breakdown = input.breakdown
      .filter((b) => b && String(b.es || "").trim())
      .map((b) => ({
        es: String(b.es).trim(),
        en: String(b.en || "").trim() || "—",
        note: String(b.note || "").trim() || "word",
      }));
  } else if (typeof input?.breakdownText === "string" && input.breakdownText.trim()) {
    // Parse lines like "palabra = word"
    breakdown = input.breakdownText
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line) => {
        const [esPart, enPart] = line.split("=").map((s) => s.trim());
        return {
          es: esPart || line,
          en: enPart || "—",
          note: "custom breakdown",
        };
      });
  } else {
    breakdown = [{ es: spanish, en: english, note: "phrase" }];
  }

  return {
    id: `custom-${now}-${Math.random().toString(36).slice(2, 6)}`,
    module,
    level,
    isPanamanian,
    isCustom: true,
    spanish,
    english,
    phonetic: phonetic || spanish,
    breakdown,
    tip,
  };
}

/**
 * Serialize state to a formatted JSON backup string.
 */
export function exportStateJson(state) {
  return JSON.stringify(
    {
      app: "xopa-panama-spanish",
      exportedAt: new Date().toISOString(),
      state,
    },
    null,
    2
  );
}

/**
 * Parse and validate an imported JSON backup string.
 */
export function importStateJson(jsonString) {
  let parsed;
  try {
    parsed = JSON.parse(jsonString);
  } catch {
    throw new Error("Invalid JSON file.");
  }

  const candidate = parsed?.state || parsed;
  if (!candidate || typeof candidate !== "object") {
    throw new Error("Backup file does not contain valid state.");
  }

  const base = createInitialState();
  return {
    ...base,
    progress:
      candidate.progress && typeof candidate.progress === "object"
        ? candidate.progress
        : {},
    customCards: Array.isArray(candidate.customCards) ? candidate.customCards : [],
    streak:
      candidate.streak && typeof candidate.streak === "object"
        ? {
            count: Number(candidate.streak.count) || 0,
            lastStudyDate: candidate.streak.lastStudyDate || null,
          }
        : base.streak,
    dailyLog:
      candidate.dailyLog && typeof candidate.dailyLog === "object"
        ? candidate.dailyLog
        : {},
    settings: {
      ...base.settings,
      ...(candidate.settings && typeof candidate.settings === "object"
        ? candidate.settings
        : {}),
    },
  };
}
