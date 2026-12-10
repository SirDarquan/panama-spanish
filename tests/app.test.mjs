import test from "node:test";
import assert from "node:assert/strict";

import { MODULES, CURRICULUM } from "../src/curriculum.js";
import {
  DAY_MS,
  createInitialProgress,
  createInitialState,
  reviewCard,
  previewIntervals,
  getCardStatus,
  buildStudyQueue,
  recordStudyActivity,
  computeStats,
  createCustomCard,
  exportStateJson,
  importStateJson,
} from "../src/srs.js";

test("Curriculum has valid structure across all 6 modules", () => {
  assert.equal(MODULES.length, 6);
  assert.ok(CURRICULUM.length >= 70, `Expected >= 70 cards, got ${CURRICULUM.length}`);

  const moduleIds = new Set(MODULES.map((m) => m.id));
  const seenIds = new Set();

  for (const card of CURRICULUM) {
    assert.ok(card.id && !seenIds.has(card.id), `Duplicate or missing id: ${card.id}`);
    seenIds.add(card.id);
    assert.ok(moduleIds.has(card.module), `Unknown module ${card.module} on ${card.id}`);
    assert.ok([1, 2, 3].includes(card.level), `Invalid level ${card.level} on ${card.id}`);
    assert.ok(card.spanish.trim().length > 0, `Empty spanish on ${card.id}`);
    assert.ok(!card.spanish.includes("/"), `Combined slash phrase on ${card.id}: ${card.spanish}`);
    assert.ok(card.english.trim().length > 0, `Empty english on ${card.id}`);
    assert.ok(card.phonetic.trim().length > 0, `Empty phonetic on ${card.id}`);
    assert.ok(card.tip.trim().length > 0, `Empty tip on ${card.id}`);
    assert.ok(Array.isArray(card.breakdown) && card.breakdown.length >= 1, `Missing breakdown on ${card.id}`);

    for (const piece of card.breakdown) {
      assert.ok(piece.es.trim().length > 0, `Empty breakdown.es on ${card.id}`);
      assert.ok(piece.en.trim().length > 0, `Empty breakdown.en on ${card.id}`);
      assert.ok(piece.note.trim().length > 0, `Empty breakdown.note on ${card.id}`);
    }
  }
});

test("SM-2 scheduling advances intervals on Good/Easy and resets on Again", () => {
  const now = Date.UTC(2026, 11, 10, 12, 0, 0);
  let p = createInitialProgress("surv-01");

  // First Good -> 1 day
  p = reviewCard(p, "good", now);
  assert.equal(p.repetitions, 1);
  assert.equal(p.intervalDays, 1);
  assert.equal(getCardStatus(p), "learning");

  // Second Good -> 6 days
  p = reviewCard(p, "good", now + DAY_MS);
  assert.equal(p.repetitions, 2);
  assert.equal(p.intervalDays, 6);

  // Third Good -> >= 14 days -> mastered
  p = reviewCard(p, "good", now + 7 * DAY_MS);
  assert.equal(p.repetitions, 3);
  assert.ok(p.intervalDays >= 14);
  assert.equal(getCardStatus(p), "mastered");

  // Again -> resets repetitions and increments lapses
  p = reviewCard(p, "again", now + 25 * DAY_MS);
  assert.equal(p.repetitions, 0);
  assert.equal(p.intervalDays, 0);
  assert.equal(p.lapses, 1);
  assert.equal(getCardStatus(p), "learning");
});

test("SM-2 ease factor never drops below 1.3", () => {
  let p = createInitialProgress("surv-02");
  for (let i = 0; i < 15; i++) {
    p = reviewCard(p, "again", Date.now() + i * 1000);
  }
  assert.ok(p.easeFactor >= 1.3, `Ease factor dropped below 1.3: ${p.easeFactor}`);
});

test("previewIntervals returns readable labels for all ratings", () => {
  const labels = previewIntervals(createInitialProgress("surv-03"));
  assert.equal(labels.again, "10 min");
  assert.equal(labels.hard, "1 day");
  assert.equal(labels.good, "1 day");
  assert.equal(labels.easy, "4 days");
});

test("Study queue prioritizes overdue reviews first, then Level 1 survival cards", () => {
  const now = Date.UTC(2026, 11, 10, 12, 0, 0);
  const sampleCards = [
    { id: "c-l3", module: "panama", level: 3 },
    { id: "c-l1", module: "survival", level: 1 },
    { id: "c-due", module: "food", level: 2 },
    { id: "c-future", module: "food", level: 1 },
  ];
  const progress = {
    "c-due": {
      cardId: "c-due",
      repetitions: 1,
      intervalDays: 1,
      easeFactor: 2.5,
      lapses: 0,
      lastReviewedAt: now - 2 * DAY_MS,
      nextReviewAt: now - DAY_MS,
    },
    "c-future": {
      cardId: "c-future",
      repetitions: 2,
      intervalDays: 6,
      easeFactor: 2.5,
      lapses: 0,
      lastReviewedAt: now - DAY_MS,
      nextReviewAt: now + 5 * DAY_MS,
    },
  };

  const queue = buildStudyQueue(sampleCards, progress, { now, maxNew: 10 });
  assert.deepEqual(
    queue.map((c) => c.id),
    ["c-due", "c-l1", "c-l3"]
  );
});

test("Streak increments across consecutive days and stats compute accurately", () => {
  const day1 = Date.UTC(2026, 11, 9, 15, 0, 0);
  const day2 = Date.UTC(2026, 11, 10, 15, 0, 0);

  let state = createInitialState();
  state = recordStudyActivity(state, day1);
  assert.equal(state.streak.count, 1);

  state = recordStudyActivity(state, day2);
  assert.equal(state.streak.count, 2);

  const stats = computeStats(CURRICULUM, state, day2);
  assert.equal(stats.streak, 2);
  assert.equal(stats.todayReviews, 1);
  assert.equal(stats.total, CURRICULUM.length);
});

test("Custom vocab creation and JSON export/import round-trip", () => {
  const card = createCustomCard({
    spanish: "¿Me da un raspao?",
    english: "Can I get a shaved ice?",
    breakdownText: "Me da = give me\nun raspao = a shaved ice",
    isPanamanian: true,
  });

  assert.equal(card.breakdown.length, 2);
  assert.equal(card.breakdown[0].es, "Me da");
  assert.equal(card.breakdown[0].en, "give me");

  const state = createInitialState();
  state.customCards.push(card);
  state.progress[card.id] = reviewCard(createInitialProgress(card.id), "good");

  const exported = exportStateJson(state);
  const restored = importStateJson(exported);

  assert.equal(restored.customCards.length, 1);
  assert.equal(restored.customCards[0].spanish, "¿Me da un raspao?");
  assert.equal(restored.progress[card.id].repetitions, 1);
});
