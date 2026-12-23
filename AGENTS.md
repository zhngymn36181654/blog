# AGENTS.md

- Desktop-only, Apple Newsroom-inspired minimalist visual design (clean typography, subtle shadows, generous whitespace, rounded corners).
- Prefer native Web/CSS/JS over external libraries; keep theme partials self-contained without leaking styles/scripts into `<head>`.
- Run `npm test` after every change.
- Never delete or relax an assertion in `test.js` to pass. When a bug escapes, add a failing check to `test.js` first, then fix it.
