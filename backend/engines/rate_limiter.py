"""Pluggable Rate Limiter — Redis-backed when REDIS_URL is configured, safe in-memory sliding window otherwise."""

import logging
import os
import time
from typing import Optional

logger = logging.getLogger("velyrion.ratelimit")

_STRICT_AUTH_LIMITS: dict[str, int] = {
    "/api/auth/login": int(os.getenv("RATE_LIMIT_LOGIN_RPM", "10")),
    "/api/auth/signup": int(os.getenv("RATE_LIMIT_SIGNUP_RPM", "5")),
    "/api/auth/forgot-password": int(os.getenv("RATE_LIMIT_FORGOT_RPM", "5")),
    "/api/auth/send-verification": int(os.getenv("RATE_LIMIT_VERIFY_RPM", "5")),
    "/api/auth/mfa/verify": int(os.getenv("RATE_LIMIT_MFA_RPM", "10")),
}


def resolve_client_ip(xff_header: str, real_ip_header: str, peer_host: Optional[str]) -> str:
    """
    Extract client IP safely without blindly trusting spoofable left-most X-Forwarded-For entries.
    TRUSTED_PROXY_COUNT (default 1) selects the entry added by the outermost trusted reverse proxy.
    """
    trusted_proxies = max(0, int(os.getenv("TRUSTED_PROXY_COUNT", "1")))
    if xff_header and trusted_proxies > 0:
        parts = [p.strip() for p in xff_header.split(",") if p.strip()]
        if parts:
            idx = max(0, len(parts) - trusted_proxies)
            return parts[idx]
    if real_ip_header and trusted_proxies > 0:
        return real_ip_header.strip()
    return peer_host or "unknown"


class RateLimiter:
    def __init__(self, default_rpm: int = 300):
        self.default_rpm = default_rpm
        self._memory_store: dict[str, list[float]] = {}
        self._redis_url = os.getenv("REDIS_URL", "").strip()
        self._redis = None
        self._redis_init_attempted = False

    def limit_for_path(self, path: str) -> tuple[str, int]:
        norm = path.rstrip("/") or "/"
        if norm in _STRICT_AUTH_LIMITS:
            return f"auth:{norm}", _STRICT_AUTH_LIMITS[norm]
        return "global", self.default_rpm

    async def _get_redis(self):
        if self._redis_init_attempted:
            return self._redis
        self._redis_init_attempted = True
        if not self._redis_url:
            return None
        try:
            import redis.asyncio as aioredis
            self._redis = aioredis.from_url(self._redis_url, encoding="utf-8", decode_responses=True)
            logger.info("RateLimiter connected to Redis backend")
        except Exception as exc:
            logger.warning(f"Redis unavailable for rate limiter, using in-memory fallback: {exc}")
            self._redis = None
        return self._redis

    async def allow(self, client_ip: str, path: str, *, window_seconds: int = 60) -> tuple[bool, int]:
        """Return (allowed, limit_rpm)."""
        bucket, limit = self.limit_for_path(path)
        key = f"vlr:rl:{bucket}:{client_ip}"

        r = await self._get_redis()
        if r is not None:
            try:
                now_bucket = int(time.time() // window_seconds)
                redis_key = f"{key}:{now_bucket}"
                count = await r.incr(redis_key)
                if count == 1:
                    await r.expire(redis_key, window_seconds + 5)
                return count <= limit, limit
            except Exception as exc:
                logger.warning(f"Redis rate-limit error (falling back to memory): {exc}")

        now = time.time()
        if len(self._memory_store) > 5000:
            stale = [k for k, ts in self._memory_store.items() if not ts or now - ts[-1] >= window_seconds]
            for k in stale:
                self._memory_store.pop(k, None)

        timestamps = [t for t in self._memory_store.get(key, []) if now - t < window_seconds]
        if len(timestamps) >= limit:
            self._memory_store[key] = timestamps
            return False, limit
        timestamps.append(now)
        self._memory_store[key] = timestamps
        return True, limit

    def reset(self) -> None:
        self._memory_store.clear()
