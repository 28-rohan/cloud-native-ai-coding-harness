# Reproducing the scheduler benchmark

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

## Cloud trials still required

1. Confirm available sandbox credits and provider request and token quotas. Set conservative limits. Start with one public fixture. Stop before any charge if coverage is uncertain.
2. Use `--mode sandbox` for infrastructure-only testing. Prime each fixture once. Repeat cached starts with `--interval 1`, and run simultaneous submissions separately. Set CLOUD_BATCH_LIMIT and DAILY_SANDBOX_STARTS deliberately. A job can consume several starts.
3. Use `--mode live --provider gemini` or another eligible configured provider for actual model calls. Run batches of 1, 5, 25, 50, then 100+ only if covered. Avoid unrelated submissions during a trial.
4. Compare identical fixture versions, language mix and limits. Record provider/model, wall time, accepted-to-ready p50 and p95, cache hits, setup failures, elapsed time to baseline, and test results. Treat any setup failure as a missed target. Report the total sample size including failures, even when latency percentiles cover successful starts only.
5. Count overlapping live model requests and sandbox commands separately from overall worker overlap. The benchmark records completed event intervals. Verify distinct sandbox identities and successful provider calls before claiming live concurrency. Exclude retries, rate-limit waits and idle jobs from any published claim.

The three repeated tasks test the harness. Performance on an independent set of unfamiliar issues requires a separate evaluation.
