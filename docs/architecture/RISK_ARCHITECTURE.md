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

## Phase 5 (2026-12-27): code that could not run, and the Excel file that was read twice

Execution order today: all scripts are `defer`, so they run in document order after the page is parsed: core, excel, import, she-v24-index, server-compat (starts its listeners at once), search, v24-ui (assigns `renderItemCards`, `isServerAdmin`, `requireServerAdmin`, wraps the write entry points, then checks access). Rows are loaded only after that check. `risk-excel-parser.js` is loaded when a workbook is chosen.

Removed because nothing could reach it (checked by call graph and by function coverage of the full-flow test on the old code):

- server-compat: the old card virtualizer and its own search bar (switched off by `__sheManagedPagination`, set on the only page that loads this file), the disabled IndexedDB store, the search for data variables by name with `eval` (it always ended at `documentsData` and `riskItemsData`; they are now used directly, still replaced in place), session, badge and delete-button helpers without effect.
- core: the first version of `renderItemCards`, always replaced by the one in v24-ui before any row exists.
- import: `applyUploadedItemsByMode`, which had no caller since uploads became one server transaction.
- v24-ui: a second copy of the main page's settings, approval and security screens. The live ones are in `portal-master.js`; no control on risk.html opened the copy.

Changed: a chosen workbook is parsed once (`readRiskWorkbook`) and shared by the upload window and the serial-number map. Neither writes to the workbook.

Kept on purpose, although it looks old: the sample-document filter (`doc-1` to `doc-6`), the serial-number map in localStorage and its matching order, duplicate rules, the snapshot count and version checks, the refusal of overtaken saves.

`qa/risk-full-flow-browser.mjs` replays Excel extraction, search, sort, detail, edit, save, delete and refresh. Its stored record was made with the code before this phase. Compare with an old checkout through `RISK_COMPARE_ROOT`.

## Items cut by a page break (2026-12-28)
The approved sheets repeat the title row on every printed page, and a long measure continues below it without a number. `joinPageSplitRows` in `risk-excel-parser.js` puts that text back into its own item, so that the numbers on the phone stay those of the printed sheet. It joins only when all of these hold: a repeated title row lies between the two rows; the number, rating, remaining risk, action and check cells are blank; and task, cause and hazard equal those of the item before. Every other row without a number is kept, listed in the upload window (`#mapperSplitReport`) and must be confirmed before saving. `autoGuessColumns` also recognises one hazard title that covers the cause and the hazard columns. Test: `tests/risk-page-split.mjs`.
