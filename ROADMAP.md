# 🗺️ Lexify Strategic Product Roadmap (2026–2027)

Lexify is an AI-powered language learning ecosystem combining a Telegram Mini App, Web Platform, and AI Assistant.

---

## 🚀 Phase 1: Core AI & Spaced Repetition Engine (Completed & Active)
- [x] **Telegram Mini App & Web Sync**: Unified user accounts via Telegram `initData` and Web JWT.
- [x] **Groq AI Vocabulary Engine**: Instant word explanations, CEFR level tagging (A1–C2), and native translations.
- [x] **Spaced Repetition System (SRS)**: Adaptive review scheduling based on user recall accuracy.
- [x] **IELTS Writing Evaluator**: Automated band score breakdown across Task Response, Coherence, Lexical Resource, and Grammar.
- [x] **Shadowing Tool**: YouTube caption playback and sentence-by-sentence shadowing practice.

---

## ⚡ Phase 2: Viral Growth, Audio & Gamification (Current Focus — Intensive Sprint)
- [x] **Viral Referral Engine**: Deep-linked `/start ref_123` referral links with custom invitation messages.
- [x] **Web Speech Audio Engine**: Select any word or sentence in a web lesson to hear it in English (`speechSynthesis`, British voice first, on-device voices preferred); the Speaking test reads questions with the same voice choice. The Telegram bot is not covered: a chat bot has no browser speech engine, so it would need server-side text-to-speech.
- [x] **SM-2 Algorithm Enhancement**: Vocabulary quiz reviews and self-graded collocation reviews scheduled with SM-2 (`easiness_factor`, `interval_days`, `repetitions`), answers graded 0–5 (collocations: knew it easily 5, with effort 3, forgot 1).
- [x] **Streak Protection & Achievement Badges**: Web study streak (current, best, last seven days, a grace period until midnight) and eight achievement badges in the cabinet (first lesson, full diagnostic, 7- and 30-day streaks, 10 lessons, practice in all four skills, 10 scored tests, IELTS Scholar at overall band 7.0), each with progress towards it and a suggested next badge.
- [x] **Social Share Cards**: Share any scored web test (diagnostic or practice, all four skills) by a public, unguessable link with a dynamic Open Graph image (skill, band, test, date). The card is a snapshot without answers, essays or the student's name, and the student can stop sharing at any time. Telegram quiz scores are not covered.

---

## 🌐 Phase 3: Ecosystem Expansion & Browser Integration (Next)
- [ ] **Lexify Web Clipper Extension**: Chrome & Firefox extension to look up and save any word directly from web articles.
- [ ] **PWA Offline Mode**: Installable web app; lessons a student has opened stay readable offline (service worker cache, newest 30 lessons, cleared on sign-out). Answers in Reading, Listening and Writing tests survive a dropped connection: kept in a local draft until the server confirms them, autosave and submit retried with backoff and as soon as the browser is back online. A running test can be reloaded without a connection: the service worker keeps the test page, answers typed since come back from the local draft, and the timer does not gain time from the old page. Next: starting a practice test offline (task cached in advance, scored on reconnect).
- [ ] **Community Pack Marketplace**: User-curated vocabulary lists with rating and one-click import.
- [ ] **IELTS Speaking AI Simulator**: Interactive voice-to-voice mock speaking tests with instant pronunciation and fluency feedback. Done: web Speaking results show fluency measures counted from the transcripts (speech rate, fillers, repeated words, overall and per answer), and the AI examiner gets the same numbers as evidence for Fluency and Coherence. Next: pronunciation feedback from the audio itself (a transcript cannot show it), then a voice-to-voice examiner that asks follow-up questions.

---

## 💼 Phase 4: Monetization & B2B School Portal
- [ ] **Lexify Premium Subscription**: Unlimited IELTS essay reviews, advanced AI tutor personas, and priority Groq inference.
- [ ] **Language School Dashboard**: Teacher portal to assign vocabulary lists and track student review streaks.
- [ ] **Public API**: Developer API for integrating Lexify vocabulary engine into third-party apps.
