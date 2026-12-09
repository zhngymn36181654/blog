# AGENTS.md — Project Guide & Rules

## Philosophy & Core Rules (Ponytail)
1. **The best code is the code never written**: YAGNI first. Speculative feature = skip it.
2. **Reuse before rewrite**: Check existing helpers and patterns in the repo first.
3. **Native & standard library first**: Web standards, CSS, and native APIs over external libraries.
4. **Root cause over symptom**: Trace callers, fix the shared function once rather than patching call sites.
5. **No unrequested abstractions**: No one-off interfaces, factories, or premature generalizations.
6. **Deletion over addition**: Clean diffs, minimal code, boring over clever.
7. **Code is memory — ban 99% of comments**: Do not write narration, section banners, or obvious comments (they rot and poison agent context). Only write a comment when explaining a non-obvious constraint / *why* code cannot be simplified, or a `ponytail:` debt marker.
8. **Lower-triangular design (no hidden preconditions)**: Keep modules self-contained with unidirectional dependencies (e.g., expose JS state via CSS custom properties or independent classes; keep content in `source/` and presentation in `themes/`).
9. **Prove it works**: Run `npm test` after every change before declaring done.

---

## Common Commands

```bash
npm test
# Generate static site and run artifact/syntax checks (test.js)

npx hexo clean && npx hexo g && npx hexo s
# Clean cache → Generate static files → Start local dev server (http://localhost:4000/blog/)
```

---

## Project Overview

**Hexo static site generator blog** with a custom **Apple Newsroom-inspired theme** called "gstyle". Converts Markdown to static HTML with minimalist Apple-style design.

- **Author:** Zheng Yiming (郑一鸣)
- **Site:** https://lostround.xyz/
- **Language:** zh-CN
- **Live site:** https://zhngymn36181654.github.io/blog/ (deployed via GitHub Actions to GitHub Pages)

---

## Key Directories

| Directory | Purpose |
|---|---|
| `source/_posts/` | Blog posts (Markdown + front-matter) |
| `source/about/index.md` | Personal resume in pure Markdown (rendered via `page.ejs`) |
| `themes/gstyle/scripts/` | Hexo template helpers (`helpers.js`: `post_cover`) |
| `themes/gstyle/layout/` | EJS page templates (`layout.ejs`, `index.ejs`, `archive.ejs`, `post.ejs`, `page.ejs`) |
| `themes/gstyle/layout/partials/` | Reusable components (`head.ejs`, `nav.ejs`, `footer.ejs`, `pagination.ejs`, `watchface.ejs`, `gate-hero.ejs`) |
| `themes/gstyle/source/css/` | Stylesheets (`main.css`, `archive.css`, `watchface.css`, `gate-hero.css`) |
| `themes/gstyle/source/js/` | Interactive scripts (`archive.js`, `liquid-glass.js`, `watchface.js`, `gate-hero.js`) |
| `public/` | Generated static site output (DO NOT edit directly) |

---

## Post Front-Matter Template

```yaml
---
title: Post Title
date: 2026-01-01 12:00:00
categories:
- CategoryName
tags:
- tag1
- tag2
cover: cover.png              # Relative to post folder (post_asset_folder: true)
badge: FEATURED               # Custom badge (defaults to category name)
---
```

**Note:** With `post_asset_folder: true`, assets are stored in `source/_posts/Post-Name/` alongside the markdown file.

---

## Theme Architecture & Design Decisions

- **Desktop-only, Apple Newsroom-inspired**: Clean typography, subtle shadows, rounded corners (`--content-width: 980px`, `--content-padding-x: 22px`).
- **Navigation**: Sticky local nav (`.ac-ln-shell`) driven by `theme.menu` in `themes/gstyle/_config.yml`.
- **Liquid Glass**: `liquid-glass.js` computes the SVG filter URI and exposes it via `--lg-filter`; `main.css` applies it to `.ac-ln-shell.liquid-glass-active`.
- **Archive Page**: Single-page archive (`archive_generator.per_page: 0`) with client-side filtering (`archive.js`).
- **Watchface Demo**: Self-contained partial (`partials/watchface.ejs`) toggled by `theme.watchface`.
- **Cover Resolution**: Single `post_cover(post)` helper in `themes/gstyle/scripts/helpers.js` shared by `index.ejs` and `archive.ejs`.
