-- Run as a superuser against each database once, before `alembic upgrade`.
-- Extensions live in their own schema so the test fixture that drops and
-- recreates `public` does not destroy them.
create schema if not exists extensions;
create extension if not exists vector schema extensions;
create extension if not exists pg_trgm schema extensions;
grant usage on schema extensions to :app_user, :test_user;
alter role :app_user set search_path = "$user", public, extensions;
alter role :test_user set search_path = "$user", public, extensions;
