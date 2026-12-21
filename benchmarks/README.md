# Relay benchmark methodology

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

## Modal trials on 21 December 2026

### Concurrent sandboxes

The [raw concurrency report](modal-ramp.json) covers one seed and 181 network-blocked restores of the calendar fixture. Each group used a fresh set of Modal sandbox IDs. The harness recorded SHA-256 hashes of the IDs, timestamps relative to batch start, and verification and termination flags. The seed ran outside the timed batches.

| Requested | Peak ready together | Passed | Wall time |
| ---: | ---: | ---: | ---: |
| 1 | 1 | 1 | 6.2472 s |
| 5 | 5 | 5 | 6.0877 s |
| 25 | 25 | 25 | 8.1760 s |
| 50 | 50 | 50 | 10.0549 s |
| 100 | 100 | 100 | 15.5249 s |

The probe started up to 14 submissions per second inside one worker process. Each thread checked the pinned revision and pytest availability, reproduced the failing baseline, then waited at a barrier. Once all peers arrived, each sandbox applied the scripted leap-year correction, ran four checks and terminated. The peak counts overlapping intervals from readiness to barrier release for distinct verified sandboxes. This includes waiting time. The measurement establishes simultaneous sandbox capacity for one small fixture. It does not measure simultaneous model requests, CPU execution, or end-to-end API and Celery throughput.

### Sequential startup

In a separate [30-restore trial](cached-30.json), one initial checkout reached readiness in 6.1115 s and snapshot creation took 1.2875 s. All 30 fresh restores passed four checks and reached readiness under five seconds. Median startup was **3.1696 s** and nearest-rank p95 was **3.4136 s** (29th ordered sample). No failed starts were excluded. This replaces the [two-restore pilot](cached-modal.json) as the headline result.

Startup includes Modal app and image lookup, budget reservation, allocation, revision verification and importing pytest. It excludes queueing, dispatch, snapshot creation, fixture tests and teardown. Larger repositories and other dependency stacks may behave differently.

### Reproduction

Use PowerShell from the project root with a running Relay worker and valid Modal credentials. Both probes consume credits. Check account limits and remaining task and start allowances first. The sequential trial requires 31 starts and one task. The ramp requires 182 starts, 181 tasks and a batch limit of 100. The worker shares reservations with the dashboard. The probes do not change configured limits. Start with a smaller maximum on constrained accounts.

```powershell
Get-Content -Raw benchmarks/cached.py | docker compose exec -T -e SANDBOX_SECONDS=40 worker python - --restores 30 > startup.json
Get-Content -Raw benchmarks/cached.py | docker compose exec -T -e SANDBOX_SECONDS=55 worker python - --mode sandbox --maximum 100 > ramp.json
```

The dedicated sandbox probe uses a single snapshot and one sandbox per fixture. The normal API submission client in `run.py` measures a different path and may allocate additional sandboxes for verification. The ramp stops on an incomplete batch.

## Localized Python repair

The [manifest](cases.json) pins 20 historical bug-fix commits in [more-itertools](https://github.com/more-itertools/more-itertools), their affected definitions, short bug descriptions and upstream unittest classes. For each case, the tests from the fix revision had to fail on its first parent and pass after replacing the source module with the upstream version. We excluded one candidate whose tests already passed and another whose definition exceeded the 6,500-character limit before sending any model requests.

The evaluator uses Relay's Gemini request and response adapters. It sends the original function or class and issue description, omitting the reference fix and test code. Each candidate is one exact text replacement. A failed attempt receives generic feedback and can try once more against the original. Each test runs in a fresh, network-disabled Python 3.12 Docker container with a read-only root, temporary scratch space, no host mounts and an eight-second timeout. Passing requires exit code zero and the reference test count. The [run report](gemini-20.json) records API requests including transient errors, usage tokens returned by the model, outcomes and free-tier API cost.

Gemini 3.1 Flash Lite resolved **10/20 (50%)**, averaging 2.00 request reservations per case at $0.00 API cost. The 40 reservations include retries and three recorded in the local ledger for an interrupted seekable case. Its response status and token usage are unknown. The distinct_permutations case exhausted its estimated token allowance after a failed proposal and service errors. Both count as unresolved.

This small curated study isolates edit quality. Bug localization, repository navigation and pull request delivery are outside the score. Historical public fixes may appear in training data. Local compute is excluded from API cost. The study covers one model on one Python library.

To repeat, install the project requirements, make the local `python:3.12-slim` image available and run the controls first. The second command uses the verified manifest from the first. It sends public source to Gemini and assumes a confirmed free-tier project with `GEMINI_API_KEY`, `GEMINI_MODEL`, and token and rate allowances set in the environment. Use a separate `RELAY_DATA` directory for local quota accounting. The measured run used Gemini 3.1 Flash Lite, a 24,000 estimated-token cap per case and at most five requests per bug including retries.

```powershell
git clone https://github.com/more-itertools/more-itertools.git ../more-itertools
python -m benchmarks.repair ../more-itertools controls.json
python -m benchmarks.repair ../more-itertools results.json --cases controls.json --free-tier
```

Use `--resume` with the same output to continue after a provider interruption. Run `python -m pytest tests/test_benchmark_evidence.py` to check the committed measurements offline.
