# Contributing to Lexify

How work gets into this repository: what to run, how to name things and what a pull request must contain.

## Layout

| Path | What lives there |
|---|---|
| `web/` | The IELTS platform: Next.js 16 (App Router), React 19, Tailwind 4, Firebase. See [`web/README.md`](web/README.md) |
| `web/server/` | All server logic (firebase-admin, access checks, scoring). Route handlers in `web/app/api/**` stay thin |
| `web/lib/` | Code shared with the browser. Pure logic here should be unit-tested |
| `web/tests/` | Vitest tests; `rules.test.ts` needs the Firebase emulators |
| `web/firestore.rules`, `web/storage.rules` | Security rules. The client can never write scores, access or roles |
| `app/`, `tests/` | The Python Telegram bot and its pytest suite |
| `ROADMAP.md` | Product roadmap |

## Checks

Run what CI runs (`.github/workflows/web.yml`, `.github/workflows/bot.yml`) for the part you changed. A pull request that fails any of these is not ready.

```bash
# web/
cd web && npm ci && npm run lint && npm run build && npm run typecheck
npx firebase emulators:exec --only auth,firestore --project demo-lexify "npx vitest run tests"   # needs Java 21
npm test          # without emulators: everything except the security-rules tests; say so in the PR

# bot
pip install -r requirements-dev.txt && python -m pytest -q
```

## Rules

- **Next.js 16 differs from older versions.** Read `web/AGENTS.md` and the guide it points to in `node_modules/next/dist/docs/` before using a Next.js API you have not used in this repo.
- **Secrets stay on the server.** Answer keys, roles, access and AI limits are written only by `web/server/**`. Anything that touches `firestore.rules` needs a test in `tests/rules.test.ts`.
- **Every behaviour change has a test** that fails without the change. Never skip, disable or weaken an existing test to get green.
- **Three interface languages.** New UI text goes into `web/messages/az.ts`, `en.ts` and `ru.ts` together (admin texts in `web/messages/admin`); no hard-coded strings in components.
- **Docs follow the code.** Update `web/README.md` (Russian) when a feature or setup step changes, and tick `ROADMAP.md` when an item is complete.
- **Keep pull requests reviewable**, roughly under 600 changed lines. Split a large item and say in the PR what remains.
- Do not change Firebase or Vercel configuration, repository settings or secrets in a pull request. No `.env` files in commits.

## Branches and commits

- Branches: `eng/<short-name>` for features, fixes and tests; `content/<short-name>` for lessons and practice material; `chore/<short-name>` for dependency updates.
- Commits: imperative, English, short and specific, like the history (`Show a study streak in the cabinet`). No empty, formatting-only or filler commits.
- Author: `Muzaffar Nasirov <55026516+obsidiantide@users.noreply.github.com>`. No `Co-Authored-By` or other trailers.
- Pull requests are merged with **squash**.

## Pull requests

Body in English with three sections:

- **Summary**: what changed and why (`Closes #<issue>` when there is one).
- **Design**: how it works, the key decisions and trade-offs, in plain language.
- **Testing**: what the new tests cover and which commands were run; screenshots for visible UI changes.

A pull request is merged when CI is green and the latest review raises no open issues.

## Review checklist

Reviewers look for, in this order:

1. Correctness: edge cases, time zones (days are counted in `Asia/Baku`), async errors, empty Firestore.
2. Security: a client able to read answer keys or write scores, roles or access; missing auth checks in `app/api/**`; unvalidated input (use zod); secrets in client bundles.
3. Tests that would actually catch a regression.
4. All three locales updated; README in sync.
5. Dependencies without known vulnerabilities.
