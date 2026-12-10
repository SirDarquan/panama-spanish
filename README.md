# Xopa! — Panama Spanish Coach

An interactive, beginner-friendly Spanish learning web app built for English speakers living in Panama. Focuses on **growing your vocabulary over time** and **knowing what every word you say actually means**.

## Live Site

Hosted via GitHub Pages: **https://sirdarquan.github.io/panama-spanish/**

## Features

- **SM-2 Spaced Repetition Flashcards**: Prioritizes Level 1 survival basics first and automatically schedules reviews based on how well you recall each phrase (`Again`, `Hard`, `Good`, `Easy`).
- **Word-by-Word Breakdowns**: Tap any word in a phrase to see its literal English meaning and grammatical role so you actually understand how Spanish sentences work.
- **Audio Pronunciation + Phonetic Guides**: Built-in Web Speech API playback targeting Latin American Spanish voices at **Normal (1.0×)** and **Slow (0.7×)** speed, paired with English-friendly phonetic guides.
- **6 Daily-Life Panama Modules (79 Phrases)**:
  1. Survival Basics & Greetings
  2. Food, Fondas & Supermercado (*¿Me regala...?*, *patacones*, *sancocho*, *Yappy*)
  3. Getting Around Panama (taxis, Uber, Metro, *tranque*, directions)
  4. Everyday Small Talk & Panamanian Expressions (*¿Qué xopa?*, *fren*, *vaina*, *dale*, *tranqui*, *pritty*)
  5. Errands, Home & Health (pharmacy, doctor, *se fue la luz*, *cédula*, utilities)
  6. Friends & Networking (WhatsApp, *una pinta*, work & weekend plans)
- **Sentence Builder**: Active-recall practice where you assemble Spanish phrases from scrambled word tiles.
- **My Vocab + JSON Backup**: Save new words and expressions you hear in Panama directly into your review queue, with one-click JSON export/import.

## Development & Testing

```bash
# Run automated unit tests (Node.js 22+)
npm test

# Rebuild self-contained index.html from src/
npm run build
```
