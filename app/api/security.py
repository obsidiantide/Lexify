"""Password hashing, JWT issuing and webhook checks for the web platform.

Hashing uses PBKDF2-HMAC-SHA256 from the standard library, so no additional
dependency (bcrypt/argon2) is required. Stored format:

    pbkdf2_sha256$<iterations>$<salt_hex>$<hash_hex>
"""

import hashlib
import hmac
import os
import time

from jose import jwt

from app.config import settings

ALGORITHM = "HS256"

# Secrets that have been published in this repository (the old config default
# and the .env.example value). Anyone can read them, so a token signed with
# one proves nothing about who made it.
PUBLIC_PLACEHOLDER_SECRETS = frozenset({"supersecretkeyforjwt", "change-me-in-production"})
# HS256 is only as strong as its key; 32 characters of random text is well
# past guessing range and is what `secrets.token_urlsafe(32)` gives.
MIN_JWT_SECRET_LENGTH = 32
TOKEN_TTL_SECONDS = 60 * 60 * 24 * 30  # 30 days

_ITERATIONS = 200_000
_PREFIX = "pbkdf2_sha256"


def hash_password(password: str) -> str:
    """Hash a plaintext password with a fresh random salt."""
    salt = os.urandom(16)
    digest = hashlib.pbkdf2_hmac("sha256", password.encode(), salt, _ITERATIONS)
    return f"{_PREFIX}${_ITERATIONS}${salt.hex()}${digest.hex()}"


def verify_password(password: str, stored: str | None) -> bool:
    """Constant-time check of a plaintext password against a stored hash."""
    if not stored:
        return False
    try:
        prefix, iterations, salt_hex, digest_hex = stored.split("$")
        if prefix != _PREFIX:
            return False
        digest = hashlib.pbkdf2_hmac(
            "sha256", password.encode(), bytes.fromhex(salt_hex), int(iterations)
        )
    except (ValueError, TypeError):
        return False
    return hmac.compare_digest(digest.hex(), digest_hex)


class JwtSecretNotConfigured(RuntimeError):
    """JWT_SECRET is missing, public or too short, so tokens cannot be trusted."""


def jwt_secret_problem(secret: str | None) -> str | None:
    """Why *secret* must not sign tokens, or ``None`` when it is fit to use."""
    if not secret:
        return "JWT_SECRET is not set"
    if secret in PUBLIC_PLACEHOLDER_SECRETS:
        return "JWT_SECRET is a placeholder published in this repository"
    if len(secret) < MIN_JWT_SECRET_LENGTH:
        return f"JWT_SECRET is shorter than {MIN_JWT_SECRET_LENGTH} characters"
    return None


def jwt_signing_key() -> str:
    """The configured JWT secret, or :class:`JwtSecretNotConfigured`.

    Signing and verifying both go through here, so a weak secret can neither
    issue a token nor accept one: the API fails closed instead of letting
    anyone who read the placeholder sign in as any user.
    """
    problem = jwt_secret_problem(settings.jwt_secret)
    if problem:
        raise JwtSecretNotConfigured(problem)
    return settings.jwt_secret


def webhook_rejection_status(
    provided: str | None, *, expected: str | None, bot_mode: str
) -> int | None:
    """HTTP status to refuse a ``/webhook`` request with, or ``None`` to accept it.

    Telegram proves a request is its own only through the secret token it
    was given in ``set_webhook``. Without that check anyone could POST an
    Update that claims to come from any Telegram user.
    """
    # In polling mode Telegram never calls this endpoint, so every request
    # to it is forged.
    if bot_mode != "webhook":
        return 404
    if not expected or provided is None:
        return 401
    if not hmac.compare_digest(provided.encode(), expected.encode()):
        return 401
    return None


def create_access_token(user_id: int) -> str:
    """Issue a JWT identifying a user by their internal database id."""
    payload = {
        "sub": str(user_id),
        "uid": user_id,
        "iat": int(time.time()),
        "exp": int(time.time()) + TOKEN_TTL_SECONDS,
    }
    return jwt.encode(payload, jwt_signing_key(), algorithm=ALGORITHM)
