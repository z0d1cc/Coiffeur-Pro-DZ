# Architecture

## Overview

Coiffeur Pro DZ is a static, front-end-only booking demo for a barbershop.
There is no server and no database. All booking data is stored in the
customer's own browser using `localStorage`.

## Files

| File | Role |
| --- | --- |
| `index.html` | Landing page, 4-step booking flow, public ticket lookup |
| `admin.html` | Demo dashboard (fictional data, `?dev=1` to unlock) |
| `app.js` | Booking UI layer: renders steps, summary, success ticket, lookup |
| `booking-core.js` | Pure booking engine: catalogue, validation, dates, slots, storage |
| `demo-core.js` | Demo data layer: fictional seed, stats, schedule, filtering |
| `demo.js` | Demo dashboard UI: filters, status updates, schedule, reset |
| `styles.css` | Visual identity (dark/brass barber theme) |
| `tests/` | Node built-in tests for the core engines |

## Data flow

1. `booking-core.js` exposes `window.BookingCore` in the browser and
   `module.exports` in Node.
2. `app.js` reads the catalogue and helpers from `BookingCore`. It stores
   bookings through `demo-core.js`, which maps storage keys into a separate
   demo namespace so real Phase 0 data is never touched.
3. Booking writes are validated in the core, written to `localStorage`, and
   read back to confirm the write.

## Storage keys

- Production namespace: `coiffeur-pro-dz.bookings.v1`
- Demo namespace: `coiffeur-pro-dz.demo.bookings.v1`

## Security model

- No authentication. Admin is a development view only.
- No server-side validation. All validation is client-side.
- See `SECURITY.md` and `docs/SECURITY.md` for details.
