import json
import subprocess
import sys

import pytest
from fastapi import HTTPException

from relay import api, cloud, github, models, store


def test_route_pins():
    names = ("fastapi", "httpx", "starlette")
    lock = "".join(
        f'[[package]]\nname="{name}"\nversion="1.2.3"\nsource={{registry="https://pypi.org/simple"}}\n'
        for name in names
    )
    assert cloud.route_packages(lock) == [name + "==1.2.3" for name in names]
    for invalid in (
        lock.replace("pypi.org", "example.org"),
        lock.replace("1.2.3", "1 --extra"),
        lock + lock,
    ):
        with pytest.raises(ValueError):
            cloud.route_packages(invalid)


def test_installed_only(monkeypatch):
    def fake(owner, path):
        if path == "/user/installations":
            return {"installations": [{"id": 42}]}
        assert path.startswith("/user/installations/42/repositories?")
        return dict(total_count=1, repositories=[dict(full_name="a/b", private=True)])

    monkeypatch.setattr(github, "gh", fake)
    assert not any(row.get("installed") for row in api.repositories("local"))
    assert api.repositories("user")[-1]["repo"] == "a/b"


def test_checked_branch_and_route(monkeypatch, tmp_path):
    for k in ("DAILY_CLOUD_TASKS", "DAILY_SANDBOX_STARTS", "GEMINI_DAILY_TOKENS"):
        monkeypatch.setenv(k, "10000")
    monkeypatch.setenv("RELAY_MODAL", "1")
    monkeypatch.setattr(models, "enabled", lambda p: True)
    monkeypatch.setattr(
        github,
        "resolve",
        lambda *a: dict(
            repo="a/b", ref="main", rev="abc", private=False, lang="Python"
        ),
    )
    task = api.Task(
        repo="a/b",
        mode="live",
        revision="old",
        task="Add health check",
        route=dict(path="/health", expected={"status": "ok"}),
    )
    with pytest.raises(HTTPException, match="Branch changed"):
        api.single(task, "stale", "operator")
    task.revision = "abc"
    rid = api.single(task, "checked", "operator")["id"]
    try:
        detail = api.detail(rid, "operator")
        assert detail["route"] == task.route.model_dump()
        assert detail["publication"] is None
        run = api.one(rid, "operator")
        with pytest.raises(ValueError, match="main.py"):
            cloud.profile(run, {})
        _, cmd = cloud.profile(
            run, dict.fromkeys(["main.py", "pyproject.toml", "uv.lock"])
        )
        assert json.loads(cmd[-1]) == detail["route"]
        # Only trusted fixture code runs locally. Repository code stays in Modal.
        source = tmp_path / "main.py"
        source.write_text(
            "from fastapi import FastAPI\napp=FastAPI()\n@app.get('/')\ndef home(): return {}\n"
        )

        def verify():
            return subprocess.run(
                [sys.executable, *cmd[1:]],
                cwd=tmp_path,
                capture_output=True,
                text=True,
                timeout=15,
            )

        assert verify().returncode != 0
        source.write_text(
            source.read_text()
            + "@app.get('/health')\ndef health(): return {'status':'ok'}\n"
        )
        assert "2 checks passed" in verify().stdout
    finally:
        store.cancel(rid, "operator")
