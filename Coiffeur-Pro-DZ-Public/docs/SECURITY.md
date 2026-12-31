# Security

## What is protected

- All dynamic content is rendered with `textContent` and DOM nodes. No
  `innerHTML` is used for user data.
- Customer names are validated against a strict pattern that rejects markup.
- Phone numbers are validated as 10-digit Algerian mobile numbers.
- Ticket IDs are random and non-sequential.
- Public lookup requires both the ticket ID and the matching phone number.
- A Content Security Policy is set on every page.
- The third-party Lucide script is pinned to a version with an SRI hash.

## What is not protected

- Data lives in the visitor's browser. Anyone with access to that browser
  can read or change it.
- There is no authentication and no server-side validation.
- The admin page is a development view, not a secure dashboard.
- There is no rate limiting.

## Reporting a vulnerability

Please report security issues privately to the project maintainer.
Do not open a public issue for undisclosed vulnerabilities.
