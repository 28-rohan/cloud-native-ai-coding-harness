"""Durable run state. A run's lease is also its fencing token."""

import hashlib
import json
import os
import re
import time
import uuid
from pathlib import Path

from cryptography.fernet import Fernet
from sqlalchemy import (
    Column,
    Float,
    ForeignKey,
    Integer,
    String,
    Text,
    create_engine,
    delete,
    event,
    select,
    update,
)
from sqlalchemy.orm import declarative_base, sessionmaker

ROOT = Path(__file__).resolve().parent.parent
DATA = Path(os.environ.get("RELAY_DATA", ROOT / ".relay"))
DATA.mkdir(parents=True, exist_ok=True)
URL = os.getenv("DATABASE_URL", f"sqlite:///{DATA / 'relay.db'}")
engine = create_engine(
    URL,
    pool_pre_ping=True,
    **(
        {"connect_args": {"timeout": 30, "check_same_thread": False}}
        if URL.startswith("sqlite")
        else {"pool_size": 12, "max_overflow": 30}
    ),
)
if URL.startswith("sqlite"):

    @event.listens_for(engine, "connect")
    def configure(db, _):
        db.execute("PRAGMA journal_mode=WAL")
        db.execute("PRAGMA foreign_keys=ON")
        db.execute("PRAGMA secure_delete=ON")


Session = sessionmaker(engine, expire_on_commit=False)
Base = declarative_base()
now = time.time


def uid():
    return uuid.uuid4().hex


def digest(text):
    return hashlib.sha256(text.encode()).hexdigest()


def scrub(text):
    text = re.sub(r"[\x00-\x08\x0b-\x1f\x7f]", "", str(text))
    return re.sub(
        r'(?i)(?:gh[pousr]_|github_pat_|sk-|AIza)[\w-]{12,}|(?:authorization|password|secret|token|api[_-]?key)[\s"\\:=]+[^\s,]{4,}',
        "[redacted]",
        text,
    )


def cipher():
    key = os.environ.get("RELAY_KEY")
    if not key:
        raise ValueError("Configure RELAY_KEY for GitHub sign-in")
    return Fernet(key)


def encrypt(v):
    return cipher().encrypt(v.encode()).decode()


def decrypt(v):
    return cipher().decrypt(v).decode()


class Run(Base):
    __tablename__ = "runs"
    id = Column(String, primary_key=True, default=uid)
    batch = Column(String, index=True)
    owner = Column(String, index=True)
    repo = Column(String)
    rev = Column(String)
    ref = Column(String)
    task = Column(Text)
    lang = Column(String)
    private = Column(Integer, default=0)
    mode = Column(String)
    provider = Column(String)
    model = Column(String)
    state = Column(String, default="queued", index=True)
    accepted = Column(Float, default=now, index=True)
    started = Column(Float)
    ready = Column(Float)
    ended = Column(Float)
    lease = Column(String)
    until = Column(Float, default=0.0)
    attempt = Column(Integer, default=0)
    dispatched = Column(Float, default=0.0)
    seq = Column(Integer, default=0)
    patch = Column(Text, default="")
    edits = Column(Text, default="{}")
    tests = Column(String, default="Pending")
    cached = Column(Integer, default=0)
    tokens = Column(Integer, default=0)
    sandbox = Column(String)

    def value(self, detail=False):
        data = {
            k: getattr(self, k)
            for k in "id batch repo rev ref lang mode provider model state accepted started ready ended attempt seq tests cached tokens".split()
        }
        data.update(
            task=decrypt(self.task) if self.private else self.task,
            private=bool(self.private),
            has_patch=bool(self.patch),
        )
        if detail:
            diff = decrypt(self.patch) if self.private and self.patch else self.patch
            data.update(patch=diff, sha256=digest(diff))
        return data


class Log(Base):
    __tablename__ = "events"
    run = Column(String, ForeignKey("runs.id", ondelete="CASCADE"), primary_key=True)
    seq = Column(Integer, primary_key=True)
    stamp = Column(Float, default=now)
    kind = Column(String)
    text = Column(Text)

    def value(self, private):
        return dict(
            seq=self.seq,
            stamp=self.stamp,
            kind=self.kind,
            text=decrypt(self.text) if private else self.text,
        )


class Record(Base):
    """Scoped records for auth, grants, dispatch deduplication and publication."""

    __tablename__ = "records"
    key = Column(String, primary_key=True)
    body = Column(Text)
    expires = Column(Float, index=True)


class Total(Base):
    __tablename__ = "totals"
    run = Column(String, primary_key=True)
    mode = Column(String)
    state = Column(String)
    elapsed = Column(Float)
    startup = Column(Float)


def init():
    Base.metadata.create_all(engine)


def get(key):
    with Session() as s:
        row = s.get(Record, key)
        return json.loads(row.body) if row and row.expires > now() else None


def put(key, obj, ttl=86400):
    if URL.startswith("sqlite"):
        from sqlalchemy.dialects.sqlite import insert
    else:
        from sqlalchemy.dialects.postgresql import insert
    values = dict(body=json.dumps(obj), expires=now() + ttl)
    with Session.begin() as s:
        s.execute(
            insert(Record)
            .values(key=key, **values)
            .on_conflict_do_update(index_elements=["key"], set_=values)
        )


def forget(key):
    with Session.begin() as s:
        s.execute(delete(Record).where(Record.key == key))


def clean(at=None):
    at = at or now()
    with Session.begin() as s:
        s.execute(delete(Record).where(Record.expires <= at))
        s.execute(delete(Run).where(Run.state == "queued", Run.accepted <= at - 86400))
        s.execute(delete(Run).where(Run.ended <= at - 86400))
    for f in DATA.glob("*.cache"):
        if f.stat().st_mtime <= at - 86400:
            f.unlink(missing_ok=True)


END = {"ready_for_review", "incomplete", "failed", "cancelled"}


class Lost(Exception):
    pass


def claim(rid):
    token = uid()
    with Session.begin() as s:
        row = s.execute(
            update(Run)
            .where(Run.id == rid, Run.state == "queued")
            .values(
                state="provisioning",
                started=now(),
                attempt=Run.attempt + 1,
                lease=token,
                until=now() + 90,
            )
            .returning(Run)
        ).scalar_one_or_none()
        return row


def check(r):
    if now() - r.started > 600:
        raise ValueError("Execution deadline reached")
    with Session() as s:
        if not s.scalar(
            select(Run.id).where(
                Run.id == r.id,
                Run.lease == r.lease,
                Run.until > now(),
                ~Run.state.in_(END),
            )
        ):
            raise Lost()


def emit(r, kind, msg, state=None, **attrs):
    t = now()
    if state:
        attrs["state"] = state
    if state in END:
        attrs.update(ended=t, lease=None, until=0.0)
    else:
        attrs.update(until=t + 90)
    with Session.begin() as s:
        row = s.execute(
            update(Run)
            .where(
                Run.id == r.id, Run.lease == r.lease, Run.until > t, ~Run.state.in_(END)
            )
            .values(seq=Run.seq + 1, **attrs)
            .returning(Run)
        ).scalar_one_or_none()
        if row is None:
            raise Lost()
        msg = scrub(msg)[:16000]
        s.add(
            Log(
                run=r.id,
                seq=row.seq,
                kind=kind,
                text=encrypt(msg) if r.private else msg,
                stamp=t,
            )
        )
        if state in END:
            s.merge(
                Total(
                    run=digest(r.id),
                    mode=row.mode,
                    state=state,
                    elapsed=t - row.accepted,
                    startup=row.ready - row.accepted if row.ready else None,
                )
            )


def cancel(rid, owner):
    with Session.begin() as s:
        r = s.execute(
            update(Run)
            .where(Run.id == rid, Run.owner == owner, ~Run.state.in_(END))
            .values(
                state="cancelled", ended=now(), lease=None, until=0, seq=Run.seq + 1
            )
            .returning(Run)
        ).scalar_one_or_none()
        if r:
            s.add(
                Log(
                    run=rid,
                    seq=r.seq,
                    kind="state",
                    text=encrypt("Cancelled") if r.private else "Cancelled",
                )
            )
            s.merge(
                Total(
                    run=digest(r.id),
                    mode=r.mode,
                    state="cancelled",
                    elapsed=r.ended - r.accepted,
                    startup=r.ready - r.accepted if r.ready else None,
                )
            )
        return bool(r)
