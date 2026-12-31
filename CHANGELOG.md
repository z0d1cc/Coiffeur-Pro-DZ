# Changelog

All notable changes to this project are documented here.

## [0.2.0] - 2026-11-27

### Added

- `booking-core.js`: pure booking engine shared by browser and tests.
- `demo-core.js`: fictional demo data layer.
- `package.json` with `npm test`.
- Tests for booking and demo cores (37 + demo tests).
- Security hardening: CSP, pinned Lucide with SRI, random ticket IDs.
- Documentation: README, security notes, deployment notes.

### Changed

- `app.js` rewritten as a UI layer over the core.
- Admin page locked by default; shows no customer names or phones.
- Public lookup now requires ticket ID and matching phone.

### Fixed

- Stored XSS via string-built HTML removed.
- Fake success on storage failure removed.
- Corrupted storage payloads are quarantined and reset.
