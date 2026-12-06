import time
from threading import Lock


class AuthRateLimiter:
    def __init__(self, max_attempts: int = 5, window_seconds: int = 60):
        self.max_attempts = max_attempts
        self.window_seconds = window_seconds
        self._attempts = {}
        self._lock = Lock()

    def allow(self, key: str) -> bool:
        now = time.time()
        norm_key = (key or "").strip().lower()
        with self._lock:
            if len(self._attempts) > 1000:
                expired = [
                    k for k, stamps in self._attempts.items()
                    if not any(now - s < self.window_seconds for s in stamps)
                ]
                for k in expired:
                    del self._attempts[k]

            bucket = self._attempts.setdefault(norm_key, [])
            bucket[:] = [stamp for stamp in bucket if now - stamp < self.window_seconds]

            if len(bucket) >= self.max_attempts:
                return False

            bucket.append(now)
            return True
