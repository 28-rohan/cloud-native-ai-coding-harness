"""One credential-free fixture, one seed, configurable sequential restores. Run inside the Relay worker."""

import argparse
import hashlib
import json
import math
import os
import statistics
import sys
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime
from types import SimpleNamespace

import modal

from relay import cloud, github, limits, store

REPO = "demo/calendar"
CLOCK = time.perf_counter


class StartupProbe:
    # Use Relay's exact two readiness commands and the bundled Python image.
    probe = cloud.Workspace.probe
    base = cloud.Workspace.base

    def __init__(self):
        self.r = SimpleNamespace(**github.resolve("local", REPO))
        self.files = github.checkout(self.r)
        _, self.tests = cloud.profile(self.r, self.files)
        self.samples = []
        self.ids = set()

    def run(self, argv, cwd="/project"):
        proc = self.sb.exec(*argv, workdir=cwd, timeout=10, env={"CI": "true"})
        output = proc.stdout.read()
        proc.wait()
        return proc.returncode, output

    def measure(self, cached, batch=None):
        row = {"cached": cached, "verified": False}
        self.samples.append(row)
        start = CLOCK()
        app = modal.App.lookup("relay-harness", create_if_missing=True)
        if cached:
            record = store.get(self.key)
            if not record or record["revision"] != self.r.rev:
                raise ValueError("Missing seed snapshot")
            image = modal.Image.from_id(record["image"])
        else:
            image = self.base()
        limits.sandbox_budget()
        before = CLOCK()
        self.sb = modal.Sandbox.create(
            app=app,
            image=image,
            cpu=(0.5, 1.0),
            memory=(1024, 2048),
            timeout=min(int(os.getenv("SANDBOX_SECONDS", "120")), 60),
            block_network=True,
        )
        try:
            allocated = CLOCK()
            if self.sb.object_id in self.ids:
                raise ValueError("Duplicate sandbox")
            self.ids.add(self.sb.object_id)
            if batch:
                row["sandbox_hash"] = hashlib.sha256(
                    self.sb.object_id.encode()
                ).hexdigest()
            row["lookup_and_budget_s"] = round(before - start, 4)
            row["create_s"] = round(allocated - before, 4)
            if not cached:
                self.sb.filesystem.write_bytes(
                    cloud.archive(self.files), "/tmp/checkout.zip"
                )
                if self.run(
                    ["python", "-m", "zipfile", "-e", "/tmp/checkout.zip", "/project"],
                    "/",
                )[0]:
                    raise ValueError("Checkout failed")
                self.sb.filesystem.write_text(self.r.rev, "/tmp/relay-revision")
            self.probe()
            ready = CLOCK()
            row["after_create_s"] = round(ready - allocated, 4)
            row["ready_s"] = round(ready - start, 4)
            if not cached:
                snap = self.sb.snapshot_filesystem(ttl=900)
                store.put(
                    self.key, {"image": snap.object_id, "revision": self.r.rev}, 840
                )
                row["snapshot_s"] = round(CLOCK() - ready, 4)
            # Verify the restored fixture with a real test, outside the startup timer.
            if cached:
                if batch:
                    row["ready_at_s"] = round(CLOCK() - batch.start, 6)
                    if self.run(self.tests)[0] != 1:
                        raise ValueError("Baseline must fail")
                    batch.barrier.wait(timeout=28)
                    row["released_at_s"] = round(CLOCK() - batch.start, 6)
                fixture = cloud.DEMOS[REPO]
                self.sb.filesystem.write_text(
                    fixture.fixed(), "/project/" + fixture.path
                )
                code, output = self.run(self.tests)
                if code or "4 checks passed" not in output:
                    raise ValueError("Fixture checks failed")
                if batch:
                    row["passed_at_s"] = round(CLOCK() - batch.start, 6)
                row["under_5s"] = ready - start < 5
            row["verified"] = True
        finally:
            self.sb.terminate(wait=True)
            row["terminated"] = True

    def benchmark(self, restores=2):
        if not 1 <= restores <= 100:
            raise ValueError("Choose 1 to 100 restores")
        usage = limits.overview()
        if os.getenv("RELAY_MODAL") != "1" or usage["starts"]["left"] < restores + 1:
            raise ValueError(
                "Requires Modal and enough starts for the seed and all restores"
            )
        limits.reserve(
            [(f"cloud:{int(store.now() // 86400)}", 1, usage["tasks"]["limit"])]
        )
        self.key = "benchmark-snapshot:" + store.uid()
        report = {
            "utc": datetime.now(UTC).isoformat(),
            "fixture": REPO,
            "revision": self.r.rev,
            "samples": self.samples,
            "requested_restores": restores,
        }
        try:
            self.measure(False)
            for _ in range(restores):
                self.measure(True)
            times = [sample["ready_s"] for sample in self.samples if sample["cached"]]
            report["median_cached_s"] = round(statistics.median(times), 4)
            report["p50_cached_s"] = report["median_cached_s"]
            report["p95_cached_s"] = sorted(times)[math.ceil(0.95 * restores) - 1]
            report["cached_under_5s"] = sum(
                sample.get("under_5s", False) for sample in self.samples
            )
        finally:
            store.forget(self.key)
            report["distinct_sandboxes"] = len(self.ids)
            print(json.dumps(report, indent=2), flush=True)


def summarize(rows):
    verified = [row for row in rows if row.get("verified") and row.get("terminated")]
    intervals = []
    for row in verified:
        intervals.extend([(row["ready_at_s"], 1), (row["released_at_s"], -1)])
    active = peak = 0
    for _, delta in sorted(intervals):
        active += delta
        peak = max(active, peak)
    distinct = len({row["sandbox_hash"] for row in verified})
    if distinct != len(verified):
        raise ValueError("Duplicate sandbox identity")
    return {"verified": len(verified), "distinct": distinct, "peak_ready": peak}


def ramp(maximum):
    sizes = [size for size in (1, 5, 25, 50, 100) if size <= maximum]
    usage = limits.overview()
    if (
        os.getenv("RELAY_MODAL") != "1"
        or maximum > usage["batch"]
        or sum(sizes) + 1 > usage["starts"]["left"]
        or sum(sizes) > usage["tasks"]["left"]
    ):
        raise ValueError("Insufficient benchmark allowance")
    seed = StartupProbe()
    seed.key = "benchmark-snapshot:" + store.uid()
    report = {
        "utc": datetime.now(UTC).isoformat(),
        "fixture": REPO,
        "revision": seed.r.rev,
        "seed": seed.samples,
        "batches": [],
    }
    try:
        seed.measure(False)
        for size in sizes:
            limits.reserve(
                [(f"cloud:{int(store.now() // 86400)}", size, usage["tasks"]["limit"])]
            )
            batch = SimpleNamespace(start=CLOCK(), barrier=threading.Barrier(size))

            def trial(index, batch=batch):
                probe = StartupProbe()
                probe.key = seed.key
                # Pace submissions below the Starter plan creation rate.
                time.sleep(max(0, batch.start + index / 14 - CLOCK()))
                try:
                    probe.measure(True, batch)
                except Exception as error:  # noqa: BLE001 - release peers on any SDK failure
                    batch.barrier.abort()
                    probe.samples[0]["error"] = type(error).__name__
                    print(type(error).__name__, file=sys.stderr, flush=True)
                return probe.samples[0]

            with ThreadPoolExecutor(max_workers=size) as pool:
                rows = list(pool.map(trial, range(size)))
            summary = summarize(rows)
            report["batches"].append(
                dict(
                    size=size,
                    elapsed_s=round(CLOCK() - batch.start, 4),
                    **summary,
                    samples=rows,
                )
            )
            print(size, summary, file=sys.stderr, flush=True)
            if summary["peak_ready"] != size:
                raise RuntimeError("Incomplete batch, stopping ramp")
    finally:
        store.forget(seed.key)
        print(json.dumps(report, indent=2), flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--restores", type=int, default=2)
    parser.add_argument("--mode", choices=["startup", "sandbox"], default="startup")
    parser.add_argument("--maximum", type=int, choices=[1, 5, 25, 50, 100], default=1)
    args = parser.parse_args()
    if args.mode == "sandbox":
        ramp(args.maximum)
    else:
        StartupProbe().benchmark(args.restores)
