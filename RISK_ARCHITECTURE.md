# Risk assessment front-end structure

Baseline: `1fbadab982ac6ed9ef8e0116bd1343a8c87ef292` (2026-12-10). Phase 1 extracts original classic scripts and CSS without changing business logic, execution order, global function names, or server API.

| File | Responsibility |
| --- | --- |
| risk.html | Page markup, entry flags, external dependency order, small critical styles |
| risk-core.js | Existing editor, Excel parsing/export, document and item UI |
| risk-server-compat.js | Existing server snapshot verification, persistence, legacy compatibility and optimization |
| risk-v24-ui.js | Existing V24 authorization, portal integration, search/detail rendering and event bindings |
| risk-base.css | Original base and portal styles |
| risk-admin.css | Original admin matrix and portal design styles |
| risk-responsive.css | Original later responsive and interaction styles |

The three scripts are deliberately classic parser-blocking scripts in their original positions; do not add defer/async or convert to modules without a separate dependency and browser parity review. CSS is loaded in its original cascade order. Small entry and mobile styles remain inline. The HTML reduction is not a reduction of total cold-load bytes. No legacy code was deleted. For a future split, map globals and late overrides before extracting individual functions. Run tests/risk-split-parity.mjs with the baseline commit available and the browser regression before deployment.

## Phase 2 — functional extraction

- `risk-excel.js`: original worksheet and source-field extraction functions; the sheet extractor still reads the existing forward-fill checkbox.
- `risk-import.js`: mapper state, PDF and spreadsheet import workflow, template export. Existing classic global handlers remain callable. No lazy-loading change in this phase.
- `risk-search.js`: pure search, scoped deduplication, field projection and sorting with explicit input state. UI retains authorization and DOM rendering. No direct server or DOM access in search.
- `risk-core.js`: remaining editor and UI. `risk-server-compat.js`: unchanged. `risk-v24-ui.js`: uses pure search API; preserves existing authorization, pagination and rendering.

Load order: core → Excel helpers → import workflow → existing server compatibility → search → V24 UI. The phase-2 reverse extraction test reconstructs the exact phase-1 source; independent real XLSX and search-result parity tests check behavior. No legacy deletion or authorization/storage rewrite. Do not introduce defer/async without a separate proof of execution order.

## Phase 3 — proven unreachable tail removal

The ten allowlisted functions retain their declarations, parameters, initial alerts/cleanup, and unconditional return or throw. Only statements after that terminal statement were removed. The old IndexedDB clear path, data validation, sample-data cleanup, server writes, authentication gate, and compatibility entry points remain unchanged. Do not remove additional legacy functions merely because their names look obsolete. The AST test rejects hoisted declarations in removed tails, compares retained statements, and executes both versions in isolated contexts. Earlier reconstruction tests first validate the live files against the exact allowlisted deletions. No API or DB changes.

## Phase 4 — deferred worksheet parser

Keep source identity, original numbering, displayed measures and source-field edit helpers in the eager `risk-excel.js`. Load the unchanged worksheet parsing functions in `risk-excel-parser.js` only for Excel upload, in parallel with the existing XLSX engine. The local loader coalesces calls, times out after 25 seconds and permits retry. The file-read generation, session token, write permission and modal state are checked before and after asynchronous file reading. New file selection (including PDF/image), cancel, close, tab switch, permission hint, session reset and pagehide invalidate pending reads. Existing preview data and server import logic remain unchanged. CSS/Tailwind and server code are untouched. Earlier phases are reconstructed only after checking live phase-4 files against exact allowlisted transformations. Browser tests compare the actual requested uncompressed risk-only bytes and real XLSX preview against phase 3; they do not claim production timings.
