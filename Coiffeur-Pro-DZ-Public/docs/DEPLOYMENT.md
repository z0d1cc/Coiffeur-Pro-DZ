# Deployment

## GitHub Pages

This project is a static site and works on GitHub Pages.

1. Upload the contents of this folder to a GitHub repository.
2. In the repository settings, enable GitHub Pages from the main branch (root).
3. The site is available at `https://<user>.github.io/<repo>/`.

No build step is needed.

## HTTPS

`localStorage` and `crypto.getRandomValues` require a secure context.
GitHub Pages serves HTTPS, so this is satisfied. Local testing works on
`http://localhost`.

## Backend (not included)

This version stores bookings in the visitor's browser only. It is a demo.
A production version needs a backend, a database, and authentication.
See the project reports for the planned architecture.
