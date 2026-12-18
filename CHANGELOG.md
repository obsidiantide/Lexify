# Changelog

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and versions follow [Semantic Versioning](https://semver.org/).

## [1.0.0] - 2026-12-18

First tagged release.

### Telegram bot
- Multilingual interface (English, Russian, Azerbaijani) and bidirectional AI word explanations via Groq.
- Personal vocabulary, themed word packs, word of the day and three quiz modes with fuzzy answer matching.
- SM-2 spaced repetition for vocabulary quizzes and saved collocations.
- Grammar chatbot and IELTS Writing evaluation with band scores.

### IELTS web platform (`web/`)
- Next.js storefront with accounts on Firebase Auth and server sessions.
- Diagnostic tests for Reading, Writing and Speaking with server scoring and AI review.
- Cabinet with lessons, practice for every skill, study streak and achievement badges.
- Checkout with plans, promo codes, provider webhooks and refunds; admin panel for content, users, payments and AI limits.
- IELTS guides and practice exercises, offline lessons, text-to-speech, shareable test results.

### Security and reliability
- Forged and stale Telegram sign-in data is rejected.
- A Writing or Speaking attempt is scored by one request only; refund approvals cannot pay out twice.
- Test answers survive dropped connections and offline reloads.

### Engineering
- CI for the bot (pytest) and the web app (lint, type check, build, Vitest against Firebase emulators).

[1.0.0]: https://github.com/obsidiantide/Lexify/releases/tag/v1.0.0
