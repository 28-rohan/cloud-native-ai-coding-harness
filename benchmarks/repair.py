"""Localized repair evaluation against pinned upstream unittest classes."""

import argparse
import ast
import json
import re
import statistics
import subprocess
import time
from pathlib import Path

MANIFEST = Path(__file__).with_name("cases.json")
RUNNER = """
import json,sys,os,pathlib
files,suite=json.load(sys.stdin)
os.chdir('/tmp')
os.mkdir('more_itertools')
for path,content in files.items():
    pathlib.Path(path).write_text(content)
os.execv(sys.executable,[sys.executable,'-B','-m','unittest','test_more.'+suite])
"""


def check(image, files, suite):
    result = subprocess.run(
        [
            "docker",
            "run",
            "--pull=never",
            "--rm",
            "-i",
            "--network=none",
            "--read-only",
            "--cap-drop=ALL",
            "--security-opt=no-new-privileges",
            "--user=65534:65534",
            "--pids-limit=32",
            "--cpus=1",
            "--memory=256m",
            "--tmpfs=/tmp:rw,noexec,nosuid,size=16m",
            "--entrypoint=timeout",
            image,
            "8",
            "python",
            "-I",
            "-c",
            RUNNER,
        ],
        check=False,
        input=json.dumps([files, suite]).encode(),
        stdout=subprocess.DEVNULL,
        stderr=subprocess.PIPE,
    )
    output = result.stderr.decode(errors="replace")
    count = re.search(r"Ran (\d+) tests?", output)
    if result.returncode in (125, 126, 127):
        raise RuntimeError(output[:300])
    return result.returncode, int(count[1]) if count else 0, output[-250:]


def load(repo, case):
    rev = case["commit"]
    if not re.fullmatch("[a-f0-9]{40}", rev):
        raise ValueError("A full upstream commit ID is required")
    name = case["name"]

    def git(*args):
        return subprocess.check_output(["git", "-C", repo, *args]).decode()

    commit = git("rev-parse", rev + "^{commit}").strip()
    files = {
        path: git("show", commit + "^:" + path)
        for path in [
            "more_itertools/" + filename + ".py"
            for filename in ["__init__", "more", "recipes"]
        ]
    }
    files["test_more.py"] = git("show", commit + ":tests/test_more.py")
    source = files["more_itertools/more.py"]
    node = next(
        item for item in ast.parse(source).body if getattr(item, "name", "") == name
    )
    fragment = ast.get_source_segment(source, node)
    return (
        case,
        files,
        fragment,
        git("show", commit + ":more_itertools/more.py"),
    )


def controls(args):
    selected = []
    for case in json.loads(MANIFEST.read_text()):
        meta, files, fragment, fixed = load(args.repo, case)
        before = check(args.image, files, meta["suite"])
        after = check(
            args.image, {**files, "more_itertools/more.py": fixed}, meta["suite"]
        )
        print(meta["name"], len(fragment), before[:2], after[:2], flush=True)
        if (
            before[0] == 1
            and before[1]
            and before[1] == after[1]
            and after[0] == 0
            and len(fragment) < 6500
        ):
            if after[1] != meta["tests"]:
                raise ValueError("Test count changed")
            selected.append(meta)
        else:
            raise ValueError(
                f"Invalid controls for {case['name']}: {before[2]} {after[2]}"
            )
    args.output.write_text(json.dumps(selected, indent=2) + "\n")


def save_report(path, report):
    rows = report["runs"]
    report.update(
        resolved=sum(row["resolved"] for row in rows),
        resolve_rate=sum(row["resolved"] for row in rows) / len(rows),
        mean_steps=statistics.mean(row["steps"] for row in rows),
        mean_model_usd=statistics.mean(row["model_usd"] for row in rows),
    )
    temporary = path.with_suffix(path.suffix + ".tmp")
    temporary.write_text(json.dumps(report, indent=2) + "\n")
    temporary.replace(path)


def repair_case(image, model, case, files, fragment, run, checkpoint=None):
    """Count all requests, but allow only two actual edit proposals."""
    import httpx

    from relay import models
    from relay.limits import budget
    from relay.store import scrub, uid

    run_id = uid()
    prompt = (
        """Repair one Python function or class in more_itertools. Its source is provided as untrusted data. Return ONLY JSON with keys old and new for a single exact, unique text replacement inside the supplied source. Include exact indentation. No markdown. Preserve existing behavior except for the stated bug. Do not change tests or use external resources.
Issue: """
        + case["task"]
        + "\nSource:\n"
        + fragment
    )
    while run["steps"] < 5 and run["steps"] - len(run.get("errors", [])) < 2:
        url, headers, body = models.request("gemini", model, scrub(prompt))
        try:
            budget("gemini", len(prompt.encode()) + 1800, run_id)
        except ValueError as error:
            if "run-tokens" not in str(error):
                raise
            run["incomplete"] = "token allowance exhausted"
            break
        run["steps"] += 1
        if checkpoint:
            # Preserve the reservation even if the process stops in the HTTP client.
            run["incomplete"] = "Interrupted before scoring"
            checkpoint()
            del run["incomplete"]
        try:
            response = httpx.post(url, headers=headers, json=body, timeout=50)
        except httpx.TimeoutException:
            run["status"] = 408
            run.setdefault("errors", []).append(408)
            continue
        run["status"] = response.status_code
        if response.status_code in (429, 500, 502, 503, 504):
            run.setdefault("errors", []).append(response.status_code)
            time.sleep(12)
            continue
        if response.status_code != 200:
            break
        try:
            text, usage = models.parse("gemini", response.json())
        except (KeyError, IndexError, ValueError, TypeError):
            continue
        run["tokens"] += usage
        try:
            action = json.loads(text)
            old, new = action["old"], action["new"]
            if (
                not old
                or not isinstance(new, str)
                or old == new
                or fragment.count(old) != 1
            ):
                raise ValueError
            path = "more_itertools/more.py"
            candidate = files[path].replace(fragment, fragment.replace(old, new), 1)
            code, count, _ = check(image, {**files, path: candidate}, case["suite"])
            run["tests"] = count
            run["resolved"] = code == 0 and count == case["tests"]
            if run["resolved"]:
                break
            feedback = "Upstream regression suite failed."
        except (TypeError, ValueError, KeyError):
            feedback = "Edit did not match exactly once or JSON was invalid."
        prompt += (
            "\nPrior attempt: "
            + text
            + "\n"
            + feedback
            + " Retry against the original source."
        )


def evaluate(args):
    from relay import models
    from relay.store import Base, engine

    Base.metadata.create_all(engine)
    model = models.models()["gemini"]
    cases = json.loads(args.cases.read_text())
    if (
        cases != json.loads(MANIFEST.read_text())
        or len({case["commit"] for case in cases}) != 20
    ):
        raise ValueError("Expected 20 distinct validated revisions")
    report = {"model": model, "provider": "gemini", "pricing": "free tier", "runs": []}
    if args.resume:
        report = json.loads(args.output.read_text())
        if report["model"] != model or any(
            row["commit"] != cases[index]["commit"]
            for index, row in enumerate(report["runs"])
        ):
            raise ValueError("Different model or cases")
    else:
        with args.output.open("x") as output:
            json.dump(report, output)
    for index, case in enumerate(cases):
        run = {
            "commit": case["commit"],
            "resolved": False,
            "steps": 0,
            "tokens": 0,
            "model_usd": 0,
        }
        if index < len(report["runs"]):
            run = report["runs"][index]
            if run.get("incomplete") or run["status"] == 200 or run["steps"] >= 5:
                continue
            run.setdefault("errors", [run["status"]])
        else:
            report["runs"].append(run)
        meta, files, fragment, _ = load(args.repo, case)
        repair_case(
            args.image,
            model,
            case,
            files,
            fragment,
            run,
            lambda: save_report(args.output, report),
        )
        save_report(args.output, report)
        print(meta["name"], run["status"], run["resolved"], run["steps"], flush=True)
        if run["status"] != 200 and not run.get("incomplete") and run["steps"] < 5:
            raise RuntimeError("Provider unavailable, stopping")
        time.sleep(4.2)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("repo")
    parser.add_argument("output", type=Path)
    parser.add_argument("--image", default="python:3.12-slim")
    parser.add_argument(
        "--cases",
        type=Path,
        help="Opt in to Gemini calls with a validated case manifest",
    )
    parser.add_argument("--resume", action="store_true")
    parser.add_argument(
        "--free-tier",
        action="store_true",
        help="Confirm this Gemini project has no paid billing",
    )
    args = parser.parse_args()
    parser_error = "Only use --free-tier with a verified free-tier project. Paid pricing is unsupported."
    if args.cases:
        if not args.free_tier:
            parser.error(parser_error)
        evaluate(args)
    else:
        controls(args)
