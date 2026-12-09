#!/bin/sh
# Runs once inside the postgres container on first start (empty volume only).
set -eu
psql -v ON_ERROR_STOP=1 -U postgres -v owner_pw="$DDSEO_OWNER_PASSWORD" -v app_pw="$DDSEO_APP_PASSWORD" -f /ddseo-sql/00_roles.sql
psql -v ON_ERROR_STOP=1 -U postgres -c "CREATE DATABASE ddseo OWNER ddseo_owner"
psql -v ON_ERROR_STOP=1 -U postgres -d ddseo -c "CREATE EXTENSION IF NOT EXISTS pgcrypto"
