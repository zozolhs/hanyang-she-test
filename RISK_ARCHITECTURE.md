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
