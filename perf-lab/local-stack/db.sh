#!/bin/bash
# start PG16 on 55432 (prod-like Micro memory settings)
set -e
B=/usr/lib/postgresql/16/bin; D=/opt/lab/pg
id pgtest >/dev/null 2>&1 || useradd -m pgtest
if [ ! -d $D ]; then mkdir -p $D; chown pgtest $D; su pgtest -c "$B/initdb -D $D -U postgres --auth=trust -E UTF8 --locale=C.UTF-8 >/dev/null"; 
cat >> $D/postgresql.conf <<C
port=55432
unix_socket_directories='/tmp'
shared_buffers=256MB
work_mem=3500kB
effective_cache_size=768MB
max_connections=60
maintenance_work_mem=64MB
random_page_cost=1.1
jit=off
max_parallel_workers_per_gather=1
shared_preload_libraries='pg_stat_statements'
pg_stat_statements.track=all
track_io_timing=on
log_temp_files=0
C
fi
su pgtest -c "$B/pg_ctl -D $D -l /tmp/pg.log -w start" || true
