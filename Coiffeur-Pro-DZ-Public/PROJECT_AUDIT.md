# Project Audit

## Project

Coiffeur Pro DZ — static barber booking demo (front-end only).

## Architecture

- Static HTML/CSS/JS. No build step, no backend, no database.
- Booking logic in `booking-core.js`; demo data in `demo-core.js`.
- UI layers: `app.js` (booking), `demo.js` (dashboard).
- Tests: Node built-in runner, 52 tests, no dependencies.

## Findings

1. No secrets or customer data exist in source files.
2. No backend exists; storage is per-browser `localStorage`.
3. Two unreferenced design preview pages (`test-metrics.html`,
   `test-success.html`) exist; treated as dev previews, marked `noindex`.
4. Internal audit reports were moved out of the public folder.
5. Git history has a single commit and no secrets.

## Fixes applied during preparation

- Added `.gitignore`, `.env.example`, `LICENSE`, documentation.
- Added CSP/referrer/noindex metadata to preview pages.
- Added `engines` field to `package.json`.
- Created screenshots placeholder folder.
- Created public/private separation (see inventories).

## Remaining limitations

- No server, database, or authentication.
- No real customer data handling.
