import os

# app.config requires a Groq key at import time; tests never call Groq.
os.environ.setdefault("GROQ_API_KEY", "test-key")

# A signing key strong enough for app.api.security to accept, so tests can
# issue tokens. Tests for weak keys override it per test.
os.environ.setdefault("JWT_SECRET", "test-only-jwt-secret-0123456789abcdef")
