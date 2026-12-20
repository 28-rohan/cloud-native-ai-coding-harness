"""Single run execution. Worker processes never publish patches."""

import difflib
import json
import os
import re
import threading
import time
from pathlib import PurePosixPath

from fastapi import HTTPException

from . import models
from .fixtures import DEMOS, command, local_check
from .github import consent, safe
from .store import Lost, check, claim, decrypt, emit, encrypt, now


def patch(files, edits):
    result = []
    for path, new in sorted(edits.items()):
        old = files[path]
        for line in difflib.unified_diff(
            old.splitlines(True),
            new.splitlines(True),
            fromfile="a/" + path,
            tofile="b/" + path,
        ):
            result.append(
                line
                if line.endswith("\n")
                else line + "\n\\ No newline at end of file\n"
            )
    return "".join(result)


def writable(path):
    return (
        safe(path)
        and path not in {"check.mjs", "check.py"}
        and PurePosixPath(path).suffix
        in {".ts", ".tsx", ".js", ".mjs", ".jsx", ".py", ".cjs"}
        and not re.search(
            r"(^|/)(__tests__|tests?|spec)(/|_|[.])|[._](test|spec|config)\.",
            path,
            re.I,
        )
    )


def finish(r, files, edits, verified, tests):
    diff = patch(files, edits)
    verified = verified and bool(diff)
    protect = encrypt if r.private else str
    emit(
        r,
        "result",
        "Patch ready for developer review" if verified else "Verification incomplete",
        "ready_for_review" if verified else "incomplete",
        tests=tests,
        patch=protect(diff) if diff else "",
        edits=protect(json.dumps(edits)),
        sandbox=None,
    )


def replay(r, remote=None):
    f = DEMOS[r.repo]
    files = {f.path: f.source}
    edits = {f.path: f.fixed()}

    def step(kind, msg, state=None, **attrs):
        emit(r, kind, msg, state, **attrs)
        time.sleep(float(os.getenv("REPLAY_DELAY", "0.35")))

    step("plan", "Inspect the bundled repository and reproduce the failure.", "running")
    step("file", "Read " + f.path)
    if remote:
        code, _ = remote.test({}, False)
    else:
        step("command", " ".join(command(f)))
        code, out = local_check(f, False)
        step("output", out)
    if code != 1:
        raise ValueError("Expected the original fixture to fail")
    step("test", "Baseline failed as expected. Applying the scripted correction.")
    step("edit", f.path + "  ·  replace " + f.before + " with " + f.after)
    step("plan", "Run independent regression checks against a fresh copy.", "verifying")
    if remote:
        code, out = remote.test(edits)
    else:
        step("command", " ".join(command(f)))
        code, out = local_check(f, True)
        step("output", out)
    verified = code == 0 and "checks passed" in out
    finish(
        r,
        files,
        edits,
        verified,
        out.strip().split(" ·")[0][-70:] if verified else "Failed",
    )


def tests_passed(code, out):
    return (
        code == 0
        and not re.search(r"\b0 (tests?|passed)\b|no tests (found|ran)", out, re.I)
        and bool(re.search(
            r"checks passed|\d+ passed|[1-9]\d* pass\b|# pass [1-9]|[1-9]\d* passing",
            out, re.I,
        ))
    )


def verify_saved(r, box):
    edits = json.loads(r.edits)
    if (not edits or any(p not in box.files or not writable(p) for p in edits)
            or patch(box.files, edits) != r.patch):
        raise ValueError("Saved patch does not match the checkout")
    emit(r, "test", "Testing saved patch on a fresh checkout", "verifying")
    passed = tests_passed(*box.test(edits, reset=False))
    finish(r, box.files, edits, passed, "Passed" if passed else "Unverified")


def live(r, box):
    files = box.files
    edits = {}
    reads = set()

    def current(p):
        return edits.get(p, files[p])

    code, out = box.test({}, False)
    task = decrypt(r.task) if r.private else r.task
    ctx = dict(
        task=task,
        files=sorted(p for p in files if writable(p))[:250],
        baseline={"exit": code, "output": out[-2500:]},
        history=[],
    )
    used = 0
    repairs = 0
    passed = False
    for i in range(20):
        if now() - r.started > 600:
            break
        check(r)
        text, cost = models.ask(r, ctx, used)
        used += cost
        try:
            a = json.loads(text)
            if not isinstance(a, dict):
                raise ValueError()
            act = a.get("action")
            p = a.get("path", "")
            emit(r, "plan", str(a.get("summary", act))[:260], "running", tokens=used)
            if act == "read" and p in files and safe(p):
                reads.add(p)
                result = current(p)[:6500]
                emit(r, "file", "Read " + p)
            elif act == "search" and isinstance(a.get("query"), str) and a["query"]:
                result = [k for k in files if writable(k) and a["query"] in current(k)][
                    :40
                ]
                emit(r, "file", f"Found {len(result)} matching files")
            elif act == "edit" and p in reads and writable(p):
                old, new = a["old"], a["new"]
                if (
                    not old
                    or not isinstance(new, str)
                    or current(p).count(old) != 1
                    or len(files[p]) > 100000
                ):
                    raise ValueError()
                candidate = current(p).replace(old, new)
                if len(candidate) > 120000 or len(edits) >= 8 and p not in edits:
                    raise ValueError()
                edits[p] = candidate
                passed = False
                protect = encrypt if r.private else str
                emit(
                    r,
                    "edit",
                    "Updated " + p,
                    patch=protect(patch(files, edits)),
                    edits=protect(json.dumps(edits)),
                )
                result = "Applied"
            elif act in ("test", "finish") and edits:
                emit(r, "test", "Verifying on a clean copy", "verifying")
                code, out = box.test(edits)
                passed = tests_passed(code, out)
                if passed:
                    break
                result = {"exit": code, "output": out[-3000:]}
                repairs += 1
                if repairs > 2:
                    break
            else:
                raise ValueError()
        except (ValueError, KeyError, TypeError):
            a = {"action": "rejected"}
            result = (
                "Invalid action. Read a source file before editing. Match exactly once."
            )
        ctx["history"] = (ctx["history"] + [{"action": a, "result": result}])[-6:]
    finish(r, files, edits, passed, "Passed" if passed else "Unverified")


def heartbeat(r, stop):
    from sqlalchemy import update

    from .store import END, Run, Session

    while not stop.wait(15):
        t = now()
        with Session.begin() as s:
            result = s.execute(
                update(Run)
                .where(
                    Run.id == r.id,
                    Run.lease == r.lease,
                    Run.until > t,
                    ~Run.state.in_(END),
                )
                .values(until=t + 90)
            )
        if not result.rowcount or t - r.started > 600:
            return


def execute(rid):
    r = claim(rid)
    if not r:
        return
    box = None
    stop = threading.Event()
    try:
        if r.mode == "replay":
            emit(r, "sandbox", "Local replay · trusted fixture only", ready=now())
            replay(r)
        else:
            if os.getenv("RELAY_MODAL") != "1":
                raise ValueError("Cloud execution disabled")
            consent(r)
            from .cloud import Workspace

            threading.Thread(target=heartbeat, args=(r, stop), daemon=True).start()
            box = Workspace(r)
            hit = box.prepare()
            emit(
                r,
                "sandbox",
                "Cached checkout ready" if hit else "Fresh checkout ready",
                "running",
                cached=int(hit),
                ready=now(),
            )
            if r.mode == "sandbox":
                replay(r, box)
            elif r.mode == "verify":
                verify_saved(r, box)
            else:
                live(r, box)
    except Lost:
        pass
    except Exception as ex:
        reason = (
            ex.detail
            if isinstance(ex, HTTPException)
            else str(ex)
            if type(ex) is ValueError and len(str(ex)) < 120
            else type(ex).__name__
        )
        try:
            emit(r, "error", reason, "failed", tests="Incomplete")
        except Lost:
            pass
    finally:
        stop.set()
        if box:
            box.close()
