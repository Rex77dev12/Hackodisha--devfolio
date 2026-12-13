# ORYN developer commands. Run from this folder. Needs uv.
.PHONY: install run run-vision test test-ui lint eval fixtures clean

install:
	cd backend && uv sync

run:
	cd backend && uv run uvicorn app.main:app --host 127.0.0.1 --port 8000

# Loads ANTHROPIC_API_KEY from .env (never commit .env)
run-vision:
	cd backend && uv sync --extra vision && set -a && . ../.env && set +a && \
		uv run uvicorn app.main:app --host 127.0.0.1 --port 8000

test:
	cd backend && uv run pytest

# Page helpers. Needs Node 22 or newer, no packages.
test-ui:
	node --test frontend_tests/core.test.mjs

lint:
	cd backend && uv run ruff check app tests ../scripts

eval:
	cd backend && uv run python ../scripts/run_eval.py

fixtures:
	cd backend && uv run python ../scripts/make_fixtures.py

clean:
	rm -rf backend/.pytest_cache backend/.ruff_cache
