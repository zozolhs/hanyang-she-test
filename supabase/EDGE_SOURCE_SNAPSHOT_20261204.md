# Deployed Edge Function source snapshot — 2026-12-04

Source only: copied from the deployed project, not a deployment or a database migration. No credentials, environment values, or user records are included. Existing opaque-session checks remain authoritative. Closed QA endpoints return HTTP 410 and must not be reactivated automatically.

| Function | Deployed version | Gateway JWT verification |
|---|---:|---|
| she-v24-auth | 26 | false |
| she-v24-community | 5 | false |
| she-v24-data | 7 | false |
| she-v24-extension | 13 | false |
| she-v24-extension-v2 | 4 | false |
| she-v24-final-permission-qa-20261203 | 4 | false |
| she-v24-isolated-browser-load-20261203 | 2 | false |
| she-v24-isolated-browser-retest-20261203 | 2 | false |
| she-v24-isolated-qa-20261203 | 4 | false |
| she-v24-nonconformity | 4 | false |
| she-v24-nonconformity-v2 | 2 | false |
| she-v24-notices | 2 | false |
| she-v24-performance | 1 | false |
| she-v24-permission-v2 | 1 | false |
| she-v24-recurrence | 2 | false |
| she-v24-recurrence-v2 | 2 | false |
| she-v24-site-standards | 3 | false |
| she-v24-statistics | 2 | false |
| she-v24-store | 26 | false |

Do not redeploy all functions from this snapshot indiscriminately; compare live versions and validate security and regression checks first. Database migration history and environment settings are separate from function source synchronization.
