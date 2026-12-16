#!/usr/bin/env python3
"""Verify supabase/live-snapshot function snapshots.

Parses every `-- BEGIN <sig> md5=<hash>` / `-- END <sig>` block, recomputes
md5 of the definition text (everything after the BEGIN line up to, not
including, the line holding only ';') and compares it with the recorded hash.

Prints `<sig>\t<md5>` per function so the list can be diffed against:

  select p.oid::regprocedure::text, md5(pg_get_functiondef(p.oid))
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' order by 1;

Optional: pass a TSV file of `<sig>\t<md5>` (for example exported from the
query above) with --expected to compare against production directly.

Exit code 0 only if every block matches.
"""
import argparse
import hashlib
import pathlib
import re
import sys

DEFAULT = pathlib.Path(__file__).resolve().parent.parent / 'supabase' / 'live-snapshot' / '20261216_functions_missing_from_repo.sql'
BEGIN = re.compile(r'^-- BEGIN (.+) md5=([0-9a-f]{32})\n', re.M)


def parse(text):
    blocks = []
    for m in BEGIN.finditer(text):
        sig, recorded = m.group(1), m.group(2)
        end_marker = f'-- END {sig}\n'
        end = text.find(end_marker, m.end())
        if end < 0:
            raise SystemExit(f'missing END marker for {sig}')
        body = text[m.end():end]
        cut = body.rfind('\n;\n')
        if cut < 0:
            raise SystemExit(f'missing terminating ; line for {sig}')
        definition = body[:cut + 1]
        blocks.append((sig, recorded, hashlib.md5(definition.encode('utf-8')).hexdigest()))
    return blocks


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('file', nargs='?', default=str(DEFAULT))
    ap.add_argument('--expected', help='TSV of <sig>\\t<md5> from production')
    args = ap.parse_args()

    # newline='' keeps CRLF inside function bodies intact.
    with open(args.file, encoding='utf-8', newline='') as f:
        text = f.read()
    blocks = parse(text)
    expected = {}
    if args.expected:
        with open(args.expected, encoding='utf-8') as f:
            for line in f:
                if line.strip():
                    sig, h = line.rstrip('\n').split('\t')[:2]
                    expected[sig] = h

    bad = 0
    for sig, recorded, actual in blocks:
        status = 'OK' if recorded == actual else 'MISMATCH'
        if expected:
            if expected.get(sig) != actual:
                status = 'PROD-MISMATCH' if sig in expected else 'NOT-IN-EXPECTED'
        if status != 'OK':
            bad += 1
        print(f'{sig}\t{actual}\t{status}')
    if expected:
        missing = sorted(set(expected) - {b[0] for b in blocks})
        for sig in missing:
            print(f'{sig}\t-\tMISSING-FROM-FILE')
        bad += len(missing)
    print(f'# {len(blocks) - bad if bad <= len(blocks) else 0}/{len(blocks)} blocks OK', file=sys.stderr)
    return 1 if bad else 0


if __name__ == '__main__':
    sys.exit(main())
