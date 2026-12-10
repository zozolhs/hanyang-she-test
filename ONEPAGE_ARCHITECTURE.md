# Workplace risk assessment refactor
Baseline: 5e3671d88d0fe33f6e12ec647596615740b0e5fd.
Phase 1: keep the initial pre-authorization visibility CSS inline and extract the remaining stylesheet at the same cascade position, including print/mobile rules. Exact reconstruction required. No JS, session, permission, photo, export, storage or server change. Real XLSX import/export round-trip and prior gates required.
Phase 2: extract the original classic core script byte-for-byte at its existing blocking location. Preserve global bindings, handlers, initialization and all business logic. Live source readers reconstruct current assets without historical Git dependencies.
Phase 3: remove three unreferenced literal array constants SEED, F, TH only; preserve global functions and public compatibility API. Exact allowlist, retained AST statement parity and reference scan of page and both directly loaded scripts required.
Phase 4: evaluate optional work, already-deferred XLSX and photo/print paths; no forced change or production merge before verification.
