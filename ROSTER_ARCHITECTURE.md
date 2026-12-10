# Roster architecture refactor
Baseline: cf2289d69ea80b5c4bda9abb779c645c51c4e0d6.
Phase 1: extract three large CSS blocks at their existing cascade positions, retaining IDs and keeping small critical/override styles inline. No JS, SQL, Edge Function, authentication, save or data schema changes. Exact HTML reconstruction is mandatory; isolated existing regression, 10k-worker and browser tests must pass before phase 2.
Phase 2: extract the original strict classic core script byte for byte at the same blocking location. No defer, async, module scope, changed globals or data/API logic. Source tests reconstruct current files at their exact locations; phase 2 verifies full core bytes and HTML replacement against the phase 1 commit.
Phase 3 (planned): remove only proven shadowed or unreachable declarations with AST and regression checks.
Phase 4 (planned): isolate optional expensive features only if parity, permission, retry and memory checks pass. No forced optimization or production deployment on any failure.
