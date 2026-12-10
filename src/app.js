/**
 * Xopa! — Panama Spanish Coach UI Application
 * Connects curriculum.js and srs.js to a responsive 4-tab interactive interface.
 */

import { MODULES, CURRICULUM } from "./curriculum.js";
import {
  STORAGE_KEY,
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
} from "./srs.js";

const THEME_KEY = "xopa_theme_pref";

export function initApp(rootEl) {
  let state = loadState();
  let activeTab = "study"; // "study" | "phrasebook" | "builder" | "vocab"
  let studyModule = "all";
  let studyQueue = [];
  let dismissedIds = new Set();
  let isRevealed = false;
  let selectedWordIdx = 0;

  // Phrasebook filters
  let phraseModule = "all";
  let phraseLevel = "all";
  let phrasePanamaOnly = false;
  let phraseSearch = "";
  let expandedCardId = null;

  // Sentence Builder state
  let builderCard = null;
  let builderTiles = [];
  let builderChosen = [];
  let builderStatus = "idle"; // "idle" | "correct" | "wrong"
  let builderScore = { correct: 0, total: 0 };

  let toastTimer = null;

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return createInitialState();
      return importStateJson(raw);
    } catch {
      return createInitialState();
    }
  }

  function saveState() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      // Ignore storage quota errors
    }
  }

  function getAllCards() {
    return [...CURRICULUM, ...(state.customCards || [])];
  }

  function refreshStudyQueue() {
    const available = getAllCards().filter((c) => !dismissedIds.has(c.id));
    studyQueue = buildStudyQueue(available, state.progress, {
      moduleFilter: studyModule,
      maxNew: 15,
    });
    isRevealed = false;
    selectedWordIdx = 0;
  }

  function showToast(msg) {
    const el = document.getElementById("xopa-toast");
    if (!el) return;
    el.textContent = msg;
    el.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove("show"), 2400);
  }

  // Web Speech API Pronunciation (Latin American Spanish preferred)
  function cleanTextForSpeech(text) {
    return String(text || "")
      .replace(/\s*\/\s*/g, ", ")
      .replace(/\.{2,}/g, "")
      .replace(/[()[\]]/g, "")
      .replace(/\s+/g, " ")
      .trim();
  }

  let speakTimer = null;

  function speakSpanish(text, rate = 1.0) {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) {
      showToast("Audio not supported in this browser — use the phonetic guide!");
      return;
    }
    try {
      clearTimeout(speakTimer);
      window.speechSynthesis.cancel();
      const spokenText = cleanTextForSpeech(text);
      if (!spokenText) return;

      speakTimer = setTimeout(() => {
        const utter = new SpeechSynthesisUtterance(spokenText);
        utter.rate = rate;
        utter.pitch = 1.0;
        utter.lang = "es-PA";

        const voices = window.speechSynthesis.getVoices();
        const spanishVoices = voices.filter((v) => /^es/i.test(v.lang));
        const pool =
          rate < 0.9 && spanishVoices.some((v) => v.localService)
            ? spanishVoices.filter((v) => v.localService)
            : spanishVoices;
        const preferred =
          pool.find((v) => /^es[-_]PA/i.test(v.lang)) ||
          pool.find((v) => /^es[-_](419|MX|CO|US|CR)/i.test(v.lang)) ||
          pool[0];
        if (preferred) {
          utter.voice = preferred;
          utter.lang = preferred.lang;
        }
        window.speechSynthesis.speak(utter);
      }, 60);
    } catch {
      showToast("Couldn't play audio — use the phonetic guide below.");
    }
  }

  function applyTheme(theme) {
    if (document.body.classList.contains("artifact-mode")) return;
    document.documentElement.setAttribute("data-theme", theme);
    try {
      localStorage.setItem(THEME_KEY, theme);
    } catch {
      // ignore
    }
  }

  function initTheme() {
    if (document.body.classList.contains("artifact-mode")) return;
    let saved = null;
    try {
      saved = localStorage.getItem(THEME_KEY);
    } catch {
      // ignore
    }
    if (saved === "dark" || saved === "light") {
      applyTheme(saved);
    } else if (window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches) {
      applyTheme("dark");
    } else {
      applyTheme("light");
    }
  }

  function escapeHtml(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function getModuleTitle(moduleId) {
    if (moduleId === "custom") return "My Vocab";
    const found = MODULES.find((m) => m.id === moduleId);
    return found ? found.title : moduleId;
  }

  function levelLabel(level) {
    if (level === 1) return "L1 Survival";
    if (level === 2) return "L2 Everyday";
    return "L3 Local";
  }

  // Sentence Builder helpers
  function pickBuilderCard() {
    const candidates = getAllCards().filter(
      (c) => Array.isArray(c.breakdown) && c.breakdown.length >= 2 && !c.spanish.includes("/")
    );
    if (candidates.length === 0) {
      builderCard = null;
      return;
    }
    // Prefer Level 1 & 2 cards for beginners
    const pool = candidates.filter((c) => c.level <= 2);
    const list = pool.length > 0 ? pool : candidates;
    const prevId = builderCard?.id;
    let next = list[Math.floor(Math.random() * list.length)];
    if (list.length > 1 && next.id === prevId) {
      next = list[(list.indexOf(next) + 1) % list.length];
    }
    builderCard = next;
    const tokens = next.breakdown.map((b, idx) => ({
      id: `${next.id}-t-${idx}`,
      text: b.es,
      en: b.en,
    }));
    // Fisher-Yates shuffle
    const shuffled = [...tokens];
    for (let i = shuffled.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
    }
    builderTiles = shuffled;
    builderChosen = [];
    builderStatus = "idle";
  }

  function normalizeSentence(str) {
    return str
      .toLowerCase()
      .replace(/[¿?¡!.,]/g, "")
      .replace(/\s+/g, " ")
      .trim();
  }

  // -------------------------------------------------------------------------
  // Render Functions
  // -------------------------------------------------------------------------

  function renderHeader(stats) {
    const isDark = document.documentElement.getAttribute("data-theme") === "dark";
    const goalPct = Math.min(100, Math.round((stats.todayReviews / stats.dailyGoal) * 100));

    return `
      <header class="app-header">
        <div class="brand">
          <div class="brand-mark" aria-hidden="true">X!</div>
          <div>
            <h1>Xopa! Panama Spanish</h1>
            <p class="brand-sub">Grow your vocabulary &amp; know every word you say</p>
          </div>
        </div>
        <div class="header-actions">
          <button id="btn-theme-toggle" class="icon-btn theme-toggle-btn" type="button" title="Switch light or dark theme">
            ${isDark ? "☀️ Light" : "🌙 Dark"}
          </button>
        </div>
      </header>

      <section class="stats-strip" aria-label="Learning progress">
        <div class="stat-card">
          <div class="stat-label">Due to Review</div>
          <div class="stat-value">${stats.dueNow}</div>
        </div>
        <div class="stat-card">
          <div class="stat-label">Mastered</div>
          <div class="stat-value">${stats.mastered} <span style="font-size:13px;font-weight:500;color:var(--text-muted)">/ ${stats.total}</span></div>
        </div>
        <div class="stat-card">
          <div class="stat-label">Streak</div>
          <div class="stat-value">${stats.streak} ${stats.streak === 1 ? "day" : "days"}</div>
        </div>
        <div class="stat-card">
          <div class="stat-label">Today's Goal</div>
          <div class="stat-value">${stats.todayReviews} <span style="font-size:13px;font-weight:500;color:var(--text-muted)">/ ${stats.dailyGoal}</span></div>
          <div class="goal-bar-track"><div class="goal-bar-fill" style="width:${goalPct}%"></div></div>
        </div>
      </section>

      <nav class="nav-tabs" role="tablist" aria-label="App sections">
        <button class="nav-tab ${activeTab === "study" ? "active" : ""}" data-tab="study" role="tab" aria-selected="${activeTab === "study"}">Study Flashcards</button>
        <button class="nav-tab ${activeTab === "phrasebook" ? "active" : ""}" data-tab="phrasebook" role="tab" aria-selected="${activeTab === "phrasebook"}">Phrasebook (${stats.total})</button>
        <button class="nav-tab ${activeTab === "builder" ? "active" : ""}" data-tab="builder" role="tab" aria-selected="${activeTab === "builder"}">Sentence Builder</button>
        <button class="nav-tab ${activeTab === "vocab" ? "active" : ""}" data-tab="vocab" role="tab" aria-selected="${activeTab === "vocab"}">My Vocab (${state.customCards.length})</button>
      </nav>
    `;
  }

  function renderStudyTab() {
    const moduleOptions = [
      `<option value="all" ${studyModule === "all" ? "selected" : ""}>Recommended Mix (Survival First)</option>`,
      ...MODULES.map(
        (m) =>
          `<option value="${m.id}" ${studyModule === m.id ? "selected" : ""}>${escapeHtml(m.title)}</option>`
      ),
      ...(state.customCards.length > 0
        ? [`<option value="custom" ${studyModule === "custom" ? "selected" : ""}>My Vocab Only</option>`]
        : []),
    ].join("");

    const controls = `
      <div class="controls-row">
        <div class="control-group">
          <select id="study-module-select" class="select-input" aria-label="Filter study deck by module">
            ${moduleOptions}
          </select>
          <span class="badge">${studyQueue.length} in queue</span>
        </div>
        <div class="control-group">
          <button id="toggle-reverse" class="toggle-chip ${state.settings.reverseMode ? "active" : ""}" type="button">
            ${state.settings.reverseMode ? "EN → ES" : "ES → EN"}
          </button>
          <button id="toggle-phonetic" class="toggle-chip ${state.settings.showPhonetic ? "active" : ""}" type="button">
            Phonetic Guide
          </button>
        </div>
      </div>
    `;

    if (studyQueue.length === 0) {
      return `
        ${controls}
        <div class="empty-state">
          <h2>¡Excelente trabajo! You're caught up.</h2>
          <p>All due cards in this deck are reviewed for now. Try another module, practice Sentence Builder, or add a new word you heard today.</p>
          <div style="display:flex;justify-content:center;gap:8px;flex-wrap:wrap">
            <button id="btn-study-again" class="btn btn-primary" type="button">Load More Cards</button>
            <button id="btn-go-builder" class="btn btn-secondary" type="button">Try Sentence Builder</button>
          </div>
        </div>
      `;
    }

    const card = studyQueue[0];
    const progress = state.progress[card.id];
    const status = getCardStatus(progress);
    const intervals = previewIntervals(progress);
    const frontText = state.settings.reverseMode ? card.english : card.spanish;
    const backText = state.settings.reverseMode ? card.spanish : card.english;
    const selectedWord = card.breakdown[selectedWordIdx] || card.breakdown[0];

    return `
      ${controls}
      <article class="flashcard" aria-live="polite">
        <div class="card-meta">
          <div class="badge-row">
            <span class="badge">${escapeHtml(getModuleTitle(card.module))}</span>
            <span class="badge badge-level-${card.level}">${levelLabel(card.level)}</span>
            ${card.isPanamanian ? `<span class="badge badge-panama">Panama Local</span>` : ""}
          </div>
          <span class="badge">${status === "new" ? "New" : status === "mastered" ? "Mastered" : "Learning"}</span>
        </div>

        <div class="card-prompt">
          <h2 class="card-main-text">${escapeHtml(frontText)}</h2>
          ${
            !state.settings.reverseMode && state.settings.showPhonetic
              ? `<p class="card-phonetic">${escapeHtml(card.phonetic)}</p>`
              : `<div style="height:8px"></div>`
          }
          <div class="audio-row">
            ${
              !state.settings.reverseMode || isRevealed
                ? `
                  <button id="btn-speak-normal" class="btn btn-secondary btn-sm" type="button">🔊 Listen</button>
                  <button id="btn-speak-slow" class="btn btn-secondary btn-sm" type="button">🐢 Slow (0.5×)</button>
                `
                : ""
            }
          </div>
        </div>

        ${
          !isRevealed
            ? `
              <div style="display:flex;justify-content:center;gap:8px;flex-wrap:wrap;margin-top:8px">
                <button id="btn-reveal" class="btn btn-primary" style="min-width:220px" type="button">
                  Show Meaning &amp; Breakdown
                </button>
                <button id="btn-skip-card" class="btn btn-secondary" type="button" title="Move this card to the end of today's queue">
                  Next Word →
                </button>
              </div>
              <p class="shortcut-hint">Shortcuts: Space to flip • → for next word • A to listen • S for slow</p>
            `
            : `
              <div class="reveal-area">
                <p class="answer-translation">${escapeHtml(backText)}</p>
                ${
                  state.settings.reverseMode && state.settings.showPhonetic
                    ? `<p class="card-phonetic" style="text-align:center">${escapeHtml(card.phonetic)}</p>`
                    : ""
                }

                <p class="section-kicker">Word-by-Word Breakdown (tap any word)</p>
                <div class="breakdown-grid">
                  ${card.breakdown
                    .map(
                      (item, idx) => `
                        <button
                          type="button"
                          class="word-pill ${idx === selectedWordIdx ? "selected" : ""}"
                          data-word-idx="${idx}"
                        >
                          <span class="word-es">${escapeHtml(item.es)}</span>
                          <span class="word-en">${escapeHtml(item.en)}</span>
                        </button>
                      `
                    )
                    .join("")}
                </div>

                ${
                  selectedWord
                    ? `
                      <div class="word-note-banner" style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap">
                        <div>
                          <strong>${escapeHtml(selectedWord.es)}</strong> → ${escapeHtml(selectedWord.en)}
                          <span style="color:var(--text-muted)"> (${escapeHtml(selectedWord.note)})</span>
                        </div>
                        <button id="btn-speak-word" class="btn btn-secondary btn-sm" type="button">🐢 Say Word</button>
                      </div>
                    `
                    : ""
                }

                <div class="panama-tip">
                  <strong>Panama Note:</strong> ${escapeHtml(card.tip)}
                </div>

                <p class="section-kicker" style="text-align:center;margin-bottom:8px">How well did you know this? Pick one to go to the next word:</p>
                <div class="rating-grid">
                  <button class="rate-btn" data-rate="again" type="button">
                    <strong>Again</strong>
                    <span>${intervals.again}</span>
                  </button>
                  <button class="rate-btn" data-rate="hard" type="button">
                    <strong>Hard</strong>
                    <span>${intervals.hard}</span>
                  </button>
                  <button class="rate-btn" data-rate="good" type="button">
                    <strong>Good</strong>
                    <span>${intervals.good}</span>
                  </button>
                  <button class="rate-btn" data-rate="easy" type="button">
                    <strong>Easy</strong>
                    <span>${intervals.easy}</span>
                  </button>
                </div>
                <div style="display:flex;justify-content:center;margin-top:10px">
                  <button id="btn-skip-card" class="btn btn-secondary btn-sm" type="button">Skip Without Rating →</button>
                </div>
                <p class="shortcut-hint">Rate with keys 1–4 • → to skip • A to listen • S for slow</p>
              </div>
            `
        }
      </article>
    `;
  }

  function renderPhrasebookTab(stats) {
    const allCards = getAllCards();
    const query = phraseSearch.trim().toLowerCase();

    const filtered = allCards.filter((card) => {
      if (phraseModule !== "all" && card.module !== phraseModule) return false;
      if (phraseLevel !== "all" && String(card.level) !== phraseLevel) return false;
      if (phrasePanamaOnly && !card.isPanamanian) return false;
      if (query) {
        const hay = `${card.spanish} ${card.english} ${card.tip} ${card.phonetic}`.toLowerCase();
        if (!hay.includes(query)) return false;
      }
      return true;
    });

    const modulePills = [
      `<button class="module-pill ${phraseModule === "all" ? "active" : ""}" data-pb-module="all" type="button">All (${allCards.length})</button>`,
      ...MODULES.map((m) => {
        const ms = stats.byModule[m.id] || { total: 0, mastered: 0 };
        return `<button class="module-pill ${phraseModule === m.id ? "active" : ""}" data-pb-module="${m.id}" type="button">${escapeHtml(m.title)} (${ms.mastered}/${ms.total})</button>`;
      }),
      ...(state.customCards.length > 0
        ? [`<button class="module-pill ${phraseModule === "custom" ? "active" : ""}" data-pb-module="custom" type="button">My Vocab (${state.customCards.length})</button>`]
        : []),
    ].join("");

    return `
      <div class="module-pills" role="group" aria-label="Filter by module">
        ${modulePills}
      </div>

      <div class="controls-row">
        <div style="flex:1;min-width:200px">
          <input id="pb-search" class="text-input" type="search" placeholder="Search Spanish, English, or Panama tips..." value="${escapeHtml(phraseSearch)}" />
        </div>
        <div class="control-group">
          <select id="pb-level" class="select-input" aria-label="Filter by level">
            <option value="all" ${phraseLevel === "all" ? "selected" : ""}>All Levels</option>
            <option value="1" ${phraseLevel === "1" ? "selected" : ""}>L1 Survival</option>
            <option value="2" ${phraseLevel === "2" ? "selected" : ""}>L2 Everyday</option>
            <option value="3" ${phraseLevel === "3" ? "selected" : ""}>L3 Local</option>
          </select>
          <button id="pb-panama-toggle" class="toggle-chip ${phrasePanamaOnly ? "active" : ""}" type="button">
            Panama Local Only
          </button>
          ${
            phraseModule !== "all"
              ? `<button id="pb-practice-module" class="btn btn-primary btn-sm" type="button">Practice Module</button>`
              : ""
          }
        </div>
      </div>

      <div class="phrase-list">
        ${
          filtered.length === 0
            ? `<div class="empty-state"><h2>No matching phrases</h2><p>Try clearing your search or switching filters.</p></div>`
            : filtered
                .map((card) => {
                  const isOpen = expandedCardId === card.id;
                  const status = getCardStatus(state.progress[card.id]);
                  return `
                    <div class="phrase-card">
                      <div class="phrase-header">
                        <div>
                          <div class="badge-row" style="margin-bottom:6px">
                            <span class="badge badge-level-${card.level}">${levelLabel(card.level)}</span>
                            ${card.isPanamanian ? `<span class="badge badge-panama">Panama Local</span>` : ""}
                            ${status === "mastered" ? `<span class="badge badge-level-1">Mastered</span>` : ""}
                          </div>
                          <h3 class="phrase-es">${escapeHtml(card.spanish)}</h3>
                          <p class="phrase-en">${escapeHtml(card.english)}</p>
                        </div>
                        <div class="phrase-actions">
                          <button class="icon-btn" data-speak="${escapeHtml(card.spanish)}" type="button" title="Listen">🔊</button>
                          <button class="icon-btn" data-expand="${card.id}" type="button">${isOpen ? "Hide" : "Breakdown"}</button>
                        </div>
                      </div>
                      ${
                        isOpen
                          ? `
                            <div class="phrase-details">
                              <p class="card-phonetic" style="margin-bottom:12px">Pronunciation: ${escapeHtml(card.phonetic)}</p>
                              <p class="section-kicker">Word-by-Word Breakdown</p>
                              <div class="breakdown-grid">
                                ${card.breakdown
                                  .map(
                                    (b) => `
                                      <div class="word-pill" style="cursor:default">
                                        <span class="word-es">${escapeHtml(b.es)}</span>
                                        <span class="word-en">${escapeHtml(b.en)} • ${escapeHtml(b.note)}</span>
                                      </div>
                                    `
                                  )
                                  .join("")}
                              </div>
                              <div class="panama-tip" style="margin-bottom:0">
                                <strong>Panama Note:</strong> ${escapeHtml(card.tip)}
                              </div>
                            </div>
                          `
                          : ""
                      }
                    </div>
                  `;
                })
                .join("")
        }
      </div>
    `;
  }

  function renderBuilderTab() {
    if (!builderCard) pickBuilderCard();
    if (!builderCard) {
      return `<div class="empty-state"><h2>No builder exercises available</h2></div>`;
    }

    const usedIds = new Set(builderChosen.map((t) => t.id));

    return `
      <div class="controls-row">
        <div class="badge-row">
          <span class="badge">${escapeHtml(getModuleTitle(builderCard.module))}</span>
          <span class="badge badge-level-${builderCard.level}">${levelLabel(builderCard.level)}</span>
          ${builderCard.isPanamanian ? `<span class="badge badge-panama">Panama Local</span>` : ""}
        </div>
        <span class="badge">Session Score: ${builderScore.correct} / ${builderScore.total}</span>
      </div>

      <section class="builder-box">
        <p class="section-kicker">Build this phrase in Spanish</p>
        <h2 style="margin:0 0 6px;font-size:22px">${escapeHtml(builderCard.english)}</h2>
        <p style="margin:0;font-size:13px;color:var(--text-muted)">Tap the Spanish word tiles below in order so you know what each piece means.</p>

        <div class="builder-dropzone" aria-label="Your assembled Spanish phrase">
          ${
            builderChosen.length === 0
              ? `<span style="color:var(--text-muted);font-size:14px">Tap word tiles below to assemble the phrase...</span>`
              : builderChosen
                  .map(
                    (tile, idx) => `
                      <button class="word-tile placed" data-remove-tile="${idx}" type="button" title="Tap to remove">
                        ${escapeHtml(tile.text)}
                      </button>
                    `
                  )
                  .join("")
          }
        </div>

        <div class="tile-bank" aria-label="Available Spanish word tiles">
          ${builderTiles
            .map(
              (tile) => `
                <button
                  class="word-tile ${usedIds.has(tile.id) ? "used" : ""}"
                  data-pick-tile="${tile.id}"
                  type="button"
                >
                  ${escapeHtml(tile.text)}
                </button>
              `
            )
            .join("")}
        </div>

        ${
          builderStatus === "correct"
            ? `
              <div class="feedback-banner feedback-correct">
                ¡Exacto! "${escapeHtml(builderCard.spanish)}" — ${escapeHtml(builderCard.phonetic)}
              </div>
              <div class="panama-tip">
                <strong>Panama Note:</strong> ${escapeHtml(builderCard.tip)}
              </div>
            `
            : builderStatus === "wrong"
              ? `
                <div class="feedback-banner feedback-wrong">
                  Not quite yet! Target order: <strong>${escapeHtml(builderCard.breakdown.map((b) => b.es).join(" "))}</strong>
                </div>
              `
              : ""
        }

        <div style="display:flex;flex-wrap:wrap;gap:8px">
          ${
            builderStatus === "idle"
              ? `
                <button id="btn-builder-check" class="btn btn-primary" type="button">Check Phrase</button>
                <button id="btn-builder-clear" class="btn btn-secondary" type="button">Clear</button>
                <button id="btn-builder-hint" class="btn btn-secondary" type="button">Hint (First Word)</button>
                <button id="btn-builder-next" class="btn btn-secondary" type="button">Skip →</button>
              `
              : `
                <button id="btn-builder-next" class="btn btn-primary" type="button">Next Phrase →</button>
                <button id="btn-builder-listen" class="btn btn-secondary" type="button">🔊 Listen</button>
                ${
                  builderStatus === "wrong"
                    ? `<button id="btn-builder-retry" class="btn btn-secondary" type="button">Try Again</button>`
                    : ""
                }
              `
          }
        </div>
      </section>
    `;
  }

  function renderVocabTab() {
    const customList = state.customCards || [];
    return `
      <div class="panel-grid">
        <section class="panel-card">
          <h2>Add a Word or Phrase You Heard</h2>
          <p class="panel-desc">Heard something new in Panama? Save it here and it automatically joins your spaced-repetition flashcards.</p>
          <form id="custom-vocab-form">
            <div class="form-field">
              <label for="cv-spanish">Spanish Phrase *</label>
              <input id="cv-spanish" class="text-input" type="text" required placeholder="e.g. ¿Me da un raspao de limón?" />
            </div>
            <div class="form-field">
              <label for="cv-english">English Meaning *</label>
              <input id="cv-english" class="text-input" type="text" required placeholder="e.g. Can I get a lime shaved ice?" />
            </div>
            <div class="form-field">
              <label for="cv-phonetic">Phonetic Guide (optional)</label>
              <input id="cv-phonetic" class="text-input" type="text" placeholder="e.g. meh dah oon rahs-PAH-oh deh lee-MOHN" />
            </div>
            <div class="form-field">
              <label for="cv-breakdown">Word-by-Word Breakdown (optional, one per line: spanish = english)</label>
              <textarea id="cv-breakdown" class="textarea-input" rows="3" placeholder="Me da = give me&#10;un raspao = a shaved ice&#10;de limón = of lime"></textarea>
            </div>
            <div class="form-field">
              <label for="cv-tip">Personal Note / Where You Heard It (optional)</label>
              <input id="cv-tip" class="text-input" type="text" placeholder="e.g. Street cart on Cinta Costera!" />
            </div>
            <div class="form-field" style="display:flex;align-items:center;gap:8px">
              <input id="cv-panama" type="checkbox" checked />
              <label for="cv-panama" style="margin:0;font-weight:500">Tag as Panama Local expression</label>
            </div>
            <button class="btn btn-primary" type="submit">Save to My Flashcards</button>
          </form>
        </section>

        <div style="display:flex;flex-direction:column;gap:16px">
          <section class="panel-card">
            <h2>Backup &amp; Restore Progress</h2>
            <p class="panel-desc">Your SRS progress and custom words are saved locally in this browser. Export a JSON backup anytime.</p>
            <div style="display:flex;flex-wrap:wrap;gap:8px">
              <button id="btn-export-json" class="btn btn-secondary btn-sm" type="button">⬇ Export JSON</button>
              <label class="btn btn-secondary btn-sm" style="cursor:pointer">
                ⬆ Import JSON
                <input id="input-import-json" type="file" accept="application/json" style="display:none" />
              </label>
              <button id="btn-reset-progress" class="btn btn-danger btn-sm" type="button">Reset Progress</button>
            </div>
          </section>

          <section class="panel-card">
            <h2>My Saved Words (${customList.length})</h2>
            ${
              customList.length === 0
                ? `<p class="panel-desc" style="margin-bottom:0">No custom cards yet. Add your first phrase on the left!</p>`
                : `
                  <div style="display:grid;gap:8px">
                    ${customList
                      .map(
                        (c) => `
                          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;padding:10px;border:1px solid var(--border);border-radius:10px">
                            <div>
                              <div style="font-weight:700;font-size:14px">${escapeHtml(c.spanish)}</div>
                              <div style="font-size:13px;color:var(--text-muted)">${escapeHtml(c.english)}</div>
                            </div>
                            <button class="btn btn-danger btn-sm" data-delete-custom="${c.id}" type="button">Delete</button>
                          </div>
                        `
                      )
                      .join("")}
                  </div>
                `
            }
          </section>
        </div>
      </div>
    `;
  }

  function render() {
    const allCards = getAllCards();
    const stats = computeStats(allCards, state);

    let bodyHtml = "";
    if (activeTab === "study") bodyHtml = renderStudyTab();
    else if (activeTab === "phrasebook") bodyHtml = renderPhrasebookTab(stats);
    else if (activeTab === "builder") bodyHtml = renderBuilderTab();
    else if (activeTab === "vocab") bodyHtml = renderVocabTab();

    rootEl.innerHTML = `
      <div class="app-shell">
        ${renderHeader(stats)}
        <main>${bodyHtml}</main>
      </div>
      <div id="xopa-toast" class="toast" role="status" aria-live="polite"></div>
    `;

    bindEvents();
  }

  function handleRate(rateKey) {
    const card = studyQueue[0];
    if (!card) return;
    const prev = state.progress[card.id] || { cardId: card.id, repetitions: 0, intervalDays: 0, easeFactor: 2.5, lapses: 0, nextReviewAt: 0, lastReviewedAt: 0 };
    const updated = reviewCard(prev, rateKey);
    state = recordStudyActivity({
      ...state,
      progress: {
        ...state.progress,
        [card.id]: updated,
      },
    });
    saveState();

    // Remove current card; if "again", re-insert near the front of this session
    studyQueue.shift();
    if (rateKey === "again") {
      const insertAt = Math.min(2, studyQueue.length);
      studyQueue.splice(insertAt, 0, card);
    }
    isRevealed = false;
    selectedWordIdx = 0;
    render();
  }

  function handleSkipCard() {
    if (studyQueue.length === 0) return;
    const skipped = studyQueue.shift();
    if (skipped) {
      dismissedIds.add(skipped.id);
    }
    isRevealed = false;
    selectedWordIdx = 0;
    render();
  }

  function bindEvents() {
    // Theme toggle
    const themeBtn = document.getElementById("btn-theme-toggle");
    if (themeBtn) {
      themeBtn.addEventListener("click", () => {
        const curr = document.documentElement.getAttribute("data-theme");
        applyTheme(curr === "dark" ? "light" : "dark");
        render();
      });
    }

    // Navigation tabs
    rootEl.querySelectorAll("[data-tab]").forEach((btn) => {
      btn.addEventListener("click", () => {
        activeTab = btn.getAttribute("data-tab");
        if (activeTab === "study" && studyQueue.length === 0) refreshStudyQueue();
        if (activeTab === "builder" && !builderCard) pickBuilderCard();
        render();
      });
    });

    // Study controls
    const modSelect = document.getElementById("study-module-select");
    if (modSelect) {
      modSelect.addEventListener("change", (e) => {
        studyModule = e.target.value;
        refreshStudyQueue();
        render();
      });
    }

    const revBtn = document.getElementById("toggle-reverse");
    if (revBtn) {
      revBtn.addEventListener("click", () => {
        state.settings.reverseMode = !state.settings.reverseMode;
        saveState();
        render();
      });
    }

    const phonBtn = document.getElementById("toggle-phonetic");
    if (phonBtn) {
      phonBtn.addEventListener("click", () => {
        state.settings.showPhonetic = !state.settings.showPhonetic;
        saveState();
        render();
      });
    }

    const revealBtn = document.getElementById("btn-reveal");
    if (revealBtn) {
      revealBtn.addEventListener("click", () => {
        isRevealed = true;
        render();
      });
    }

    const skipBtn = document.getElementById("btn-skip-card");
    if (skipBtn) {
      skipBtn.addEventListener("click", handleSkipCard);
    }

    const speakNormal = document.getElementById("btn-speak-normal");
    if (speakNormal && studyQueue[0]) {
      speakNormal.addEventListener("click", () => speakSpanish(studyQueue[0].spanish, 1.0));
    }

    const speakSlow = document.getElementById("btn-speak-slow");
    if (speakSlow && studyQueue[0]) {
      speakSlow.addEventListener("click", () => speakSpanish(studyQueue[0].spanish, 0.5));
    }

    const speakWord = document.getElementById("btn-speak-word");
    if (speakWord && studyQueue[0]) {
      const piece = studyQueue[0].breakdown[selectedWordIdx] || studyQueue[0].breakdown[0];
      if (piece) {
        speakWord.addEventListener("click", () => speakSpanish(piece.es, 0.55));
      }
    }

    rootEl.querySelectorAll("[data-word-idx]").forEach((pill) => {
      pill.addEventListener("click", () => {
        selectedWordIdx = Number(pill.getAttribute("data-word-idx"));
        render();
      });
    });

    rootEl.querySelectorAll("[data-rate]").forEach((btn) => {
      btn.addEventListener("click", () => handleRate(btn.getAttribute("data-rate")));
    });

    const studyAgainBtn = document.getElementById("btn-study-again");
    if (studyAgainBtn) {
      studyAgainBtn.addEventListener("click", () => {
        refreshStudyQueue();
        if (studyQueue.length === 0) {
          // If all cards in this module were reviewed or skipped, offer a fresh review batch
          dismissedIds.clear();
          const pool =
            studyModule === "all"
              ? getAllCards()
              : getAllCards().filter((c) => c.module === studyModule);
          studyQueue = pool.slice(0, 15);
        }
        isRevealed = false;
        render();
      });
    }

    const goBuilderBtn = document.getElementById("btn-go-builder");
    if (goBuilderBtn) {
      goBuilderBtn.addEventListener("click", () => {
        activeTab = "builder";
        pickBuilderCard();
        render();
      });
    }

    // Phrasebook controls
    rootEl.querySelectorAll("[data-pb-module]").forEach((btn) => {
      btn.addEventListener("click", () => {
        phraseModule = btn.getAttribute("data-pb-module");
        render();
      });
    });

    const pbSearch = document.getElementById("pb-search");
    if (pbSearch) {
      pbSearch.addEventListener("input", (e) => {
        phraseSearch = e.target.value;
        const pos = e.target.selectionStart;
        render();
        const nextInput = document.getElementById("pb-search");
        if (nextInput) {
          nextInput.focus();
          nextInput.setSelectionRange(pos, pos);
        }
      });
    }

    const pbLevel = document.getElementById("pb-level");
    if (pbLevel) {
      pbLevel.addEventListener("change", (e) => {
        phraseLevel = e.target.value;
        render();
      });
    }

    const pbPanama = document.getElementById("pb-panama-toggle");
    if (pbPanama) {
      pbPanama.addEventListener("click", () => {
        phrasePanamaOnly = !phrasePanamaOnly;
        render();
      });
    }

    const pbPractice = document.getElementById("pb-practice-module");
    if (pbPractice) {
      pbPractice.addEventListener("click", () => {
        studyModule = phraseModule;
        activeTab = "study";
        refreshStudyQueue();
        render();
      });
    }

    rootEl.querySelectorAll("[data-speak]").forEach((btn) => {
      btn.addEventListener("click", () => speakSpanish(btn.getAttribute("data-speak"), 0.95));
    });

    rootEl.querySelectorAll("[data-expand]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const id = btn.getAttribute("data-expand");
        expandedCardId = expandedCardId === id ? null : id;
        render();
      });
    });

    // Sentence Builder controls
    rootEl.querySelectorAll("[data-pick-tile]").forEach((btn) => {
      btn.addEventListener("click", () => {
        if (builderStatus !== "idle") return;
        const id = btn.getAttribute("data-pick-tile");
        const tile = builderTiles.find((t) => t.id === id);
        if (tile) {
          builderChosen.push(tile);
          render();
        }
      });
    });

    rootEl.querySelectorAll("[data-remove-tile]").forEach((btn) => {
      btn.addEventListener("click", () => {
        if (builderStatus !== "idle") return;
        const idx = Number(btn.getAttribute("data-remove-tile"));
        builderChosen.splice(idx, 1);
        render();
      });
    });

    const bCheck = document.getElementById("btn-builder-check");
    if (bCheck) {
      bCheck.addEventListener("click", () => {
        if (builderChosen.length === 0) {
          showToast("Tap some Spanish word tiles first!");
          return;
        }
        const userText = normalizeSentence(builderChosen.map((t) => t.text).join(" "));
        const targetText = normalizeSentence(builderCard.breakdown.map((b) => b.es).join(" "));
        builderScore.total += 1;
        if (userText === targetText) {
          builderStatus = "correct";
          builderScore.correct += 1;
          speakSpanish(builderCard.spanish, 0.95);
        } else {
          builderStatus = "wrong";
        }
        render();
      });
    }

    const bClear = document.getElementById("btn-builder-clear");
    if (bClear) {
      bClear.addEventListener("click", () => {
        builderChosen = [];
        render();
      });
    }

    const bHint = document.getElementById("btn-builder-hint");
    if (bHint && builderCard) {
      bHint.addEventListener("click", () => {
        const nextIndex = builderChosen.length;
        const expected = builderCard.breakdown[nextIndex];
        if (!expected) return;
        const usedIds = new Set(builderChosen.map((t) => t.id));
        const match = builderTiles.find((t) => !usedIds.has(t.id) && t.text === expected.es);
        if (match) {
          builderChosen.push(match);
          render();
        }
      });
    }

    const bNext = document.getElementById("btn-builder-next");
    if (bNext) {
      bNext.addEventListener("click", () => {
        pickBuilderCard();
        render();
      });
    }

    const bRetry = document.getElementById("btn-builder-retry");
    if (bRetry) {
      bRetry.addEventListener("click", () => {
        builderChosen = [];
        builderStatus = "idle";
        render();
      });
    }

    const bListen = document.getElementById("btn-builder-listen");
    if (bListen && builderCard) {
      bListen.addEventListener("click", () => speakSpanish(builderCard.spanish, 0.9));
    }

    // My Vocab controls
    const form = document.getElementById("custom-vocab-form");
    if (form) {
      form.addEventListener("submit", (e) => {
        e.preventDefault();
        try {
          const card = createCustomCard({
            spanish: document.getElementById("cv-spanish").value,
            english: document.getElementById("cv-english").value,
            phonetic: document.getElementById("cv-phonetic").value,
            breakdownText: document.getElementById("cv-breakdown").value,
            tip: document.getElementById("cv-tip").value,
            isPanamanian: document.getElementById("cv-panama").checked,
            module: "custom",
          });
          state.customCards = [card, ...(state.customCards || [])];
          saveState();
          refreshStudyQueue();
          render();
          showToast("Saved! Added to your flashcard queue.");
        } catch (err) {
          showToast(err.message);
        }
      });
    }

    rootEl.querySelectorAll("[data-delete-custom]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const id = btn.getAttribute("data-delete-custom");
        state.customCards = (state.customCards || []).filter((c) => c.id !== id);
        delete state.progress[id];
        saveState();
        refreshStudyQueue();
        render();
        showToast("Custom word removed.");
      });
    });

    const exportBtn = document.getElementById("btn-export-json");
    if (exportBtn) {
      exportBtn.addEventListener("click", () => {
        const json = exportStateJson(state);
        const blob = new Blob([json], { type: "application/json" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = "xopa-panama-spanish-backup.json";
        a.click();
        URL.revokeObjectURL(url);
        showToast("Backup exported!");
      });
    }

    const importInput = document.getElementById("input-import-json");
    if (importInput) {
      importInput.addEventListener("change", (e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = () => {
          try {
            state = importStateJson(String(reader.result));
            saveState();
            refreshStudyQueue();
            render();
            showToast("Progress imported successfully!");
          } catch (err) {
            showToast(err.message);
          }
        };
        reader.readAsText(file);
      });
    }

    const resetBtn = document.getElementById("btn-reset-progress");
    if (resetBtn) {
      resetBtn.addEventListener("click", () => {
        if (!window.confirm("Reset all review history and streaks? Custom words will also be cleared.")) {
          return;
        }
        state = createInitialState();
        saveState();
        refreshStudyQueue();
        render();
        showToast("Progress reset.");
      });
    }
  }

  // Global keyboard shortcuts for Study tab
  document.addEventListener("keydown", (e) => {
    if (activeTab !== "study") return;
    if (["INPUT", "TEXTAREA", "SELECT"].includes(document.activeElement?.tagName)) return;
    const card = studyQueue[0];
    if (!card) return;

    if (e.code === "Space" && !isRevealed) {
      e.preventDefault();
      isRevealed = true;
      render();
    } else if (e.key === "ArrowRight") {
      e.preventDefault();
      handleSkipCard();
    } else if (e.key === "a" || e.key === "A") {
      speakSpanish(card.spanish, 1.0);
    } else if (e.key === "s" || e.key === "S") {
      speakSpanish(card.spanish, 0.5);
    } else if (isRevealed) {
      if (e.key === "1") handleRate("again");
      else if (e.key === "2") handleRate("hard");
      else if (e.key === "3") handleRate("good");
      else if (e.key === "4") handleRate("easy");
    }
  });

  // Boot
  initTheme();
  refreshStudyQueue();
  render();
}
