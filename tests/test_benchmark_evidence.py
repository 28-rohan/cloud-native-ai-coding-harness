import json
import statistics
from pathlib import Path

import pytest

from benchmarks.cached import summarize

ROOT = Path(__file__).resolve().parents[1] / "benchmarks"


def report(filename):
    return json.loads((ROOT / filename).read_text())


def test_modal_ramp():
    ramp = report("modal-ramp.json")
    assert ramp["seed"][0]["terminated"]
    assert [batch["size"] for batch in ramp["batches"]] == [1, 5, 25, 50, 100]
    identities = set()
    for batch in ramp["batches"]:
        rows = batch["samples"]
        assert len(rows) == batch["size"]
        assert max(row["ready_at_s"] for row in rows) < min(
            row["released_at_s"] for row in rows
        )
        assert all(
            row["released_at_s"] < row["passed_at_s"] < batch["elapsed_s"]
            for row in rows
        )
        assert all(
            row["verified"] and row["terminated"] and row["cached"] for row in rows
        )
        identities.update(row["sandbox_hash"] for row in rows)
        for key, value in summarize(rows).items():
            assert value == batch[key] == len(rows)
    assert len(identities) == 181


def test_exclude_incomplete_and_disjoint_intervals():
    first = {
        "verified": True,
        "terminated": True,
        "sandbox_hash": "first",
        "ready_at_s": 1,
        "released_at_s": 3,
    }
    second = {**first, "sandbox_hash": "second", "ready_at_s": 3, "released_at_s": 4}
    assert summarize([first, second, {"verified": False}])["peak_ready"] == 1
    with pytest.raises(ValueError, match="Duplicate"):
        summarize([first, first])


def test_cached_sample():
    data = report("cached-30.json")
    times = sorted(row["ready_s"] for row in data["samples"] if row["cached"])
    assert len(times) == data["requested_restores"] == 30
    assert all(row["verified"] and row["terminated"] for row in data["samples"])
    assert data["distinct_sandboxes"] == 31
    assert round(statistics.median(times), 4) == data["p50_cached_s"]
    assert times[28] == data["p95_cached_s"]
    assert sum(value < 5 for value in times) == data["cached_under_5s"]


def test_repair_summary():
    data = report("gemini-20.json")
    cases = report("cases.json")
    rows = data["runs"]
    assert len(rows) == len({case["commit"] for case in cases}) == 20
    for case, row in zip(cases, rows, strict=True):
        assert row["commit"] == case["commit"]
        assert 1 <= row["steps"] <= 5
        if row.get("incomplete"):
            assert not row["resolved"]
        else:
            assert 0 <= row["steps"] - len(row.get("errors", [])) <= 2
        if row["resolved"]:
            assert row["status"] == 200
            assert row["tests"] == case["tests"] > 0
    assert sum(row["resolved"] for row in rows) == data["resolved"]
    assert data["resolve_rate"] == data["resolved"] / 20
    assert data["mean_steps"] == statistics.mean(row["steps"] for row in rows)
    assert data["mean_model_usd"] == statistics.mean(row["model_usd"] for row in rows)


def test_repair_retry_and_test_count(monkeypatch):
    import httpx

    from benchmarks import repair
    from relay import limits, models

    monkeypatch.setattr(limits, "budget", lambda *args: None)
    monkeypatch.setattr(repair.time, "sleep", lambda _: None)
    monkeypatch.setattr(models, "request", lambda *args: ("mock", {}, {}))
    monkeypatch.setattr(
        models, "parse", lambda *args: ('{"old":"original","new":"updated"}', 17)
    )
    case = {"task": "fix", "suite": "Example", "tests": 2}
    files = {"more_itertools/more.py": "original"}

    def run_case():
        run = {"steps": 0, "tokens": 0, "resolved": False}
        repair.repair_case("local", "example", case, files, "original", run)
        return run

    monkeypatch.setattr(httpx, "post", lambda *args, **kwargs: httpx.Response(503))
    failed = run_case()
    assert failed["steps"] == 5 and failed["errors"] == [503] * 5
    monkeypatch.setattr(
        httpx, "post", lambda *args, **kwargs: httpx.Response(200, json={})
    )
    monkeypatch.setattr(repair, "check", lambda *args: (0, 1, ""))
    wrong_count = run_case()
    assert not wrong_count["resolved"] and wrong_count["steps"] == 2
    monkeypatch.setattr(repair, "check", lambda *args: (0, 2, ""))
    passed = run_case()
    assert passed["resolved"] and passed["steps"] == 1 and passed["tokens"] == 17
