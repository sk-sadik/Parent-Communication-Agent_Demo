from collections import defaultdict, deque
import time
from threading import Lock

from fastapi import HTTPException, Request, status

from app.config import settings


class LoginRateLimiter:
    """In-memory sliding-window rate limiter for login attempts."""

    def __init__(self) -> None:
        self._attempts: dict[str, deque[float]] = defaultdict(deque)
        self._lock = Lock()

    def reset(self) -> None:
        with self._lock:
            self._attempts.clear()

    def check_and_record(self, key: str) -> None:
        now = time.monotonic()
        window = settings.login_rate_limit_window_seconds
        limit = settings.login_rate_limit_max

        with self._lock:
            bucket = self._attempts[key]
            cutoff = now - window
            while bucket and bucket[0] <= cutoff:
                bucket.popleft()

            if len(bucket) >= limit:
                retry_after = max(1, int(window - (now - bucket[0])))
                raise HTTPException(
                    status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                    detail="Too many login attempts. Please wait before trying again.",
                    headers={"Retry-After": str(retry_after)},
                )

            bucket.append(now)


login_rate_limiter = LoginRateLimiter()


def enforce_login_rate_limit(request: Request, email: str | None = None) -> None:
    client_host = request.client.host if request.client else "unknown"
    key = f"{client_host}:{(email or '').strip().lower()}"
    login_rate_limiter.check_and_record(key)
