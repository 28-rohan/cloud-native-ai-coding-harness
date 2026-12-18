"""One credential-free fixture, one seed, two restores. Run inside the Relay worker."""

import json
import os
import statistics
import time
from datetime import datetime, timezone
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

    def measure(self, cached):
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
                f = cloud.DEMOS[REPO]
                self.sb.filesystem.write_text(f.fixed(), "/project/" + f.path)
                code, output = self.run(self.tests)
                if code or "4 checks passed" not in output:
                    raise ValueError("Fixture checks failed")
                row["under_5s"] = ready - start < 5
            row["verified"] = True
        finally:
            self.sb.terminate(wait=True)
            row["terminated"] = True

    def benchmark(self):
        usage = limits.overview()
        if os.getenv("RELAY_MODAL") != "1" or usage["starts"]["left"] < 3:
            raise ValueError("Requires Modal and three available sandbox starts")
        limits.reserve(
            [(f"cloud:{int(store.now() // 86400)}", 1, usage["tasks"]["limit"])]
        )
        self.key = "benchmark-snapshot:" + store.uid()
        report = {
            "utc": datetime.now(timezone.utc).isoformat(),
            "fixture": REPO,
            "revision": self.r.rev,
            "samples": self.samples,
        }
        try:
            for cached in (False, True, True):
                self.measure(cached)
            times = [s["ready_s"] for s in self.samples if s["cached"]]
            report["median_cached_s"] = round(statistics.median(times), 4)
            report["cached_under_5s"] = sum(
                s.get("under_5s", False) for s in self.samples
            )
        finally:
            store.forget(self.key)
            report["distinct_sandboxes"] = len(self.ids)
            print(json.dumps(report, indent=2), flush=True)


if __name__ == "__main__":
    StartupProbe().benchmark()
