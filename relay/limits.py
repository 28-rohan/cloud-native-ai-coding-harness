"""Conservative worker-side reservations shared across processes via SQL."""

import os

from sqlalchemy import Column, Integer, String, update
from sqlalchemy.exc import IntegrityError

from .store import Base, Session, now


class Bucket(Base):
    __tablename__ = "reservations"
    key = Column(String, primary_key=True)
    units = Column(Integer, nullable=False)


def reserve(items):
    """Claims all limits together. A failed request still consumes its reservation."""
    with Session.begin() as s:
        reserve_in(s, items)


def reserve_in(s, items):
    for name, quantity, limit in sorted(items):
        if quantity <= 0 or quantity > limit:
            raise ValueError("Insufficient allowance for " + name.split(":")[0])
        if not s.get(Bucket, name):
            try:
                with s.begin_nested():
                    s.add(Bucket(key=name, units=0))
                    s.flush()
            except IntegrityError:
                pass
        q = (
            update(Bucket)
            .where(Bucket.key == name, Bucket.units <= limit - quantity)
            .values(units=Bucket.units + quantity)
        )
        if s.execute(q).rowcount != 1:
            raise ValueError("Allowance exhausted for " + name.split(":")[0])


def budget(provider, estimate, rid=None):
    m = int(now() // 60)
    prefix = provider.upper()
    reserve(
        [
            (f"requests:{provider}:{m}", 1, int(os.getenv(prefix + "_RPM", "15"))),
            (
                f"tokens:{provider}:{m}",
                estimate,
                int(os.getenv(prefix + "_TPM", "100000")),
            ),
            (
                f"daily:{provider}:{m // 1440}",
                estimate,
                int(os.getenv(prefix + "_DAILY_TOKENS", "0")),
            ),
        ]
        + (
            [
                (
                    "run-tokens:" + rid,
                    estimate,
                    int(os.getenv("RUN_TOKEN_LIMIT", "18000")),
                ),
                ("run-calls:" + rid, 1, int(os.getenv("RUN_CALL_LIMIT", "5"))),
            ]
            if rid
            else []
        )
    )


def overview():
    day = int(now() // 86400)

    def meter(k, limit):
        row = s.get(Bucket, k)
        used = row.units if row else 0
        return dict(used=used, limit=limit, left=max(0, limit - used))

    with Session() as s:
        return dict(
            tasks=meter(f"cloud:{day}", int(os.getenv("DAILY_CLOUD_TASKS", "1"))),
            starts=meter(
                f"sandboxes:{day}", int(os.getenv("DAILY_SANDBOX_STARTS", "0"))
            ),
            providers={
                k: meter(
                    f"daily:{k}:{day}", int(os.getenv(k.upper() + "_DAILY_TOKENS", "0"))
                )
                for k in ("gemini", "anthropic", "openai")
            },
            tokens=int(os.getenv("RUN_TOKEN_LIMIT", "18000")),
            calls=int(os.getenv("RUN_CALL_LIMIT", "5")),
            seconds=int(os.getenv("SANDBOX_SECONDS", "120")),
            batch=int(os.getenv("CLOUD_BATCH_LIMIT", "1")),
        )


def sandbox_budget():
    reserve(
        [
            (
                f"sandboxes:{int(now() // 86400)}",
                1,
                int(os.getenv("DAILY_SANDBOX_STARTS", "0")),
            )
        ]
    )
