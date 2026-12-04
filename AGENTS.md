# ECIC 学习库

## Stack

- Frontend: React 18, TypeScript, Vite, Tailwind, Motion.
- Backend: Flask, SQLAlchemy, PostgreSQL in production, SQLite for local development.
- Local entry: `run-local.cmd` starts the combined app at `http://127.0.0.1:5180`.

## Commands

- Typecheck: `cd ui && node node_modules/typescript/bin/tsc -b --pretty false`
- Build: `cd ui && node build-local.mjs`
- Browser checks: `node qa-shots.mjs` and `node qa-mobile.mjs`
- Verification accounts: `python tools/setup_verification_accounts.py` (local only; resets the two accounts to a clean state).
- Guest access and forum flow: `python tools/test_guest_flow.py`.
- Upload flow: `node qa-upload-flow.mjs`; attachment and comment upload: `node qa-attachment.mjs`.

## Interface Rules

- Keep the existing warm paper palette. Do not introduce a second accent palette or decorative gradients.
- Prefer existing components under `ui/src/components/ui` and `ui/src/components/hub`.
- Use the `ease-silk` timing function and 150-500 ms transitions. Respect reduced-motion settings.
- Every page must remain usable at 390 px width with no horizontal overflow.
- Use labels only when they add information. Do not repeat the current module name on every content card.
- Keep controls keyboard reachable and preserve visible focus states.

## Copy Rules

- Write direct, factual Chinese. State what a feature does, what the user can do, or what happens next.
- Avoid poetic slogans, motivational taglines, rhetorical contrasts such as “不是……而是……”, and overly emotional phrasing.
- Prefer short labels over explanatory marketing copy. Do not use “沉淀”, “微光”, “奔赴”, “后来的人” and similar expressions.

## Security Rules

- Never place secrets or platform API keys in client code.
- Render user content as text. Do not add `dangerouslySetInnerHTML`.
- User-supplied links must resolve to `http:`, `https:`, or a local single-slash path. Reject `javascript:`, protocol-relative URLs and backslash paths.
- External links opened in a new tab must use `rel="noopener noreferrer"`.
- Keep uploads out of executable or HTML content types.

## Versioning

- Update both `ui/src/lib/version.ts` and `ui/package.json` when changing the app version.
- Before a release, archive the previous version under `versions/` with source, build output and the local demo database.
- Do not deploy to the production server unless the user explicitly asks.
