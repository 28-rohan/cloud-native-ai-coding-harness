import pytest
from fastapi import HTTPException

from relay import api, limits, store


def test_dashboard_budget(monkeypatch):
    monkeypatch.setenv("RELAY_MODAL", "1")
    monkeypatch.setenv("DAILY_CLOUD_TASKS", "1")
    monkeypatch.setenv("DAILY_SANDBOX_STARTS", "3")
    monkeypatch.setenv("GEMINI_DAILY_TOKENS", "30000")
    monkeypatch.setattr(api.models, "enabled", lambda provider: True)
    job = api.Task(repo="demo/calendar", mode="live")
    first = api.submit([job], "test-job", "local")
    assert api.submit([job], "test-job", "local") == first
    assert api.config("local")["budget"]["tasks"]["left"] == 0
    with pytest.raises(HTTPException) as exc:
        api.submit([job], "test-job-2", "local")
    assert exc.value.status_code == 409
    store.cancel(first["id"], "local")
    assert api.config("local")["budget"]["tasks"]["left"] == 0


def test_request_cap_rolls_back_reservations(monkeypatch):
    monkeypatch.setenv("RUN_CALL_LIMIT", "1")
    monkeypatch.setenv("OPENAI_DAILY_TOKENS", "5000")
    limits.budget("openai", 2000, "demo")
    with pytest.raises(ValueError, match="run-calls"):
        limits.budget("openai", 2000, "demo")
    assert limits.overview()["providers"]["openai"]["left"] == 3000
