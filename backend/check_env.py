"""Pre-flight Environment & Neon Connectivity Check.

Run inside backend/:
    python check_env.py
"""

import asyncio
import os
import sys
from sqlalchemy import text
import env_config
from database import DATABASE_URL, engine


async def main() -> int:
    print(f"=== VELYRION Pre-Flight Check (ENV={env_config.ENV_NAME}) ===")

    # 1. Database connectivity check
    db_type = "postgresql" if "postgresql" in DATABASE_URL else "sqlite"
    print(f"[DB] Dialect: {db_type}")
    if env_config.IS_STRICT and db_type != "postgresql":
        print(f"[WARN] {env_config.ENV_NAME} is using SQLite! Set DATABASE_URL to Neon PostgreSQL.")

    try:
        async with engine.connect() as conn:
            await conn.execute(text("SELECT 1"))
        print("[OK] Database connection succeeded (SELECT 1).")
    except Exception as exc:
        print(f"[FAIL] Database connection failed: {exc}")
        return 1
    finally:
        await engine.dispose()

    # 2. JWT secret check
    jwt_secret = os.getenv("JWT_SECRET", "").strip()
    if not jwt_secret:
        msg = "JWT_SECRET is missing!"
        if env_config.IS_STRICT:
            print(f"[FAIL] {msg} Required in {env_config.ENV_NAME}.")
            return 1
        print(f"[WARN] {msg} (dev fallback active)")
    elif len(jwt_secret) < 32:
        print("[WARN] JWT_SECRET is shorter than 32 characters; recommend >= 32 random chars.")
    else:
        print("[OK] JWT_SECRET configured.")

    # 3. CORS & Frontend URL
    cors = os.getenv("CORS_ORIGINS", "").strip()
    frontend_url = os.getenv("FRONTEND_URL", "").strip()
    print(f"[INFO] CORS_ORIGINS: {cors or '(default origins)'}")
    print(f"[INFO] FRONTEND_URL: {frontend_url or '(default https://velyrion.com)'}")

    # 4. SMTP & Google OAuth
    smtp_host = os.getenv("SMTP_HOST", "").strip()
    google_id = os.getenv("GOOGLE_CLIENT_ID", "").strip()
    print(f"[INFO] SMTP Email: {'configured (' + smtp_host + ')' if smtp_host else 'not configured (optional)'}")
    print(f"[INFO] Google SSO: {'configured' if google_id else 'not configured (optional)'}")

    print("=== Pre-flight complete ===")
    return 0


if __name__ == "__main__":
    sys.exit(asyncio.run(main()))
