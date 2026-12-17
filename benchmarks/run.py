"""Exercise the running loopback service. Defaults to scripted, credential-free tasks."""

import argparse
import json
import math
import statistics
import time
import urllib.request
import uuid
from pathlib import Path


def call(path, body=None):
    req = urllib.request.Request(
        "http://127.0.0.1:8787/v1/" + path,
        data=json.dumps(body).encode() if body else None,
        headers={
            "Content-Type": "application/json",
            "X-Relay": "1",
            "Idempotency-Key": uuid.uuid4().hex,
        },
    )
    with urllib.request.urlopen(req, timeout=60) as resp:
        return json.load(resp)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--count", type=int, default=3)
    parser.add_argument(
        "--mode", choices=["replay", "sandbox", "live"], default="replay"
    )
    parser.add_argument(
        "--provider", choices=["openai", "anthropic", "gemini"], default="gemini"
    )
    parser.add_argument(
        "--interval",
        type=float,
        default=0,
        help="Seconds between submissions. Zero means one batch.",
    )
    parser.add_argument("--output")
    args = parser.parse_args()
    if not 1 <= args.count <= 150:
        parser.error("Choose 1 to 150 tasks")
    cfg = call("config")
    tasks = [
        {
            "repo": cfg["demos"][i % 3]["repo"],
            "mode": args.mode,
            "provider": args.provider,
        }
        for i in range(args.count)
    ]
    start = time.time()
    if args.interval:
        ids = set()
        for task in tasks:
            ids.add(call("runs", task)["id"])
            time.sleep(args.interval)
        read = lambda: [r for r in call("runs") if r["id"] in ids]
    else:
        batch = call("batches", {"tasks": tasks})
        read = lambda: call("batches/" + batch["batch"])
    while True:
        rows = read()
        if len(rows) == args.count and all(r["ended"] for r in rows):
            break
        if time.time() - start > 1200:
            raise TimeoutError("Check the console for incomplete tasks")
        time.sleep(0.5)
    points = []
    for r in rows:
        if r["started"]:
            points.extend([(r["started"], 1), (r["ended"], -1)])
    active = peak = 0
    for _, delta in sorted(points):
        active += delta
        peak = max(active, peak)
    stats = {
        "mode": args.mode,
        "engine": cfg["engine"],
        "tasks": len(rows),
        "unique_tasks": len(set(r["repo"] for r in rows)),
        "verified": sum(r["state"] == "ready_for_review" for r in rows),
        "peak_worker_overlap": peak,
        "wall_seconds": round(time.time() - start, 3),
        "startup": {},
    }
    for group in ("cached", "uncached"):
        sample = [r for r in rows if bool(r["cached"]) == (group == "cached")]
        times = sorted(r["ready"] - r["accepted"] for r in sample if r["ready"])
        if sample and args.mode != "replay":
            stats["startup"][group] = {
                "size": len(sample),
                "median_s": statistics.median(times) if times else None,
                "p95_s": times[math.ceil(0.95 * len(times)) - 1] if times else None,
                "ready_under_5s_and_verified": sum(
                    bool(r["ready"])
                    and r["ready"] - r["accepted"] < 5
                    and r["state"] == "ready_for_review"
                    for r in sample
                ),
            }
    stats["notes"] = (
        "Worker overlap includes provisioning and waits. It does not establish live model concurrency."
    )
    if args.mode == "live":
        spans = [
            span
            for batch_id in {r["batch"] for r in rows}
            for span in call("batches/" + batch_id + "/activity")
        ]
        markers = sorted(
            (span[key], delta)
            for span in spans
            for key, delta in (("start", 1), ("end", -1))
        )
        active = peak = 0
        for _, delta in markers:
            active += delta
            peak = max(peak, active)
        stats["peak_live_model_or_command_intervals"] = peak
        stats["spans"] = spans
    stats["runs"] = [
        {
            key: r[key]
            for key in (
                "repo",
                "rev",
                "state",
                "started",
                "accepted",
                "ended",
                "ready",
                "cached",
                "tests",
                "tokens",
                "model",
            )
        }
        for r in rows
    ]
    if args.output:
        Path(args.output).write_text(json.dumps(stats, indent=2), encoding="utf8")
    print(json.dumps({k: v for k, v in stats.items() if k != "runs"}, indent=2))
    if stats["verified"] != len(rows):
        raise SystemExit(1)


if __name__ == "__main__":
    main()
