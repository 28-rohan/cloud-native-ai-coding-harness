import json
from types import SimpleNamespace

import pytest

from benchmarks import cached


def test_cached_probe(monkeypatch, capsys):
    calls = []
    images = []
    budget = {"tasks": {"limit": 3}, "starts": {"left": 3}}
    monkeypatch.setenv("RELAY_MODAL", "1")
    monkeypatch.setattr(cached.limits, "overview", lambda: budget)
    monkeypatch.setattr(cached.limits, "reserve", lambda items: calls.append("task"))
    monkeypatch.setattr(cached.limits, "sandbox_budget", lambda: calls.append("start"))
    monkeypatch.setattr(cached.modal.App, "lookup", lambda *a, **kw: "app")
    monkeypatch.setattr(cached.modal.Image, "from_id", lambda name: name)
    monkeypatch.setattr(cached.StartupProbe, "base", lambda self: "seed")

    class Box:
        filesystem = SimpleNamespace(
            write_bytes=lambda *a: None, write_text=lambda *a: None
        )

        def __init__(self, **kw):
            assert kw["block_network"]
            images.append(kw["image"])
            self.object_id = str(len(images))

        def snapshot_filesystem(self, ttl):
            return SimpleNamespace(object_id="snapshot")

        def terminate(self, wait):
            assert wait
            calls.append("closed")

    monkeypatch.setattr(cached.modal.Sandbox, "create", Box)
    monkeypatch.setattr(cached.StartupProbe, "run", lambda *a: (0, "4 checks passed"))
    cached.StartupProbe().benchmark()
    result = json.loads(capsys.readouterr().out)
    assert result["distinct_sandboxes"] == 3
    assert images == ["seed", "snapshot", "snapshot"]
    assert calls == ["task"] + ["start", "closed"] * 3
    budget["starts"]["left"] = 2
    with pytest.raises(ValueError):
        cached.StartupProbe().benchmark()
    assert len(images) == 3
