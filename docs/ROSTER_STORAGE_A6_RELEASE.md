# A6 release readiness (NOT deployment approval)
A5 run 48676679635: all jobs success. Paired p50 delta -0.09%, +0.02%, -1.15%; 100-change p95 +8.22%, residual tail variation requires independent confirmation (the same complete paired benchmark runs in A6). Do not claim guaranteed production latency/CPU savings. 25 clients x 3, 0 unexpected errors. A6 is preparation only, not release.

## Scope
20 HTML files: version strings only, exactly identical markup/behavior otherwise. Existing static asset names and non-roster writes unchanged. No server deployment, data change, or main merge. Existing clients retain compatibility API during transition. A7 legacy API closure is separately gated.

## Approval gates before any real release
- Verify current main and deployed store/auth/extension source and RPC definitions/grants against expected baselines; stop on mismatch.
- Verify private schema absent before first application, not in PostgREST exposed schemas, no unexpected grants/default privileges. Read-only metadata checks plus dashboard configuration if not observable by SQL. Do not use SECURITY DEFINER.
- Confirm independently restated p95 results; investigate material repeatable regression instead of repeatedly sampling until favorable. Verify backup availability and recovery in isolated environment, and establish actual deployment owner and quiet maintenance window.
- Verify source scope, old/new Edge contract, original/candidate SQL and rollback, full UI regression, 10k/25 trial. Actual APK and production authenticated read/write smoke remain explicit approval gates.

## Deployment order, after explicit approval only
1. Freeze candidate SHA and back up current deployed Edge source, current database function definitions/grants, and recovery point. Verify no ongoing writes before migration; preserve current data.
2. Apply candidate SQL transaction first; retain legacy API and exact public signatures. Verify service-only grants and nonexposed private schema. Abort on unexpected schema collision or lock contention.
3. Deploy store Edge candidate; no changes to extension/auth. Old and new clients still supported with valid data. Verify auth/permissions and synthetic isolated compatibility.
4. Publish HTML and static JS together by approved merge. Confirm all 20 versioned assets, browser caches, role-specific read paths, education/health linkage. Do not force logout or erase unsaved edits.
5. Monitor existing logs/counters and approved limited smoke; compare p50/p95, errors, transfer, CPU/memory separately. Stop on data mismatch, permission bypass, failed valid save or material repeatable slowdown. No operational mass synthetic writes.

## Rollback
Stop new release and user writes if needed; restore previous frontend and Edge from pinned baseline. Candidate rollback SQL restores original public functions and grants in a transaction and drops only the introduced helper/schema (RESTRICT, no CASCADE). Test in disposable SQL before use. Rollback must not restore an old business snapshot or remove newly committed records. If schema contains unexpected objects or live definitions differ, stop rather than running rollback blindly. Previous frontend may have legacy capacity limits, so retain maintenance guidance and drafts if reverting. Recovery of any specific corrupt row requires separate incident review and approval.
