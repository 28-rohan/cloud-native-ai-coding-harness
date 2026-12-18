# Reproducing the scheduler benchmark

## Isolated 100-job trials on 18 December 2026

The worker ran commit `3b33b05` with 100 Celery threads and six local test slots. Docker reported 12 CPUs and 6.65 GiB of memory. Each trial used a fresh PostgreSQL database in memory and Redis on an internal Docker network. Both trials ran 34 storefront, 33 calendar and 33 checkout tasks. The original checks failed as expected and the patched code passed 366 assertions per batch. All tasks used the fixture model and zero tokens.

| Replay delay per step | Verified | Peak jobs | Peak test processes | Wall time | Jobs/s | p95 ready | p95 complete |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| [350 ms](local-100-0.35.json) | 100/100 | 100 | [6](local-100-0.35-processes.json) | 8.944 s | 11.18 | 2.715 s | 8.708 s |
| [0 ms](local-100-0.json) | 100/100 | 87 | [6](local-100-0-processes.json) | 9.546 s | 10.48 | 5.310 s | 9.300 s |

Peak jobs counts overlapping worker start-to-end intervals, including waiting and replay delays. All 100 jobs overlapped for 2.836 seconds in the first batch. The second batch began completing jobs before all 100 started. Each trial is a single observation, so the wall times cannot establish a speed advantage. The p95 values use the 95th sorted timestamp difference from acceptance, including queue time. Local readiness measures entry into replay, not cloud sandbox startup.

The process files contain pairs of Unix timestamps and observed Python or Node test process counts. The sampler scans Linux /proc with a 5 ms pause between scans. The maximum observed matches the six-slot limit in both trials.

To repeat with Docker Desktop and PowerShell, build the harness image with `docker compose build api` from the repository root. Ensure the postgres:16-alpine and redis:7-alpine images are local. Run the following commands sequentially. Each overwrites the corresponding local JSON reports and removes its temporary stack. The regular dashboard data stays separate.

```powershell
./benchmarks/local.ps1 -Delay 0.35
./benchmarks/local.ps1 -Delay 0
```

## Earlier trials

Both recorded runs used Docker Desktop on Windows, Linux containers, FastAPI, PostgreSQL 16, Redis 7, one Celery thread-pool worker and three repeated fixtures. They ran with no paid model calls or Modal workspaces. Raw reports retain the fixture digest, timestamps, result, and test summary per run.

| Trial | Worker threads | Correct patches | Peak overlapping jobs | Wall time |
| --- | ---: | ---: | ---: | ---: |
| [Default pool](replay-100.json) | 8 | 100 / 100 | 8 | 46.009 s |
| [Expanded pool](replay-104.json) | 104 | 104 / 104 | 104 | 11.351 s |

These are individual observations, not a controlled speed comparison. Each job performs a scripted correction and runs the original and corrected code with independent assertions. The replay includes a configurable delay between events to make the UI readable. Job intervals include time spent waiting for a local process slot. In the expanded trial, at most six test subprocesses ran together.

## Reproduce

Start Relay as described in the main README. In PowerShell with Python 3.12 available, run the following from the project root.

```powershell
python benchmarks/run.py --count 100 --output first.json
$env:WORKERS='104'
docker compose up -d --no-build worker
python benchmarks/run.py --count 104 --output expanded.json
$env:WORKERS='8'
docker compose up -d --no-build worker
```

Wait for the queue to clear before changing worker counts. Each output file uses a separate name to keep the included evidence intact. The client exits nonzero for incomplete results.

## Cached Modal startup probe

On 18 December 2026 the [calendar fixture trial](cached-modal.json) measured three distinct Modal sandboxes. Initial checkout took 6.0642 seconds to reach readiness, followed by 1.3364 seconds to create the snapshot. Cached restores took **3.1882 and 3.1239 seconds** (median 3.1561 seconds). Both passed the revision and runner probes, followed by four fixture checks each. All three sandboxes terminated. The test used three sandbox starts and no model calls.

Run `Get-Content -Raw benchmarks/cached.py | docker compose exec -T worker python -` in PowerShell from the project root with Relay running and Modal enabled. This consumes one cloud task and up to three sandbox starts. Check both limits and the provider balance first. No model is called.

The probe seeds a short-lived filesystem snapshot from the bundled calendar fixture and restores it sequentially into two fresh network-blocked sandboxes. It times app and image lookup, the budget reservation, sandbox creation, and Relay's revision and pytest readiness commands. The seed timing also includes checkout. Each restore must pass four fixture checks after applying the bundled correction. Snapshot creation, post-readiness tests and teardown are outside the readiness timer. API queueing, Celery dispatch and dashboard polling are excluded.

Use this as a small feasibility check. Two restores cannot establish a reliable p95 or an end-to-end service objective. Use the full submission benchmark below for that.

## Cloud trials still required

1. Confirm available sandbox credits and provider request and token quotas. Set conservative limits. Start with one public fixture. Stop before any charge if coverage is uncertain.
2. Use `--mode sandbox` for infrastructure-only testing. Prime each fixture once. Repeat cached starts with `--interval 1`, and run simultaneous submissions separately. Set CLOUD_BATCH_LIMIT and DAILY_SANDBOX_STARTS deliberately. A job can consume several starts.
3. Use `--mode live --provider gemini` or another eligible configured provider for actual model calls. Run batches of 1, 5, 25, 50, then 100+ only if covered. Avoid unrelated submissions during a trial.
4. Compare identical fixture versions, language mix and limits. Record provider/model, wall time, accepted-to-ready p50 and p95, cache hits, setup failures, elapsed time to baseline, and test results. Treat any setup failure as a missed target. Report the total sample size including failures, even when latency percentiles cover successful starts only.
5. Count overlapping live model requests and sandbox commands separately from overall worker overlap. The benchmark records completed event intervals. Verify distinct sandbox identities and successful provider calls before claiming live concurrency. Exclude retries, rate-limit waits and idle jobs from any published claim.

The three repeated tasks test the harness. Performance on an independent set of unfamiliar issues requires a separate evaluation.
