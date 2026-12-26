#!/bin/bash
# mkdb.sh name workers risk events nc health users
export PGHOST=/tmp PGPORT=55432 PGUSER=postgres
psql -Xq -d postgres -c "drop database if exists $1 with (force)" -c "create database $1 template lab_base"
node /opt/lab/users.mjs $1 ${7:-105}
psql -Xq -d $1 -f /opt/lab/work/seed2.sql; psql -XAt -d $1 -c "select lab.seed($2,$3,$4,$5,$6)" -c "vacuum analyze"
