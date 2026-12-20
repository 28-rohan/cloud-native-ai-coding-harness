"""Provider, publication and cloud adapter tests using in-memory doubles."""

import json
from types import SimpleNamespace

import pytest
from fastapi import HTTPException

from relay import cloud, github, limits, models, store
from relay.fixtures import DEMOS


def test_credits_are_opt_in(monkeypatch):
    monkeypatch.setenv("DAILY_SANDBOX_STARTS", "0")
    with pytest.raises(ValueError):
        limits.sandbox_budget()
    monkeypatch.setenv("GEMINI_DAILY_TOKENS", "0")
    with pytest.raises(ValueError):
        limits.budget("gemini", 2500)
    monkeypatch.setenv("GEMINI_DAILY_TOKENS", "3000")
    limits.budget("gemini", 2500)
    with pytest.raises(ValueError):
        limits.budget("gemini", 501)


def test_denied_model_gets_no_content(monkeypatch):
    private = SimpleNamespace(private=1, repo="alex/shop", owner="x", provider="gemini")
    monkeypatch.setenv("PRIVATE_PROVIDERS", "gemini")
    monkeypatch.setattr(github, "allowed", lambda r: None)
    with pytest.raises(HTTPException):
        github.consent(private)
    key = github.grant_key("x", private.repo, "gemini")
    store.put(key, True)
    github.consent(private)
    private.provider = "openai"
    with pytest.raises(HTTPException):
        github.consent(private)
    store.forget(key)


def test_rate_limit_preserves_provider(monkeypatch):
    r = SimpleNamespace(private=False, provider="openai", model="test")
    monkeypatch.setenv("OPENAI_MODEL", "test")
    monkeypatch.setenv("OPENAI_API_KEY", "dummy")
    calls = []
    monkeypatch.setattr(models, "enabled", lambda k: True)
    monkeypatch.setattr(models, "budget", lambda *a: None)
    monkeypatch.setattr(models, "check", lambda *a: None)
    monkeypatch.setattr(models, "emit", lambda *a: None)
    monkeypatch.setattr(models.time, "sleep", lambda t: None)

    def post(url, **kwargs):
        calls.append(url)
        if len(calls) == 1:
            return SimpleNamespace(status_code=429, headers={})
        return SimpleNamespace(
            status_code=200,
            json=lambda: dict(
                output=[dict(content=[dict(text="{}")])], usage={"total_tokens": 34}
            ),
        )

    monkeypatch.setattr(models.httpx, "post", post)
    assert models.ask(r, {}, 0) == ("{}", 34)
    assert calls == ["https://api.openai.com/v1/responses"] * 2


def test_publish_retry_and_fork(monkeypatch):
    local = SimpleNamespace(
        id="approved-run",
        owner="user",
        state="ready_for_review",
        private=False,
        repo="team/shop",
        ref="main",
        rev="abc",
        patch="example",
        tests="Passed",
        edits=json.dumps({"src/file.py": "print(1)"}),
        ended=store.now(),
    )
    local.value = lambda d: {"sha256": store.digest(local.patch)}
    monkeypatch.setattr(github, "token", lambda x: "dummy")
    monkeypatch.setattr(
        github, "resolve", lambda *args: dict(write=True, rev="abc", private=False)
    )
    calls = []
    branches = set()

    def gh(owner, path, method="GET", body=None, optional=False):
        calls.append((path, method))
        if path == "/user":
            return dict(login="alex", id=123)
        if path == "/repos/alex/shop":
            return dict(
                owner=dict(login="alex"),
                parent=dict(full_name="team/shop"),
                private=False,
                permissions=dict(push=True),
            )
        if path.endswith("/git/commits/abc"):
            return dict(tree=dict(sha="base"))
        if path.endswith("/git/trees"):
            return dict(sha="tree")
        if "/git/ref/" in path:
            return (
                dict(object=dict(sha="commit"))
                if path.split("/git/")[0] in branches
                else None
            )
        if path.endswith("/git/commits/commit"):
            return dict(tree=dict(sha="tree"), parents=[dict(sha="abc")])
        if path.endswith("/git/commits"):
            assert body["author"] == body["committer"]
            assert body["author"]["email"] == "123+alex@users.noreply.github.com"
            return dict(sha="commit")
        if path.endswith("/git/refs"):
            branches.add(path.split("/git/")[0])
            return {}
        if "/pulls?" in path:
            return []
        if path.endswith("/pulls"):
            if sum(p.endswith("/pulls") for p, m in calls) == 1:
                raise HTTPException(502, "timeout")
            return dict(html_url="https://github.com/team/shop/pull/1")
        raise AssertionError(path)

    monkeypatch.setattr(github, "gh", gh)
    direct = github.approve(local, store.digest(local.patch), "")
    assert all(m == "GET" for p, m in calls)
    with pytest.raises(HTTPException):
        github.publish(local, direct["id"])
    result = github.publish(local, direct["id"])
    assert result["state"] == "opened"
    assert github.published(local) == result
    assert github.publish(local, direct["id"]) == result
    assert sum(p.endswith("/git/refs") for p, m in calls) == 1
    fork = github.approve(local, store.digest(local.patch), "alex/shop")
    assert github.publish(local, fork["id"])["state"] == "confirmation_required"
    assert not any("/alex/shop/pulls" in p for p, m in calls)


def test_sandbox_cache_and_limits(monkeypatch):
    f = DEMOS["demo/storefront"]
    r = SimpleNamespace(
        owner="operator", private=False, repo="demo/storefront", rev="123"
    )
    created = []
    writes = []

    class Process:
        stdout = ["OK"]
        returncode = 0

        def wait(self):
            return 0

    class Box:
        object_id = "box"
        filesystem = SimpleNamespace(
            write_bytes=lambda data, path: writes.append(path),
            write_text=lambda data, path: writes.append(path),
        )

        def exec(self, *a, **kw):
            return Process()

        def snapshot_filesystem(self, ttl):
            return SimpleNamespace(object_id="im-demo")

        def terminate(self):
            pass

    def spawn(**options):
        created.append(options)
        return Box()

    monkeypatch.setattr(cloud.modal.App, "lookup", lambda *a, **kw: "app")
    monkeypatch.setattr(cloud.modal.Sandbox, "create", spawn)
    monkeypatch.setattr(cloud.modal.Image, "from_id", lambda id: id)
    monkeypatch.setattr(cloud.Workspace, "base", lambda self: "image")
    monkeypatch.setattr(cloud, "sandbox_budget", lambda: None)
    monkeypatch.setattr(cloud, "check", lambda r: None)
    monkeypatch.setattr(cloud, "emit", lambda *a, **kw: None)
    first = cloud.Workspace(r)
    assert not first.prepare()
    first.test({f.path: f.fixed()})
    first.close()
    other = cloud.Workspace(r)
    assert other.prepare()
    assert other.files[f.path] == f.source
    assert writes.count("/tmp/checkout.zip") == 1
    assert all(v["block_network"] for v in created)
    other.close()
