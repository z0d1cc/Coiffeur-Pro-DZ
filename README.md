# Coiffeur Pro DZ

![Node](https://img.shields.io/badge/node-%3E%3D18-339933?logo=node.js&logoColor=white)
![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)
![Tests](https://img.shields.io/badge/tests-node%3A%3Atest-informational)
![No dependencies](https://img.shields.io/badge/dependencies-0-brightgreen)

A static, front-end-only booking demo for a barbershop. Customers pick a
service, a barber, a date and a time, then receive a ticket number. A demo
dashboard shows fictional appointments for review.

> This is a prototype. Bookings are stored in the visitor's own browser.
> There is no server, no database, and no authentication. Do not use it to
> take real appointments.

## Features

- 4-step booking flow: service, barber, date and time, customer details.
- Today and tomorrow only, 09:00 to 21:00, in Africa/Algiers time.
- Three barbers and six services, with prices and durations from one
  catalogue.
- Slot generation that accounts for service duration and existing bookings.
- Public ticket lookup that requires both the ticket number and the phone.
- Demo dashboard with filters, status updates, and a day schedule.
- Responsive layout for desktop and mobile.

## Technologies

- HTML5, CSS3, vanilla JavaScript (no framework, no build step).
- Node.js built-in test runner for the core logic.
- Lucide icons (pinned version with SRI hash).

## Project structure

```
.
├── index.html          # Landing page and booking flow
├── admin.html          # Demo dashboard
├── app.js              # Booking UI layer
├── booking-core.js     # Pure booking engine
├── demo-core.js        # Demo data layer
├── demo.js             # Demo dashboard UI
├── styles.css          # Visual identity
├── tests/              # Node tests
├── docs/               # Architecture, install, deploy, security
├── screenshots/        # Screenshot placeholders
└── package.json
```

## Screenshots

Screenshots are not included. Add real captures to `screenshots/` and
reference them here. See `screenshots/README.md`.

## Installation

See `docs/INSTALLATION.md`.

```bash
npm test
```

## Development

No build step. Serve the folder with any static server:

```bash
npx serve .
```

Then open `http://localhost:8000/index.html`.

The demo dashboard is available at `admin.html?dev=1`.

## Configuration

No environment variables are required. See `.env.example` for optional
placeholders used by a future backend.

## Booking system

All booking rules live in `booking-core.js`: name and phone validation,
date and time checks, slot generation, and conflict detection. Prices and
durations always come from the catalogue in that file.

## Admin dashboard

`admin.html` is a development view. It shows fictional demo data only and
never displays customer names or phone numbers. It unlocks with `?dev=1`.

## Testing

```bash
npm test
```

Runs the Node built-in test runner. Current suite: 37+ tests covering the
booking and demo cores.

## Deployment

See `docs/DEPLOYMENT.md`. The site is compatible with GitHub Pages.

## Security

See `SECURITY.md` and `docs/SECURITY.md`.

## Known limitations

- Bookings are stored per browser. They do not sync between devices.
- There is no authentication and no server-side validation.
- Cross-device double booking is possible.
- PII is stored unencrypted in the browser.

## Future roadmap

- Backend with a database and transactional booking.
- Real owner authentication and dashboard.
- Secure customer lookup with signed tokens.
- Notifications and payments.

## Contributing

See `CONTRIBUTING.md`.

## License

MIT. See `LICENSE`.
