#!/usr/bin/env bash
# Optional: runs schema.sql + the behaviour tests against a throw-away local Postgres.
# Needs a running Postgres you can connect to. Usage: PGHOST=/tmp PGPORT=55432 PGUSER=postgres ./run.sh
set -e
P="psql -d postgres -q"
psql -d postgres -qc "drop database if exists bh_test" -c "create database bh_test"
psql -d bh_test -q -f "$(dirname "$0")/supabase_shim.sql" 2>/dev/null
psql -d bh_test -q -v ON_ERROR_STOP=1 -f "$(dirname "$0")/../database/schema.sql" 2>/dev/null
psql -d bh_test -f "$(dirname "$0")/schema_test.sql" 2>&1 | grep -E "PASS|FAIL|ERROR|==" | sed -E 's/psql:[^ ]+ //; s/^NOTICE:  //'
