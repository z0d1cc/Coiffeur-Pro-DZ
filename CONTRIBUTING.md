# Contributing

## How to contribute

1. Fork the repository and create a feature branch.
2. Keep changes small and focused.
3. Run the tests before submitting:

   ```bash
   npm test
   ```

4. Open a pull request with a clear description of the change.

## Code style

- No new dependencies without a clear reason.
- Keep the pure logic in `booking-core.js` free of DOM access.
- Render dynamic content with `textContent` or DOM nodes. Do not use
  `innerHTML`.
- Validate all user input in the core, not only in the UI.

## Tests

All changes to `booking-core.js` or `demo-core.js` should keep the existing
tests passing. Add tests for new behaviour.

## Reporting bugs

Open an issue with steps to reproduce and the expected result.
