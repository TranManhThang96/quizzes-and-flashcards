# Local development shortcuts: the API, worker and web run on the host; the
# database and Redis come from the shared Docker stack in ../vps-script/infra.
# Production deploy lives in deploy/docker-compose.yml.
# Run `make` or `make help` for the target list.
SHELL := /bin/bash

# Local database credentials. Copy .env.example to .env (gitignored) once;
# the passwords are printed by `make db-create` in the shared infra stack.
-include .env

DB_HOST ?= 127.0.0.1
DB_PORT ?= 5432
DB_USER ?= quizz
DB_PASSWORD ?=
DB_NAME ?= quizz
TEST_DB_USER ?= quizz_test
TEST_DB_PASSWORD ?= $(DB_PASSWORD)
TEST_DB_NAME ?= quizz_test

# Container of the shared Postgres; used by db-check/db-shell/reset-db only.
SHARED_PG_CONTAINER ?= shared-postgres

APP_HOST ?= 127.0.0.1
APP_PORT ?= 8000
WEB_PORT ?= 8088
APP_ORIGIN ?= http://$(APP_HOST):$(WEB_PORT)
ADMIN_USER ?= admin

# The app reads configuration from the environment only (no .env file).
export QUIZZ_DATABASE_URL := postgresql+psycopg://$(DB_USER):$(DB_PASSWORD)@$(DB_HOST):$(DB_PORT)/$(DB_NAME)
export QUIZZ_TEST_DATABASE_URL := postgresql+psycopg://$(TEST_DB_USER):$(TEST_DB_PASSWORD)@$(DB_HOST):$(DB_PORT)/$(TEST_DB_NAME)

ifneq ($(strip $(ADMIN_PASSWORD)),)
export QUIZZ_ADMIN_PASSWORD := $(ADMIN_PASSWORD)
endif

.PHONY: help install hooks install-e2e db-check db-shell reset-db \
	migrate admin api worker web build-web preview test test-backend test-web \
	check check-backend check-web e2e openapi precommit db-extensions

help:
	@echo "Local development (app on the host, Postgres/Redis from the shared stack)"
	@echo ""
	@echo "  make install       cài backend (uv sync) và web (pnpm install)"
	@echo "  make db-check      kiểm tra kết nối Postgres dùng chung + database test"
	@echo "  make db-extensions cài pgvector + pg_trgm (một lần, cần superuser)"
	@echo "  make migrate       chạy alembic upgrade head"
	@echo "  make admin         tạo tài khoản admin (ADMIN_USER, ADMIN_PASSWORD tuỳ chọn)"
	@echo "  make api           chạy FastAPI ở 127.0.0.1:$(APP_PORT)"
	@echo "  make web           chạy Vite ở $(APP_ORIGIN)"
	@echo "  make worker        chạy worker sinh nội dung"
	@echo ""
	@echo "  make test          test backend + web"
	@echo "  make check         lint/typecheck/build backend + web"
	@echo "  make e2e           build + preview rồi chạy Playwright"
	@echo "  make db-shell      psql vào database $(DB_NAME)"
	@echo "  make reset-db      xoá schema database $(DB_NAME) rồi migrate lại"

install:
	uv sync --project backend
	pnpm --dir web install --frozen-lockfile

hooks:
	uv run --project backend pre-commit install

install-e2e:
	pnpm --dir web exec playwright install chromium

# --- Shared infrastructure ----------------------------------------------------

db-check:
	cd backend && uv run python -m scripts.check_shared_db

# One-time superuser bootstrap: pgvector + pg_trgm live in the `extensions`
# schema so dropping `public` in tests does not remove them.
db-extensions:
	docker exec -i $(SHARED_PG_CONTAINER) psql -U postgres -v ON_ERROR_STOP=1 \
	  -d $(DB_NAME) -v app_user=$(DB_USER) -v test_user=$(TEST_DB_USER) \
	  -f - < deploy/extensions.sql
	docker exec -i $(SHARED_PG_CONTAINER) psql -U postgres -v ON_ERROR_STOP=1 \
	  -d $(TEST_DB_NAME) -v app_user=$(DB_USER) -v test_user=$(TEST_DB_USER) \
	  -f - < deploy/extensions.sql

db-shell:
	docker exec -it $(SHARED_PG_CONTAINER) psql -U $(DB_USER) -d $(DB_NAME)

# Drops every table in the app database, then rebuilds it from the migrations.
# The database and user stay, so the credentials in .env keep working.
reset-db:
	@echo "Xoá toàn bộ schema trong $(DB_NAME) (không hoàn tác được)..."
	docker exec -i $(SHARED_PG_CONTAINER) psql -v ON_ERROR_STOP=1 -U $(DB_USER) -d $(DB_NAME) \
	  -c "drop schema public cascade" -c "create schema public"
	@$(MAKE) --no-print-directory migrate

# --- Application -------------------------------------------------------------

migrate: db-check
	cd backend && uv run alembic upgrade head

admin: db-check
	cd backend && uv run python -m app.cli create-admin --username $(ADMIN_USER)

api: export QUIZZ_APP_ORIGIN := $(APP_ORIGIN)
api: export QUIZZ_ENVIRONMENT := dev
api: export QUIZZ_COOKIE_SECURE := false
api: db-check
	cd backend && uv run uvicorn app.main:create_app --factory --reload \
	  --host $(APP_HOST) --port $(APP_PORT)

worker: export QUIZZ_ENVIRONMENT ?= dev
worker: export QUIZZ_LLM_BASE_URL ?= http://127.0.0.1:9/v1
worker: export QUIZZ_LLM_API_KEY ?= local
worker: export QUIZZ_LLM_MODEL ?= local
worker: db-check
	cd backend && uv run python -m app.worker

web:
	pnpm --dir web run dev --host $(APP_HOST) --port $(WEB_PORT) --strictPort

build-web:
	pnpm --dir web run build

preview: build-web
	pnpm --dir web exec vite preview --host $(APP_HOST) --port $(WEB_PORT) --strictPort

# --- Checks ------------------------------------------------------------------

test: test-backend test-web

test-backend: db-check
	cd backend && uv run pytest -q --no-header -p no:cacheprovider

test-web:
	pnpm --dir web test

check: check-backend check-web

check-backend:
	cd backend && uv run ruff check . && uv run ruff format --check . && uv run mypy

check-web:
	pnpm --dir web run typecheck && pnpm --dir web test && pnpm --dir web run build \
	  && pnpm --dir web run check:contract && pnpm --dir web run check:api

e2e:
	E2E_BASE_URL=$(APP_ORIGIN) E2E_WEB_HOST=$(APP_HOST) E2E_WEB_PORT=$(WEB_PORT) \
	  E2E_API_HEALTH=http://$(APP_HOST):$(APP_PORT)/api/health \
	  scripts/e2e-local.sh $(E2E_ARGS)

openapi:
	cd backend && uv run python -m scripts.export_openapi

precommit:
	uv run --project backend pre-commit run --all-files
