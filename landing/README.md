# Lexify landing page

A static, English-only landing page for the [platform](../web/README.md). Every button leads to the platform.

```bash
npm install
npm run build   # writes dist/
```

- `src/page.html`: markup and texts. `{{name}}` values come from `values()` in `src/home.js`.
- `src/home.js`: page behaviour (moving tiles, demo tabs, carousel, plans, clock, footer).
- `build.mjs`: renders the page to HTML and bundles the script.

Prices are copied from `web/lib/pricing.ts`; update both together. All motion stops when the visitor prefers reduced motion.

On Vercel the project's root directory is `landing`. Set `SITE_URL` if the address changes.
