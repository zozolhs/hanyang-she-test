# A7 strict closure candidate — NOT deployment authorization

A6 pinned compatibility release: 106e8d1cca00b7a9509efe62554b2cee5f421776. A6 48678241437 and 48678241389 both succeeded. Final paired repeat: 1/100/10000 p50 -0.64%/-0.19%/+2.23%; p95 -0.69%/+6.48%/+6.53%; earlier independent A6 run p95 +0.36%/-0.33%/+1.13%. Treat these as variable CI timing observations, not proof of zero overhead in production. Verify actual production latency after separately approved rollout; stop on material repeatable degradation.

A7 deliberately lives on a separate development branch. The committed Edge function remains the A6 compatibility version. A two-line exact patch is applied ONLY to a disposable CI checkout and reverted at the end. The patch returns 426 for authorized legacy roster store_put/store_patch before mutation; unauthorized attempts keep existing 403/401. No automatic replay, data migration, production changes, or force logout. Education/health generic save and education completion transaction retained, V2 read/write and staged workflow untouched. Server-only database CAS functions retain their A6 privileges and implementation for internal compatibility: this closes application HTTP legacy roster mutation routes, not trusted service-role database access. No direct public RPC grant. No global blocking of generic store actions or read-delta protocols.

## Production prerequisites (all remain pending)
1. Explicit approval for A6 deployment, private schema configuration confirmation, backup/recovery verification, rollout plan and quiet window.
2. After approved A6 deployment, validate actual authorized PC/mobile/APK workflows and old-tab drafts. Confirm clients are on the new bridge and old-client usage has ceased using permitted logs or a separately approved observation plan; do not infer adoption from test coverage.
3. Verify no direct supported application dependency on the two legacy roster HTTP routes; confirm education/iris/health/linked features with actual approved smoke.
4. Explicit separate approval for A7 activation; pin the exact tested patch and A6 Edge release SHA. Do not activate if any supported client still needs the legacy path.
5. Rollback restores A6-compatible Edge source only, not a stale database snapshot. Verify current state and keep user edits; no data deletion.

A7 CI covers isolated actual transpiled handler comparisons, client mock browser and real disposable PostgreSQL separately. It is not an end-to-end live production test. No deployed system changes.
