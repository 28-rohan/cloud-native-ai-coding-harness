import json
from types import SimpleNamespace
from unittest.mock import Mock

import pytest
from fastapi import HTTPException

from relay import agent, api, github, store


@pytest.mark.parametrize("code, output, expected", [
    (0, "25 passed", True), (0, "0 passed", False), (1, "1 passed", False),
])
def test_saved_patch_requires_passing_tests(monkeypatch, code, output, expected):
    files = {"main.py": "n = 1\n"}
    edits = {"main.py": "n = 2\n"}
    run = SimpleNamespace(edits=json.dumps(edits), patch=agent.patch(files, edits))
    box = SimpleNamespace(files=files, test=Mock(return_value=(code, output)))
    monkeypatch.setattr(agent, "emit", Mock())
    monkeypatch.setattr(agent, "finish", Mock())
    monkeypatch.setattr(agent.models, "ask", Mock(side_effect=AssertionError))
    agent.verify_saved(run, box)
    box.test.assert_called_once_with(edits, reset=False)
    assert agent.finish.call_args.args[3] is expected
    run.patch += "changed"
    with pytest.raises(ValueError, match="does not match"):
        agent.verify_saved(run, box)
    assert box.test.call_count == 1


def test_verification_pins_public_source_and_requires_pass_before_approval(monkeypatch):
    source = store.Run(
        id=store.uid(), owner="tester", repo="team/project", ref="main",
        rev="a" * 40, task="Update helper", private=0, mode="live",
        state="failed", provider="gemini", ended=store.now(),
        patch="saved diff", edits=json.dumps({"helper.py": "n = 1"}),
    )
    with store.Session.begin() as session:
        session.add(source)
    monkeypatch.setenv("RELAY_MODAL", "1")
    monkeypatch.setenv("DAILY_SANDBOX_STARTS", "5")
    monkeypatch.setenv("DAILY_CLOUD_TASKS", "10")
    monkeypatch.setenv("GEMINI_DAILY_TOKENS", "0")
    target = dict(repo=source.repo, ref=source.ref, lang="Python", private=False)
    monkeypatch.setattr(github, "resolve", lambda *_: target)
    for rev, private in [("b" * 40, False), (source.rev, True)]:
        target.update(rev=rev, private=private)
        with pytest.raises(HTTPException) as exc:
            api.verify_saved(source.id, "verify-test", source.owner)
        assert exc.value.status_code == 409
    target.update(rev=source.rev, private=False)
    result = api.verify_saved(source.id, "verify-test", source.owner)
    assert api.verify_saved(source.id, "verify-test", source.owner) == result
    job = api.one(result["id"], source.owner)
    assert job.mode == "verify" and job.edits == source.edits
    with pytest.raises(HTTPException) as exc:
        github.approve(job, job.value(True)["sha256"], "")
    assert exc.value.status_code == 409
    store.cancel(job.id, source.owner)
