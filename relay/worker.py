import os
from concurrent.futures import ThreadPoolExecutor

from celery import Celery
from sqlalchemy import select, update

from .agent import execute
from .store import END, Run, Session, clean, now

broker = os.getenv("REDIS_URL")
celery = Celery("relay", broker=broker or "memory://")
celery.conf.update(
    worker_prefetch_multiplier=1,
    task_acks_late=True,
    task_ignore_result=True,
    task_reject_on_worker_lost=True,
)


@celery.task(name="relay.run")
def job(rid):
    execute(rid)


pool = ThreadPoolExecutor(max_workers=int(os.getenv("WORKERS", 8)))


def tick():
    stamp = now()
    with Session.begin() as s:
        expired = (~Run.state.in_(END | {"queued"})) & (Run.until < stamp)
        orphans = s.scalars(
            select(Run.sandbox).where(
                Run.sandbox.is_not(None), expired | Run.state.in_(END)
            )
        ).all()
        s.execute(
            update(Run)
            .where(expired, Run.attempt >= 3)
            .values(state="failed", ended=stamp, tests="Lease expired", lease=None)
        )
        s.execute(
            update(Run).where(expired).values(state="queued", dispatched=0, lease=None)
        )
        pending = s.scalars(
            select(Run.id)
            .where(Run.state == "queued", Run.dispatched < stamp - 60)
            .order_by(Run.accepted)
            .limit(150)
        ).all()
        if pending:
            s.execute(update(Run).where(Run.id.in_(pending)).values(dispatched=stamp))
    for rid in pending:
        if broker:
            job.delay(rid)
        else:
            pool.submit(execute, rid)
    if orphans and os.getenv("RELAY_MODAL") == "1":
        import modal

        for sid in orphans:
            try:
                box = modal.Sandbox.from_id(sid)
                if box.poll() is None:
                    box.terminate()
            except modal.exception.NotFoundError:
                pass
            with Session.begin() as s:
                s.execute(update(Run).where(Run.sandbox == sid).values(sandbox=None))


def loop(stop):
    import logging

    cleaned = 0
    while not stop.is_set():
        try:
            if now() - cleaned >= 30:
                clean()
                cleaned = now()
            tick()
        except Exception:
            logging.exception("Dispatch temporarily unavailable")
        stop.wait(0.35)
