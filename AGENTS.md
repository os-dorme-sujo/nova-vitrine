# Repository Guidelines

## Project Structure & Module Organization

This repository is a no-build progressive web app. `index.html` is the entry point; application code lives in `js/`, with page-specific views in `js/views/` and developer tools in `js/dev/`. Styles are in `css/`, app and PWA icons/screenshots in `icons/`, and the service worker is `sw.js`. Firebase configuration and access rules are in `js/firebase-config.js` and `firestore.rules`. Keep new features in focused ES modules and load/register new local assets where needed, including in the service worker shell cache.

## Build, Test, and Development Commands

- `npm start` serves the repository locally with `npx serve .`; open the printed localhost URL. Use HTTPS or localhost because service workers do not run from `file://`.
- `firebase deploy --only firestore:rules` publishes Firestore rules after configuring Firebase.
- `firebase deploy --only hosting` publishes the site when Firebase Hosting is configured.

There is no build, lint, or test script configured in `package.json`. Validate changes in the browser and check the relevant Firebase behavior when applicable.

## Coding Style & Naming Conventions

Use browser-native JavaScript ES modules and the existing separation between app state, utilities, views, and Firebase access. Follow nearby formatting; use four spaces in JavaScript and CSS, semicolons, and single quotes where consistent with adjacent code. Name module files in lowercase kebab-case (for example, `admin-perguntas.js`); use descriptive camelCase for JavaScript variables and functions. Keep secrets out of committed files. Firebase client configuration belongs in `js/firebase-config.js`; do not treat client-side checks as authorization—enforce access in Firestore rules.

## Testing Guidelines

No automated test framework or coverage requirement is present. For UI changes, check the affected route and responsive layout in a browser. For data or permission changes, verify expected owner and customer access against `firestore.rules` and a Firebase test project; never test destructive operations against production data.

## Commit & Pull Request Guidelines

Recent commits use short Portuguese imperative summaries with conventional prefixes such as `feat:` and `fix:`. Follow that pattern and keep each commit focused (for example, `fix: corrige cache offline`). Pull requests should explain the user-visible change, list manual validation performed, link related issues when available, and include screenshots for visual changes. Call out changes to Firebase rules or configuration explicitly.

## Security & Configuration

Set up Firebase Auth and Firestore in a development project before exercising account and store flows. Keep credentials and private data out of commits. Review `firestore.rules` whenever introducing new reads or writes; UI route guards are not a security boundary.
