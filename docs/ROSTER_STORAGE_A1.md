# Roster storage A1: inventory and baseline (no runtime changes)
Baseline main: 3b9baa480291e3570ad18574b49e65b91228ab36. Branch qa/20261211-roster-storage-a1. No production writes, schema changes, or deployment. Tests use synthetic records, mock transport and existing isolated PostgreSQL CI only.

## Verified baseline
- Production aggregate read: one roster row, 582 records, 460095 JSON text bytes; 0 invalid or duplicate UID. No individual records copied.
- Deployed store v28, extension-v2 v6, auth v28: index.ts source exactly matches baseline repository.
- saveRoster → StoreQuery.update → writeOne → Delta V2 (capability-marked full snapshot, matching revision, unique UID) or Patch V1 or full store_put. Current 1.5 MB cap remains.
- store_put / patch have CAS; staged V2 checks per part and commit, same actor/session/batch/version, 15-minute expiry. Never retry an ambiguous final commit via alternative path.
- Education confirm/iris and completed delete are domain RPC paths; preserve transactional behavior. Review other roster references from generated inventory.
- Current insert UI branch is unsupported by StoreQuery (403); do not enable creation silently.
- Normal roster core browser storage references are session/identity, not a demonstrated durable roster backup; investigate all matching files. No local data migration assumed.
- Existing history is used by delta reads (recent 30 history rows), so retention must not be arbitrarily shortened.

## Gates
Run actual bridge functions in isolated VM; classify known failures separately from regression gates. V2 edits, deletion, reorder, 10k bulk; no-capability legacy patch and HTTP 413; missing/duplicate UID delta rejection; mock staging failure, session change, stale CAS and lost response; existing real edge handler mocks, SQL and browser CI. Low-level invalid UID legacy fallback is an observed routing risk, not proof of production persistence. Verify real SQL constraints before any A2 implementation.
Measure 30 iterations after 3 warm-ups per 1/100/10k edits; report p50/p95 pure JS delta build, heap delta, JSON body bytes and request counts. No network timing or production CPU claims. Baseline only, not speed improvement.

## A2 entry gate
All regression gates pass, full reference map reviewed, explicit handling of capability loss and invalid input, exact API version compatibility, no forced full-write fallback for roster; preserve domain RPC and existing UI. A2 requires separate approval. Keep main untouched.

## A2 candidate (not deployed)
Main bridge: roster only uses V2, one authorized capability refresh at unchanged base version, invalid UID/shape rejected; nonroster branches untouched. On uncertain final commit 503/504, a single authorized full read can confirm exact intended state (not request identity); no replay or alternate write. Otherwise original draft remains uncertain. Legacy portal uses a fresh matching version and one UID replace, never full roster store_put. Server Edge compatibility writes validate UIDs; isolated SQL candidate adds same validation at CAS. Existing server old-client write endpoints remain during transition, A3–A7 and deployment approval pending. Durable operation-ID receipts are deferred because they require a separate persistence contract and lifecycle design. No production data/schema changes. Baseline A1 tests pinned to historical commit, A2 tests verify current code. Shared bridge asset version migration across all other pages required before rollout.

A2 follow-up: legacy performance fixture had no UID and falsely expected a successful full write. Preserve its cache/CAS assertions with a valid UID, advertised V2 and real replace operation. Add explicit no-legacy-write assertion. Track authorization epoch throughout roster staging/commit/response and prevent repopulating cleared caches after a permission change. Extend mock edge test for malformed compatibility writes.

## A3 candidate: explicit transport boundary
A2 final CI 48672203386 passed. Isolate generic single-row legacy transport behind a fail-closed roster ID check, including a mismatched patch ID. The current roster and legacy portal remain V2-only; no change to domain RPCs, V1 read delta, or valid education/health legacy writes. Do not remove old server API until A7. Exact source-scope gate and live mock dispatch tests required. Asset version synchronization across all pages remains A6 deployment preparation, since no pages are published in A3. The server candidate and SQL are unchanged.

## A4 linked module validation
A3 all four CI jobs passed. A4 changes tests/docs/workflow only. Apply candidate CAS + actual Delta V2 to disposable database with 10k synthetic workers and linked health, education, accident, penalty, risk fixtures. Check exact post-commit canonical state, unchanged linked source data, stable worker key, statistics parity against reference implementation and stale CAS rejection. Run existing education history projection/concurrency in separate isolated PostgreSQL and existing browser/static module gates. No actual production module interaction tested. A5 reserved for final load measurement.

A4 first run 48673517779: education history passed; linked SQL failed on an overstrict test assertion. Both reference and current statistics derive safety company names from roster, hence newly introduced employer must appear with zero incidents. Keep exact full reference parity, require unchanged safety totals and all previous employer rows, exactly one new zero-count employer, unchanged health/performance, and exactly +1 common education completion. No runtime or SQL production changes.

A4 rerun 48674018343 exposed SQL operator precedence in the new assertion only; explicitly parenthesize JSON extraction and cast the removed key to text. All assertions retained; education-history rerun passed.

## A5 scale and benchmark
A4 final 48674235332 both jobs passed. Compare original CAS (fixture) and candidate in the same disposable PostgreSQL runner, alternating order, 1/100 edits 30 runs each and 10k staged updates 5 runs each after one warmup. Roll back every benchmark, validate exact resulting roster/history and stage cleanup, restore candidate. SQL clock timings exclude HTTP, JSON construction, and client network. Three 25-client mixed rounds verify one winner, one expected CAS conflict and 23 reads each; times include psql connection overhead. Runtime unchanged; no production DB or deployment. Timing differences are measurements rather than an unconditional resource saving claim. Investigate material degradation before deployment.

A5 run 48674773043 all jobs passed, but candidate SQL p50 increased 15.02% (1), 14.93% (100), 7.32% (10k staged total). Remediation: use one grouped expansion of p_items to check UID validity and uniqueness without changing privileges, data contract, CAS, count cap, history or V2 apply checks. Exact source allowlist and differential SQL predicate test added. Re-run the full 130 paired measurements and 25-client workload; no production deploy. Timing gain is not assumed. A6 remains blocked until acceptable measured performance.

A5 second run 48675654957: all gates passed; p50 paired overhead 4.57%, 4.85%, 1.72%. Further optimize by separating the unchanged atomic CAS implementation into a non-exposed schema and invoking it only after the original V2 apply validator. Public legacy CAS retains full grouped UID checks, type validation, and same public signatures and grants. No new public RPC, no client-controlled bypass, no SECURITY DEFINER. Service role already has UPDATE on store (read-only production metadata confirmed); anon/authenticated do not. New schema is candidate-only; production currently does not contain it. Candidate wraps DDL and grants in one transaction. Benchmark restores both original public CAS and original commit function for baseline and both candidate definitions for candidate. Exact code scope, invalid/no-op tests, private schema privilege checks, and existing complete regression required. No deployment. A6 must verify exposed schema settings and migration/rollback plan before any approval.

## A6 preparation
A5 all gates passed at 78c5f5d3 (p50 effectively baseline, 100-change p95 +8.22% remains for repeat measurement). Sync shared asset references and test actual original/candidate Edge source with mock DB, candidate/original SQL contract and rollback/reapply in isolated PostgreSQL. No operation deployment, no main merge. Release checklist in docs/ROSTER_STORAGE_A6_RELEASE.md. A7 withheld.

A6 initial independent platform regression 48677687142 failed only at an assertion hardcoded to the old shared bridge version (20261207-announcements). The admin access and maintenance checks preceding it passed. Replace the obsolete assertion with exact A6 version and cross-page equality; all access/snapshot assertions remain. Add the test path to the existing workflow trigger. No runtime modifications. Re-run both independent and A6 gates.
