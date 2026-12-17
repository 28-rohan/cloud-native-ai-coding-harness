import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient

from relay import agent, api, github, models, store, worker
from relay.api import Task, submit
from relay.fixtures import DEMOS
from relay.store import Log, Run, Session, now


def new(repo="demo/storefront"):
    return submit([Task(repo=repo)], None, "local")["id"]


@pytest.mark.parametrize("repo", DEMOS)
def test_demo(repo):
    rid = new(repo)
    agent.execute(rid)
    r = api.one(rid, "local")
    f = DEMOS[repo]
    assert r.state == "ready_for_review"
    assert f.after in r.patch
    log = api.logs(r, 0)
    assert "checks passed" in log[-2]["text"]
    assert [l["seq"] for l in log] == list(range(1, len(log) + 1))
    assert len(api.logs(r, len(log) - 1)) == 1
    agent.execute(rid)
    assert api.one(rid, "local").attempt == 1


def test_idempotent():
    task = Task(repo="demo/calendar")
    one = submit([task], "same", "local")
    assert one == submit([task], "same", "local")
    with pytest.raises(HTTPException) as exc:
        submit([Task(repo="demo/checkout")], "same", "local")
    assert exc.value.status_code == 409


def test_cancel_fences_old_worker():
    rid = new()
    r = store.claim(rid)
    assert not store.claim(rid)
    assert store.cancel(rid, "local")
    assert not store.cancel(rid, "local")
    with pytest.raises(store.Lost):
        store.emit(r, "event", "late", "ready_for_review")
    assert api.one(rid, "local").state == "cancelled"


def test_retry_lease(monkeypatch):
    rid = new()
    r = store.claim(rid)
    with Session.begin() as s:
        s.get(Run, rid).until = 0
    monkeypatch.setattr(worker.pool, "submit", lambda *a: None)
    worker.tick()
    other = store.claim(rid)
    assert other.attempt == 2 and other.lease != r.lease
    with pytest.raises(store.Lost):
        store.emit(r, "event", "old")
    store.cancel(rid, "local")


def test_private_deletion():
    rid = new()
    with Session.begin() as s:
        r = s.get(Run, rid)
        r.private = 1
        r.task = store.encrypt("private")
    r = store.claim(rid)
    store.emit(r, "state", "private data", "failed")
    with Session() as s:
        assert "private data" not in s.get(Log, (rid, 1)).text
    with pytest.raises(HTTPException):
        api.one(rid, "local")
    store.clean(now() + 86401)
    with Session() as s:
        assert not s.get(Run, rid)
        assert not s.get(Log, (rid, 1))
        assert s.get(store.Total, store.digest(rid))


def test_host_boundary():
    with pytest.raises(HTTPException):
        new("some/other")
    with pytest.raises(HTTPException):
        submit([Task(repo="demo/calendar", mode="live")], None, "local")
    for p in [
        "/etc/passwd",
        "../a",
        "file/.env",
        "a/b/../../config",
        ".github/workflows/x",
        "private.key",
        "secrets.py",
    ]:
        assert not github.safe(p)
    assert agent.writable("src/index.ts")
    assert not agent.writable("tests/test_main.py")
    assert not agent.writable("package.json")
    assert "ghp_" not in store.scrub("ghp_" + "12345" * 6)


@pytest.mark.parametrize(
    "provider,data",
    [
        (
            "gemini",
            {
                "candidates": [{"content": {"parts": [{"text": "{}"}]}}],
                "usageMetadata": {"totalTokenCount": 20},
            },
        ),
        (
            "openai",
            {"output": [{"content": [{"text": "{}"}]}], "usage": {"total_tokens": 20}},
        ),
        (
            "anthropic",
            {
                "content": [{"type": "text", "text": "{}"}],
                "usage": {"input_tokens": 15, "output_tokens": 5},
            },
        ),
    ],
)
def test_provider(provider, data):
    assert models.parse(provider, data) == ("{}", 20)


def test_live_loop_with_fake_model(monkeypatch):
    r = store.claim(new("demo/calendar"))
    f = DEMOS[r.repo]

    class Box:
        files = {f.path: f.source}

        def test(self, changes, reset=True):
            return (
                (0, "4 checks passed")
                if changes.get(f.path) == f.fixed()
                else (1, "failure")
            )

    actions = iter(
        [
            dict(action="read", path=f.path),
            dict(action="edit", path=f.path, old=f.before, new=f.after),
            dict(action="test"),
        ]
    )
    import json

    monkeypatch.setattr(models, "ask", lambda *args: (json.dumps(next(actions)), 12))
    agent.live(r, Box())
    result = api.one(r.id, "local")
    assert result.tokens == 36 and result.state == "ready_for_review"


def test_approval(monkeypatch):
    rid = new()
    agent.execute(rid)
    r = api.one(rid, "local")
    r.repo = "alex/project"
    monkeypatch.setattr(github, "verify_target", lambda r, dest: None)
    with pytest.raises(HTTPException):
        github.approve(r, "incorrect", "")
    a = github.approve(r, store.digest(r.patch), "")
    r.patch = "changed"
    with pytest.raises(HTTPException):
        github.publish(r, a["id"])


def test_http():
    with TestClient(api.app) as c:
        assert c.post("/v1/runs", json={"repo": "demo/calendar"}).status_code == 403
        c.headers["X-Relay"] = "1"
        payload = {"tasks": [{"repo": p} for p in DEMOS]}
        res = c.post("/v1/batches", json=payload)
        assert res.status_code == 202
        rid = res.json()["id"]
        events = c.get(f"/v1/runs/{rid}/events")
        assert "event: done" in events.text
        assert c.get(f"/v1/runs/{rid}/patch").content.startswith(b"--- a/")
        assert len(c.get("/v1/batches/" + res.json()["batch"]).json()) == 3
        assert "relay_runs" in c.get("/metrics").text
