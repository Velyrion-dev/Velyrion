"""Environment Configuration — strict separation for dev, uat, and prod."""

import os
from pathlib import Path

try:
    from dotenv import load_dotenv
    _backend_env = Path(__file__).resolve().parent / ".env"
    _root_env = Path(__file__).resolve().parent.parent / ".env"
    if _backend_env.exists():
        load_dotenv(_backend_env, override=False)
    elif _root_env.exists():
        load_dotenv(_root_env, override=False)
except ImportError:
    pass


def normalize_env(raw: str | None = None) -> str:
    val = (raw or os.getenv("ENV") or os.getenv("RAILWAY_ENVIRONMENT") or "development").strip().lower()
    if val in ("production", "prod"):
        return "prod"
    if val in ("uat", "staging"):
        return "uat"
    return "dev"


ENV_NAME: str = normalize_env()
IS_DEV: bool = ENV_NAME == "dev"
IS_UAT: bool = ENV_NAME == "uat"
IS_PROD: bool = ENV_NAME == "prod"
# Both UAT and Prod enforce strict auth, CORS, security headers, and non-destructive DB startup
IS_STRICT: bool = IS_UAT or IS_PROD
