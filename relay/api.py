import asyncio
import json
import os
import secrets
import threading
from contextlib import asynccontextmanager
from typing import Literal
from urllib.parse import urlencode, urlsplit

import httpx
from fastapi import Depends, FastAPI, Header, HTTPException, Request
from fastapi.responses import (
    JSONResponse,
    RedirectResponse,
    Response,
    StreamingResponse,
)
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from starlette.middleware.trustedhost import TrustedHostMiddleware

from . import github as gh
from . import models, worker, limits
from .fixtures import DEMOS
from .store import (
    END,
    ROOT,
    Log,
    Record,
    Run,
    Session,
    Total,
    cancel,
    digest,
    encrypt,
    forget,
    get,
    init,
    now,
    put,
    uid,
)


@asynccontextmanager
async def lifespan(app):
    init()
    stop = threading.Event()
    dispatch = threading.Thread(target=worker.loop, args=(stop,), daemon=True)
    dispatch.start()
    yield
    stop.set()
    dispatch.join(timeout=2)


app = FastAPI(title="Relay", version="0.1.0", lifespan=lifespan)
origin = os.getenv("RELAY_ORIGIN", "http://127.0.0.1:8787")
app.add_middleware(
    TrustedHostMiddleware,
    allowed_hosts=["localhost", "127.0.0.1", urlsplit(origin).hostname, "testserver"],
)


@app.middleware("http")
async def same_origin(request, call_next):
    if request.method not in {"HEAD", "GET"}:
        source = request.headers.get("origin")
        if (
            source and source != str(request.base_url).rstrip("/") and source != origin
        ) or request.headers.get("x-relay") != "1":
            return JSONResponse({"detail": "Same-origin client required"}, 403)
    res = await call_next(request)
    res.headers["Cache-Control"] = "no-store"
    res.headers["X-Content-Type-Options"] = "nosniff"
    res.headers["Referrer-Policy"] = "no-referrer"
    res.headers["Content-Security-Policy"] = (
        "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'"
        if not request.url.path.startswith("/docs")
        else "frame-ancestors 'none'"
    )
    return res


def user(req: Request):
    session = req.cookies.get("relay_session")
    if session and get("login:" + digest(session)):
        return digest(session)
    return "local"


@app.get("/v1/config")
def config(owner=Depends(user)):
    login = get("login:" + owner)
    return dict(
        user=login["login"] if login else None,
        private_providers=[
            p for p in os.getenv("PRIVATE_PROVIDERS", "").split(",") if p
        ],
        budget=limits.overview(),
        github=bool(
            os.getenv("GITHUB_CLIENT_ID")
            and os.getenv("GITHUB_CLIENT_SECRET")
            and os.getenv("RELAY_KEY")
        ),
        demos=[dict(repo=k, task=f.task, lang=f.lang) for k, f in DEMOS.items()],
        providers=[
            dict(id=k, model=v, enabled=models.enabled(k))
            for k, v in models.models().items()
        ],
        cloud=os.getenv("RELAY_MODAL") == "1"
        and int(os.getenv("DAILY_SANDBOX_STARTS", "0")) > 0,
        engine="Celery" if worker.broker else "Local pool",
    )


@app.get("/v1/auth/github/start")
def start():
    if not config("local")["github"]:
        raise HTTPException(409, "Configure GitHub App credentials first")
    state = secrets.token_urlsafe(32)
    params = urlencode(
        dict(
            client_id=os.environ["GITHUB_CLIENT_ID"],
            state=state,
            redirect_uri=origin + "/v1/auth/github/callback",
        )
    )
    res = RedirectResponse("https://github.com/login/oauth/authorize?" + params)
    res.set_cookie(
        "relay_state",
        state,
        httponly=True,
        samesite="lax",
        max_age=600,
        secure=origin.startswith("https"),
    )
    return res


@app.get("/v1/auth/github/callback")
def callback(request: Request, state: str, code: str):
    if not state or not secrets.compare_digest(
        request.cookies.get("relay_state", ""), state
    ):
        raise HTTPException(403, "Invalid state")
    data = httpx.post(
        "https://github.com/login/oauth/access_token",
        headers={"Accept": "application/json"},
        data=dict(
            client_id=os.environ["GITHUB_CLIENT_ID"],
            client_secret=os.environ["GITHUB_CLIENT_SECRET"],
            code=code,
            redirect_uri=origin + "/v1/auth/github/callback",
        ),
    ).json()
    if "access_token" not in data:
        raise HTTPException(403, "GitHub sign-in failed")
    sid = secrets.token_urlsafe(32)
    ttl = min(86400, data.get("expires_in", 86400))
    profile = httpx.get(
        "https://api.github.com/user",
        headers={"Authorization": "Bearer " + data["access_token"]},
    ).json()
    put(
        "login:" + digest(sid),
        dict(login=profile["login"], token=encrypt(data["access_token"])),
        ttl,
    )
    res = RedirectResponse("/")
    res.set_cookie(
        "relay_session",
        sid,
        httponly=True,
        samesite="strict",
        max_age=ttl,
        secure=origin.startswith("https"),
    )
    res.delete_cookie("relay_state")
    return res


@app.post("/v1/logout")
def logout(owner=Depends(user)):
    forget("login:" + owner)
    res = JSONResponse({"ok": True})
    res.delete_cookie("relay_session")
    return res


class Target(BaseModel):
    repo: str = Field(max_length=250)
    ref: str = Field("", max_length=150)


@app.get("/v1/repositories")
def repositories(owner=Depends(user)):
    items = [dict(repo=k, lang=f.lang) for k, f in DEMOS.items()]
    if owner != "local":
        for app_info in gh.gh(owner, "/user/installations")["installations"]:
            page = 1
            while True:
                data = gh.gh(
                    owner,
                    f"/user/installations/{app_info['id']}/repositories?per_page=100&page={page}",
                )
                items.extend(
                    dict(
                        repo=i["full_name"],
                        lang=i.get("language"),
                        private=i["private"],
                        installed=True,
                    )
                    for i in data["repositories"]
                    if not i.get("archived")
                )
                if not data["repositories"] or page * 100 >= data["total_count"]:
                    break
                page += 1
    return items


@app.post("/v1/repositories/resolve")
def resolve(body: Target, owner=Depends(user)):
    return gh.resolve(owner, body.repo, body.ref)


@app.api_route(
    "/v1/repositories/{account}/{project}/providers/{provider}",
    methods=["PUT", "DELETE"],
)
def grant(
    request: Request, account: str, project: str, provider: str, owner=Depends(user)
):
    if provider not in models.KEYS or owner == "local":
        raise HTTPException(403, "Sign in to manage providers")
    repo = gh.name(account + "/" + project)
    key = gh.grant_key(owner, repo, provider)
    if request.method == "PUT":
        gh.gh(owner, "/repos/" + repo)
        put(key, True)
    else:
        forget(key)
    return {"granted": bool(get(key))}


class RouteCheck(BaseModel):
    path: str = Field(pattern=r"^/[a-zA-Z0-9_/-]*$", max_length=160)
    expected: dict


class Task(Target):
    route: RouteCheck | None = None
    revision: str = ""
    mode: Literal["replay", "live", "sandbox"] = "replay"
    provider: Literal["openai", "anthropic", "gemini"] = "gemini"
    task: str = Field("", max_length=2400)


class Batch(BaseModel):
    tasks: list[Task] = Field(min_length=1, max_length=150)


def submit(tasks, key, owner, *, verify_from=None):
    fingerprint = digest(json.dumps([t.model_dump() for t in tasks], sort_keys=True))
    if verify_from:
        fingerprint = digest(fingerprint + ":verify:" + verify_from.id)
    token = "request:" + digest(owner + ":" + (key or uid()))

    def existing():
        item = get(token)
        if not item:
            return None
        if item["body"] != fingerprint:
            raise HTTPException(409, "Idempotency key reused for a different request")
        return item["result"]

    if prev := existing():
        return prev
    remote = [t for t in tasks if t.mode != "replay"]
    if remote:
        usage = limits.overview()
        if (
            len(remote) > usage["tasks"]["left"]
            or len(remote) * 2 > usage["starts"]["left"]
        ):
            raise HTTPException(
                409,
                "Daily cloud allowance exhausted. Try local replay or wait for UTC midnight.",
            )
        for t in remote:
            if not verify_from and t.mode == "live" and usage["providers"][t.provider]["left"] < 1800:
                raise HTTPException(409, "Insufficient provider allowance")
    if sum(t.mode != "replay" for t in tasks) > int(
        os.getenv("CLOUD_BATCH_LIMIT", "1")
    ):
        raise HTTPException(409, "Batch exceeds configured cloud allowance")
    jobs = []
    batch = uid()
    accepted = now()
    cached = {}
    for task in tasks:
        repo = gh.name(task.repo)
        if repo not in DEMOS and task.mode != "live":
            raise HTTPException(422, "Use a prepared task for replay")
        if task.mode != "replay" and (
            os.getenv("RELAY_MODAL") != "1"
            or int(os.getenv("DAILY_SANDBOX_STARTS", "0")) < 1
        ):
            raise HTTPException(409, "Cloud disabled by the spending guard")
        if not verify_from and task.mode == "live" and not models.enabled(task.provider):
            raise HTTPException(409, "Configure and enable a funded provider")
        if (repo, task.ref) not in cached:
            cached[(repo, task.ref)] = gh.resolve(owner, repo, task.ref)
        target = cached[(repo, task.ref)]
        if task.revision and task.revision != target["rev"]:
            raise HTTPException(409, "Branch changed. Check the repository again.")
        if task.route and (
            repo in DEMOS
            or target["private"]
            or task.route.path.startswith("//")
            or len(task.route.model_dump_json()) > 1200
        ):
            raise HTTPException(
                422,
                "Use a public FastAPI repository, local path and short JSON object.",
            )
        title = task.task.strip() if task.mode == "live" else ""
        if not title and repo in DEMOS:
            title = DEMOS[repo].task
        if not title:
            raise HTTPException(422, "Enter a coding task")
        r = Run(
            id=uid(),
            owner=owner,
            repo=target["repo"],
            rev=target["rev"],
            ref=target["ref"],
            private=int(target["private"]),
            lang=target["lang"],
            task=encrypt(title) if target["private"] else title,
            mode=task.mode,
            provider=task.provider if task.mode == "live" else "scripted",
            model=models.models()[task.provider] if task.mode == "live" else "fixture",
            batch=batch,
            accepted=accepted,
        )
        if verify_from:
            if r.private or r.repo != verify_from.repo or r.rev != verify_from.rev:
                raise HTTPException(409, "Repository changed. Check the source again.")
            r.mode = "verify"
            r.model = "Saved patch verification"
            r.edits = verify_from.edits
            r.patch = verify_from.patch
        gh.consent(r)
        jobs.append(r)
    result = dict(
        id=jobs[0].id,
        rev=jobs[0].rev,
        batch=batch,
        ids=[r.id for r in jobs],
        events=f"/v1/runs/{jobs[0].id}/events",
    )
    try:
        with Session.begin() as s:
            s.add(
                Record(
                    key=token,
                    body=json.dumps(dict(body=fingerprint, result=result)),
                    expires=now() + 86400,
                )
            )
            s.add_all(jobs)
            for job, spec in zip(jobs, tasks):
                if spec.route:
                    s.add(
                        Record(
                            key="route:" + job.id,
                            body=spec.route.model_dump_json(),
                            expires=accepted + 86400,
                        )
                    )
            if remote:
                s.flush()
                limits.reserve_in(
                    s,
                    [
                        (
                            f"cloud:{int(accepted // 86400)}",
                            len(remote),
                            usage["tasks"]["limit"],
                        )
                    ],
                )
    except ValueError as exc:
        raise HTTPException(409, str(exc))
    except IntegrityError:
        if prev := existing():
            return prev
        raise HTTPException(409, "Expired request. Use a new key.")
    return result


@app.post("/v1/runs", status_code=202)
def single(body: Task, idempotency_key: str | None = Header(None), owner=Depends(user)):
    return submit([body], idempotency_key, owner)


@app.post("/v1/batches", status_code=202)
def batch(body: Batch, idempotency_key: str | None = Header(None), owner=Depends(user)):
    return submit(body.tasks, idempotency_key, owner)


def one(rid, owner):
    with Session() as s:
        r = s.get(Run, rid)
    if not r or r.owner != owner:
        raise HTTPException(404, "Run not found")
    if r.ended and r.ended <= now() - 86400:
        raise HTTPException(410, "Run expired")
    gh.allowed(r)
    return r


def listing(owner, batch=None):
    with Session() as s:
        q = select(Run).where(
            Run.owner == owner, (Run.ended == None) | (Run.ended > now() - 86400)
        )
        if batch:
            q = q.where(Run.batch == batch)
        rows = s.scalars(q.order_by(Run.accepted.desc(), Run.id).limit(250)).all()
    out = []
    seen = {}
    for r in rows:
        if r.private:
            if r.repo not in seen:
                try:
                    gh.allowed(r)
                    seen[r.repo] = True
                except HTTPException:
                    seen[r.repo] = False
            if not seen[r.repo]:
                continue
        out.append(r.value())
    return out


@app.get("/v1/runs")
def runs(owner=Depends(user)):
    return listing(owner)


@app.get("/v1/batches/{bid}")
def get_batch(bid: str, owner=Depends(user)):
    return listing(owner, bid)


@app.get("/v1/runs/{rid}")
def detail(rid: str, owner=Depends(user)):
    r = one(rid, owner)
    return dict(r.value(True), publication=gh.published(r), route=get("route:" + rid))


@app.get("/v1/runs/{rid}/diff")
def diff(rid: str, owner=Depends(user)):
    value = one(rid, owner).value(True)
    return {"patch": value["patch"], "sha256": value["sha256"]}


@app.get("/v1/runs/{rid}/patch")
def download(rid: str, owner=Depends(user)):
    patch = one(rid, owner).value(True)["patch"]
    if not patch:
        raise HTTPException(404, "No patch available")
    return Response(
        patch,
        media_type="text/x-diff",
        headers={
            "Content-Disposition": f'attachment; filename="relay-{rid[:8]}.patch"'
        },
    )


@app.post("/v1/runs/{rid}/cancel")
def stop(rid: str, owner=Depends(user)):
    return {"cancelled": cancel(rid, owner)}


@app.post("/v1/runs/{rid}/verify", status_code=202)
def verify_saved(rid: str, idempotency_key: str | None = Header(None), owner=Depends(user)):
    r = one(rid, owner)
    if (r.mode != "live" or r.private or r.repo in DEMOS or not r.patch
            or r.state not in {"failed", "incomplete"} or get("route:" + rid)):
        raise HTTPException(409, "Expected an unfinished public repository patch with suite verification")
    task = Task(repo=r.repo, ref=r.ref, revision=r.rev, mode="live",
                task=r.task, provider=r.provider)
    return submit([task], idempotency_key, owner, verify_from=r)


@app.post("/v1/runs/{rid}/retry", status_code=202)
def retry(rid: str, idempotency_key: str | None = Header(None), owner=Depends(user)):
    r = one(rid, owner)
    if r.mode == "verify":
        raise HTTPException(409, "Verify the original saved patch again")
    return submit(
        [
            Task(
                repo=r.repo,
                ref=r.ref,
                mode=r.mode,
                task=r.value()["task"],
                route=get("route:" + rid),
                provider=r.provider if r.mode == "live" else "gemini",
            )
        ],
        idempotency_key,
        owner,
    )


class Approval(BaseModel):
    sha256: str
    fork: str = ""


@app.post("/v1/runs/{rid}/approvals")
def approve(rid: str, body: Approval, owner=Depends(user)):
    return gh.approve(one(rid, owner), body.sha256, body.fork)


@app.post("/v1/approvals/{aid}/publish")
def publish(aid: str, owner=Depends(user)):
    a = get("approval:" + aid)
    if not a or a["owner"] != owner:
        raise HTTPException(403, "Approval expired")
    return gh.publish(one(a["run"], owner), aid)


@app.get("/v1/approvals/{aid}/publication")
def publication(aid: str, owner=Depends(user)):
    a = get("approval:" + aid)
    if not a or a["owner"] != owner:
        raise HTTPException(403, "Approval expired")
    one(a["run"], owner)
    return get("published:" + aid) or {"state": "pending"}


def logs(r, after):
    with Session() as s:
        return [
            x.value(r.private)
            for x in s.scalars(
                select(Log).where(Log.run == r.id, Log.seq > after).order_by(Log.seq)
            )
        ]


@app.get("/v1/runs/{rid}/events")
def events(rid: str, last_event_id: int = Header(0), owner=Depends(user)):
    initial = one(rid, owner)

    async def stream():
        pos = last_event_id
        r = initial
        while True:
            if r.seq > pos:
                for item in await asyncio.to_thread(logs, r, pos):
                    pos = item["seq"]
                    yield f"id: {pos}\ndata: {json.dumps(item)}\n\n"
            if r.state in END:
                yield "event: done\ndata: {}\n\n"
                return
            await asyncio.sleep(2 if r.private else 0.35)
            try:
                r = await asyncio.to_thread(one, rid, owner)
            except HTTPException:
                yield "event: denied\ndata: {}\n\n"
                return

    return StreamingResponse(
        stream(), media_type="text/event-stream", headers={"X-Accel-Buffering": "no"}
    )


@app.get("/v1/batches/{bid}/events")
def batch_events(bid: str, owner=Depends(user)):
    async def stream():
        while True:
            rows = await asyncio.to_thread(listing, owner, bid)
            yield "data: " + json.dumps(rows) + "\n\n"
            if all(r["state"] in END for r in rows):
                break
            await asyncio.sleep(2)

    return StreamingResponse(stream(), media_type="text/event-stream")


@app.get("/v1/batches/{bid}/activity")
def activity(bid: str, owner=Depends(user)):
    """Active intervals exclude provisioning, the queue, and provider backoff."""
    rows = listing(owner, bid)
    ids = [r["id"] for r in rows if r["mode"] == "live"]
    with Session() as s:
        events = s.execute(
            select(Log.run, Log.kind, Log.stamp)
            .where(Log.run.in_(ids))
            .order_by(Log.run, Log.seq)
        ).all()
    pending = {}
    spans = []
    for rid, kind, t in events:
        if kind in {"model", "command"}:
            pending[rid] = (kind, t)
        elif kind in {"model_end", "command_end"} and rid in pending:
            which, start = pending.pop(rid)
            if kind == which + "_end" and t >= start:
                spans.append(dict(run=rid, kind=which, start=start, end=t))
        elif kind in {"quota", "error", "result", "sandbox"}:
            pending.pop(rid, None)
    return spans


@app.get("/metrics")
def metrics():
    with Session() as s:
        lines = [
            f'relay_runs_total{{mode="{mode}",state="{state}"}} {count}'
            for mode, state, count in s.execute(
                select(Total.mode, Total.state, func.count()).group_by(
                    Total.mode, Total.state
                )
            )
        ]
        lines.extend(
            f'relay_runs{{state="{state}"}} {count}'
            for state, count in s.execute(
                select(Run.state, func.count()).group_by(Run.state)
            )
        )
        first = s.scalar(select(func.min(Run.accepted)).where(Run.state == "queued"))
        lines.append(
            f"relay_oldest_queue_seconds {max(0, now() - first) if first else 0}"
        )
        lines.extend(
            f'relay_model_tokens{{provider="{provider}"}} {tokens}'
            for provider, tokens in s.execute(
                select(Run.provider, func.sum(Run.tokens))
                .where(Run.mode == "live")
                .group_by(Run.provider)
            )
        )
    return Response("\n".join(lines) + "\n", media_type="text/plain")


if (ROOT / "web/dist").exists():
    app.mount(
        "/", StaticFiles(directory=ROOT / "web/dist", html=True), name="dashboard"
    )
