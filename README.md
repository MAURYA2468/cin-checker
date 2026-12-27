# CIN & LLPIN Checker

A client-side web tool that validates and decodes lists of Indian **Corporate Identity Numbers (CIN)** and **LLPINs**. Paste a list or upload `.txt`, `.csv`, or `.tsv` files to check each entry locally in your browser.

> **Format check only:** This tool checks structure and code tables only. It **cannot** confirm whether a company or LLP exists in Ministry of Corporate Affairs (MCA) records. Nothing you paste or upload is sent to a server.

> **Unverified code tables:** None of the state/ROC codes or company type codes in `js/rules.js` have been verified against official MCA notifications or live MCA records. Treat decoded labels as informational and confirm critical entities directly on the official MCA portal.

## Features

- **Batch paste & cleaning:** Paste one identifier per line or separated by commas, tabs, semicolons, pipes, or spaces. Handles serial numbers (`1.`), invisible characters, trailing punctuation, and duplicate detection.
- **File upload (client-side):** Choose or drag-and-drop up to **5** `.txt`, `.csv`, `.tsv`, or `.pdf` files (**2 MB total**). Detects UTF-8/UTF-16 BOMs (with strict UTF-8 fallback to `windows-1252`), rejects empty/binary/Excel files with clear messages, parses quoted CSV/TSV fields, prompts for column selection when ambiguous, warns if cells contain `,`, `;`, or tabs, and enforces a **10,000-entry** limit on the final list.
- **PDF export & round-trip import (zero-dependency):** **Export PDF** generates an ink-friendly A4 Portrait PDF 1.4 report locally (20 mm left binding gutter, white background, hairline rules, repeating headers, `Page P of T`). Each exported PDF embeds a lossless JSON payload (`CIN_CHECKER_PAYLOAD_V1:`) of the exported rows only (no CSV formula prefix `'`). Uploading a PDF exported by this checker restores the raw identifiers and re-validates them with current rules; simple uncompressed external PDFs get a best-effort text scan, while compressed or scanned image PDFs show clear offline guidance.
- **Detailed validation & decoder:** Reports every error with 1-based Unicode code-point positions and typo hints (e.g. `O` → `0`, missing hyphen in LLPIN, near-miss LLPIN diagnostics such as `AAA-12O4`, `AAA-12345`, and `AA-1234`). Invalid rows display their first error inline. Cross-field errors and warnings highlight their exact decoder segments (with errors never downgraded to warnings). Click any row/card (or press `Enter` / `Space` on its toggle button) to expand the listing status, proportional segment breakdown, errors, and warnings.
- **Filtering, search & pagination:** Filter by `All`, `Valid`, `Warning`, `Invalid`, `Company`, or `LLP`. Exact searches for `valid`, `invalid`, `warning`, `listed`, or `unlisted` match status/listing strictly; all other terms run substring search. Paginates 200 rows at a time.
- **Export & sharing:** Formula-safe CSV export of filtered rows (keeping full LLP text), **Copy invalid** (copies cleaned `value` entries strictly for invalid rows, excluding warnings), and live URL hash (`#list=`) share links that respond to `hashchange`.
- **Themes & accessibility:** **Match device** default with 4 light themes (`White`, `Cream`, `Mint`, `Mist`) and 3 high-contrast dark themes (`Midnight`, `Dim`, `Warm brown`). Status badges use `"Valid format"` / `"Warning"` / `"Invalid"` with an icon + coloured word. Desktop table shows compact `"N/A"` for LLP fields while cards show `"Not applicable (LLPIN)"`.

## Project structure

```text
├── index.html          # Main page shell and theme menu
├── favicon.svg         # App icon
├── css/styles.css      # Theme tokens, stacked 1200px layout, table/cards views
├── js/
│   ├── rules.js        # Unverified state/ROC and company type code tables
│   ├── parser.js       # Pure parsing, validation, and segment breakdown
│   ├── upload.js       # Pure file validation, decoding, and CSV/TSV extraction
│   ├── pdf-export.js   # Zero-dependency A4 PDF 1.4 generator with embedded payload
│   ├── pdf-import.js   # Tool PDF round-trip loader & uncompressed PDF text scan
│   ├── motion.js       # Zero-dependency CSS + WAAPI motion helpers
│   ├── ui-helpers.js   # Pure auto-check, fixes, sorting, insights, JSON helpers
│   ├── ui.js           # Safe DOM rendering, 8-column table, cards, guide tables
│   ├── export.js       # Formula-safe CSV, copy invalid, URL hash sharing
│   └── main.js         # State wiring, auto-check, upload queue, theme controller
├── tests/
│   ├── parser.test.js
│   ├── upload.test.js
│   ├── pdf.test.js
│   └── ui-helpers.test.js
├── ai-chats/
│   ├── NOTE.md
│   └── antigravity/
│       └── 2026-12-27-cin-checker-session.md
├── .gitignore
├── package.json        # Node test script
└── README.md
```

## Limits

- Format validation only (no live MCA lookup).
- Code tables (`STATES`, `UNCONFIRMED_STATES`, `TYPES`) are **not verified** against official MCA records.
- File upload: max 5 files, 2 MB total, `.txt` / `.csv` / `.tsv` / `.pdf` only (`.xlsx` / `.xls` must be saved as CSV or pasted). Compressed or scanned image PDFs cannot be OCR'd offline in the browser.
- Max 10,000 entries in the textarea after replacing or appending.
- Share links are capped at 8,000 characters; use CSV export for longer lists.

## Running locally

Because this app uses ES modules, serve it over HTTP rather than opening `index.html` by double-click:

```bash
npx serve
```

Then open the local URL printed in the terminal.

## Running tests

Uses Node's built-in test runner (no dependencies required):

```bash
npm test
```

## Deploying to GitHub Pages

1. Push this repository to GitHub (make sure it is public if you want free GitHub Pages hosting).
2. In your repository on GitHub, open **Settings → Pages**.
3. Under **Build and deployment**, set **Source** to **Deploy from a branch**.
4. Choose your branch (for example `main`) and folder **`/ (root)`**, then click **Save**.
5. GitHub will build the static site and display your live URL in that same **Settings → Pages** panel.

## AI Chat Logs (Unedited)

- **Gemini:** [Share link](https://share.gemini.google/qZnNFc4Q7y5v) · [Markdown export](./ai-chats/gemini-chat.md)
- **Claude.ai:** [Share link](https://claude.ai/share/236ef461-6572-4714-b692-142b711b969d) · [Markdown export](./ai-chats/claude-chat.md)
- **Google Antigravity:** [Markdown export](./ai-chats/antigravity/2026-12-27-cin-checker-session.md)
- **Export notes & redaction disclosure:** [ai-chats/NOTE.md](./ai-chats/NOTE.md)

## Inspiration & Credits

Animation patterns and UI polish were inspired by two MIT-licensed open-source projects (reimplemented from scratch in vanilla HTML, CSS, and JavaScript with zero dependencies):

- [ibelick/motion-primitives](https://github.com/ibelick/motion-primitives) (MIT)
- [ibelick/prompt-kit](https://github.com/ibelick/prompt-kit) (MIT)
