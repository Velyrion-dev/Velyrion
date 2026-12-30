"""Shared pytest fixtures — reset in-memory rate-limit buckets between isolated test functions."""

import sys
from pathlib import Path

import pytest

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))


@pytest.fixture(autouse=True)
def _reset_rate_limiter_between_tests():
    try:
        from main import rate_limiter
        rate_limiter.reset()
    except Exception:
        pass
    yield
