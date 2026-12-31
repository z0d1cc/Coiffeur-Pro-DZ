# Installation

## Requirements

- A modern web browser (Chrome, Firefox, Safari, Edge).
- Node.js 18 or newer (only needed to run the tests).

## Run locally

No build step is required.

1. Open the project folder.
2. Start any static file server, for example:

   ```bash
   npx serve .
   ```

   or

   ```bash
   python -m http.server 8000
   ```

3. Open `http://localhost:8000/index.html`.

## Run the tests

```bash
npm test
```

This runs the Node built-in test runner against `tests/`.

## Demo dashboard

Open `http://localhost:8000/admin.html?dev=1` to view the fictional demo data.
Without `?dev=1` the dashboard stays locked and shows no data.
