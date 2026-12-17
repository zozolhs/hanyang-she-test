# perf-lab (isolated performance lab)

Isolated load / data-scale lab for the 2026-12-17 optimization project.

- `prod-schema-20261217.sql`: schema-only snapshot of the production database
  (public + she_* schemas: tables, functions, constraints, indexes, RLS policies,
  triggers, grants). Generated read-only from the catalog. **No data.**
  Used to build a Supabase preview branch with the same schema as production.
- Everything in this folder targets the throwaway preview branch only, never production.
