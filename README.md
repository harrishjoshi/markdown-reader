# Markdown Reader

A browser extension that renders Markdown files (`.md`, `.mkd`, `.mdx`, `.markdown`) as beautifully styled HTML with TOC, math, diagrams, code highlighting and more.

## Features

- Renders any `.md`/`.mkd`/`.mdx`/`.markdown` file opened in the browser (local `file://` or remote)
- Sticky **table of contents** sidebar with scroll tracking
- **Syntax highlighting** via highlight.js
- **Math rendering** via KaTeX (`$...$` / `$$...$$`)
- **Diagrams** via Mermaid (```` ```mermaid ````)
- **Code copy** buttons, image lightbox, raw markdown toggle
- GitHub-style alerts (`[!NOTE]`, `[!TIP]`, `[!WARNING]`, etc.)
- Emoji shortcodes (`:rocket:`, `:fire:`, …)
- Hot reload (re-renders on file change, `http(s)` only)
- Dark mode (light/dark/auto)
- Keyboard shortcuts: `Alt+Shift+B` sidebar, `Alt+Shift+T` theme, `Alt+Shift+R` hot reload, `Alt+Shift+C` centered
- Toolbar popup with settings

## Loading the extension

**Chromium / Edge / Brave**
1. Go to `chrome://extensions` (or `brave://extensions`)
2. Enable **Developer mode**
3. Click **Load unpacked** → select this folder
4. For local files: click **Details** → **Allow access to file URLs**

**Firefox (≥ 113)**
1. Go to `about:debugging#/runtime/this-firefox`
2. Click **Load Temporary Add-on** → select `manifest.json`

## Build

No build step required — plain JS, load as-is.

## License

MIT

## Acknowledgments

See [ACKNOWLEDGMENTS.md](ACKNOWLEDGMENTS.md) for copyright notices of bundled libraries.
