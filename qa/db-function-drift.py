#!/usr/bin/env python3
"""Rebuild every function from supabase/migrations in a scratch local PostgreSQL database and
compare md5(pg_get_functiondef) and proacl with production.

  1. Export production (read-only) as TSV <regprocedure>\t<md5>\t<proacl or empty>:
       select p.oid::regprocedure::text, md5(pg_get_functiondef(p.oid)), coalesce(p.proacl::text,'')
       from pg_proc p join pg_namespace n on n.oid = p.pronamespace
       where n.nspname not in ('pg_catalog','information_schema','auth','storage','extensions',
         'graphql','graphql_public','realtime','supabase_functions','vault','pgsodium',
         'pgsodium_masks','cron','net','pgbouncer','supabase_migrations','pgmq','pg_toast')
         and p.prokind in ('f','p')
         and not exists (select 1 from pg_depend d where d.classid = 'pg_proc'::regclass
                         and d.objid = p.oid and d.deptype = 'e')
       order by 1;
  2. python3 qa/db-function-drift.py prod.tsv   (PGHOST/PGPORT/PGUSER select the local server)

Only function, grant and revoke statements are replayed (check_function_bodies off), in file-name
order. Exit code 0 only when all functions and privileges match.
"""
import os, re, subprocess, sys, pathlib

ROOT = pathlib.Path(__file__).resolve().parent.parent
KEEP = re.compile(r'^(create\s+(or\s+replace\s+)?(function|procedure)|drop\s+(function|procedure)|'
                  r'alter\s+(function|procedure)|(grant|revoke)\b.*\bon\s+(function|procedure|all\s+functions))', re.I | re.S)


def split(text):
    out, i, n, start = [], 0, len(text), 0
    while i < n:
        c = text[i]
        if text.startswith('--', i):
            j = text.find('\n', i); i = n if j < 0 else j + 1; continue
        if text.startswith('/*', i):
            j = text.find('*/', i + 2); i = n if j < 0 else j + 2; continue
        if c == "'":
            i += 1
            while i < n:
                if text[i] == "'":
                    if i + 1 < n and text[i + 1] == "'": i += 2; continue
                    i += 1; break
                i += 1
            continue
        if c == '"':
            i = text.find('"', i + 1) + 1; continue
        if c == '$':
            m = re.match(r'\$([A-Za-z_][A-Za-z0-9_]*)?\$', text[i:])
            if m:
                i = text.find(m.group(0), i + len(m.group(0))) + len(m.group(0)); continue
        if c == ';':
            out.append(text[start:i + 1]); start = i + 1
        i += 1
    return out


def lead(s):
    while True:
        s = s.lstrip()
        if s.startswith('--'): s = s[s.find('\n') + 1:] if '\n' in s else ''; continue
        if s.startswith('/*'): s = s[s.find('*/') + 2:]; continue
        return s


def psql(db, *args, **kw):
    return subprocess.run(['psql', '-X', '-q', '-d', db, *args], capture_output=True, text=True, **kw)


def load(path):
    d = {}
    for line in open(path, encoding='utf-8'):
        if line.strip():
            parts = (line.rstrip('\n').split('\t') + ['', ''])[:3]
            d[parts[0]] = (parts[1], parts[2])
    return d


def main():
    prod = load(sys.argv[1])
    db = os.environ.get('DRIFT_DB', 'function_drift')
    psql('postgres', '-c', f'drop database if exists {db}', '-c', f'create database {db}')
    setup = ["do $$begin create role anon; exception when others then null; end$$;",
             "do $$begin create role authenticated; exception when others then null; end$$;",
             "do $$begin create role service_role; exception when others then null; end$$;",
             "alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;"]
    schemas = {s.split('.')[0] for s in prod if '.' in s.split('(')[0]}
    setup += [f'create schema if not exists {s};' for s in sorted(schemas)]
    # Row types used as argument types; the tables themselves are not in this folder.
    setup += ['create table if not exists public.she_v24_penalties(id int);', 'set check_function_bodies = off;']
    stmts = []
    for f in sorted((ROOT / 'supabase' / 'migrations').glob('*.sql')):
        for s in split(open(f, encoding='utf-8', newline='').read()):
            t = lead(s)
            if KEEP.match(t): stmts.append(t)
    r = psql(db, input='\n'.join(setup + stmts) + '\n')
    errors = [l for l in r.stderr.splitlines() if 'ERROR' in l and 'does not exist' not in l]
    out = psql(db, '-tA', '-F', '\t', '-c',
               "select p.oid::regprocedure::text, md5(pg_get_functiondef(p.oid)), coalesce(p.proacl::text,'') "
               "from pg_proc p join pg_namespace n on n.oid = p.pronamespace "
               "where n.nspname not in ('pg_catalog','information_schema')").stdout
    repo = {}
    for line in out.splitlines():
        parts = (line.split('\t') + ['', ''])[:3]; repo[parts[0]] = (parts[1], parts[2])
    bad = 0
    for sig in sorted(set(prod) | set(repo)):
        p, q = prod.get(sig), repo.get(sig)
        if p == q: continue
        bad += 1
        what = 'missing in repo' if q is None else 'not in production' if p is None else \
               'body differs' if p[0] != q[0] else f'privileges differ: repo {q[1] or "NULL"} prod {p[1] or "NULL"}'
        print(f'{sig}\t{what}')
    for e in errors: print('SQL', e)
    print(f'# {len(prod)} production functions, {len(prod) - sum(1 for s in prod if prod[s] != repo.get(s))} identical, {bad} differences')
    return 1 if bad or errors else 0


if __name__ == '__main__':
    sys.exit(main())
