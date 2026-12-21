# Relay · Cloud coding agent harness

[**Try the live demo**](https://28-rohan.github.io/relay-portfolio/) · [Watch the workflow (54s)](#how-relay-fixed-its-own-github-url-parser) · [See merged PR #1](https://github.com/28-rohan/cloud-native-ai-coding-harness/pull/1) · [Explore benchmarks](https://28-rohan.github.io/relay-portfolio/#benchmarks) · [Run locally](#run-locally)

Relay turns a coding task into a tested patch. A worker checks out a specific Git commit, asks a hosted model for edits and runs tests in an isolated Modal sandbox. The developer can follow the run in React, inspect the diff and decide whether to download it or open a pull request.

[![Relay overview with the workflow video, PR replay and benchmark results](docs/portfolio-home.png)](https://28-rohan.github.io/relay-portfolio/)

**Try it in a minute.** Select [Explore a real run](https://28-rohan.github.io/relay-portfolio/#runs) to follow PR #1 or [watch the demo](https://28-rohan.github.io/relay-portfolio/) for a 54-second walkthrough. [Benchmarks](https://28-rohan.github.io/relay-portfolio/#benchmarks) includes the separate 100-job replay with recorded timings and illustrative steps. The public site runs in your browser without an account, model calls or sandbox access.

## How Relay fixed its own GitHub URL parser

[![Watch the 54-second Relay demo from task creation through patch verification and pull request approval](docs/workflow-preview.png)](docs/relay-workflow.mp4?raw=true)

[**Watch or download the video**](docs/relay-workflow.mp4?raw=true) (MP4, 54 seconds, 2 MB). This captioned dashboard replay uses the original run events, test results and patch from PR #1. The task prompt is shortened and the timing is condensed.

[**Merged PR #1**](https://github.com/28-rohan/cloud-native-ai-coding-harness/pull/1) · [Review the diff](https://github.com/28-rohan/cloud-native-ai-coding-harness/pull/1/files) · [See CI checks](https://github.com/28-rohan/cloud-native-ai-coding-harness/pull/1/checks)

Relay accepted `https://github.com/owner/repo` but rejected `https://www.github.com/owner/repo`. From the React dashboard, we asked Relay to update its own parser to accept both forms while still rejecting nested URLs and other hosts.

1. **Autonomous edit.** Gemini read `relay/github.py` and changed the parser to strip either GitHub prefix exactly once. The existing owner and repository validation stayed in place. The patch touched one file, adding five lines and removing six.
2. **Sandbox verification.** The run reached its token limit after saving the edit. We added **Verify saved patch** to the dashboard and used it to test that exact diff in a fresh Modal sandbox. All **25 tests passed** without another model call.
3. **Review and merge.** After the diff was reviewed and approved in the dashboard, Relay pushed a branch and opened PR #1. Both GitHub Actions checks passed, and the maintainer manually merged the change into `main`.

## More examples

In a [live run on fastapi_blog](https://github.com/28-rohan/fastapi_blog/pull/2), Gemini added `GET /version` using the FastAPI application's existing version. Relay checked that the home route still returned HTTP 200 and that the new endpoint returned the expected JSON. Both checks passed in a fresh sandbox. After review, Relay pushed a separate branch and opened the PR.

The same dashboard shows the failing baseline, terminal output and final diff. In this local TypeScript example, the first page skipped five products. The fix converts a one-based page number to a zero-based offset.

![Local Relay dashboard showing three passing checks and a one-line pagination fix in products.ts](docs/review.png)

## Architecture

![Private React and FastAPI control plane with Redis, Celery, PostgreSQL, hosted models and Modal. A separate GitHub Pages site serves static playback.](docs/relay-architecture.svg)

- **Dispatch and recovery.** FastAPI records each task in PostgreSQL and sends its ID through Redis. A Celery worker claims a time-limited lease. If it loses the lease, it can no longer append events or overwrite a newer result.
- **Execution and cost control.** The worker validates model actions and applies edits to a fresh checkout for verification. Shared counters limit cloud tasks, sandbox starts, model requests and estimated tokens. The dashboard streams ordered events over Server-Sent Events (SSE).
- **Publication.** Approval binds the destination, base commit and SHA-256 of the reviewed patch. The API checks them again before creating a branch. For a public project without direct write access, the developer can choose a writable fork and finish the PR on GitHub.

[Implementation map and recovery behavior](docs/architecture.md) · [Provider setup and spending controls](docs/integrations.md)

## Benchmark results

### Concurrent cloud sandboxes

Relay held **100 distinct Modal sandboxes ready at once** while running a scripted Python regression. Every sandbox reproduced the leap-year bug, waited for the rest of its batch, applied the same fix and passed four checks. All **181 of 181** fixtures passed across batches of 1, 5, 25, 50 and 100. The largest batch took 15.52 seconds including teardown.

This measures sandbox capacity with a synchronized start for the fixes. The trial used zero model calls. [Inspect sandbox identities and timing intervals](benchmarks/modal-ramp.json) · [Read the method](benchmarks/README.md#concurrent-sandboxes)

### Cached sandbox startup

Across [30 sequential restores](benchmarks/cached-30.json) of the Python calendar fixture, **p50 was 3.17 s and p95 was 3.41 s**. All 30 reached readiness in under five seconds. The initial checkout took 6.11 s. Timing includes image lookup, allocation, revision verification and loading pytest. It excludes API queueing, worker dispatch, snapshot creation, fixture tests and teardown.

### Model evaluation

We selected 20 historical Python bugs from [more-itertools](https://github.com/more-itertools/more-itertools). Each upstream regression failed on the parent revision and passed with the original fix. Relay supplied the buggy function or class and a short description. An edit counted as resolved only when the entire targeted test class passed with the expected test count.

| Model | Resolved | Resolve rate | Mean model cost per bug | Mean API calls per bug |
| --- | ---: | ---: | ---: | ---: |
| Gemini 3.1 Flash Lite | 10/20 | 50% | $0.00 (free tier) | 2.00 |

Each case allowed two edit proposals and up to five API calls including retries. One interrupted case and one case that exhausted its token allowance count as unresolved. The mean includes three reserved requests for the interrupted case. Tests ran locally in isolated Docker containers. Cost covers the model API only. This small sample measures repair with a known bug location. The model may have encountered public fixes during training.

[Case manifest](benchmarks/cases.json) · [Per-case results](benchmarks/gemini-20.json) · [Evaluation protocol](benchmarks/README.md#localized-python-repair)


### Local scheduling

Two 100-job batches ran on Docker Desktop with 12 CPUs, one 100-thread Celery worker and six test slots. Each batch repeated three scripted tasks across TypeScript, Python and JavaScript. All **200 patches passed verification** across the two trials.

| Replay delay per step | Verified | Peak overlapping jobs | Peak test processes | Wall time | Jobs/s | p95 completion |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| [350 ms](benchmarks/local-100-0.35.json) | 100/100 | 100 | 6 | 8.944 s | 11.18 | 8.71 s |
| [None](benchmarks/local-100-0.json) | 100/100 | 87 | 6 | 9.546 s | 10.48 | 9.30 s |

All 100 jobs overlapped for **2.84 seconds** in the first trial. Job lifetimes include waits and replay delays. The six test slots limited simultaneous test execution. These trials measure local scheduling and make no hosted model calls.

[![Interactive benchmarks comparing the 100-job concurrency timeline and initial versus cached Modal startup against a five-second target](docs/benchmark-charts.png)](https://28-rohan.github.io/relay-portfolio/#benchmarks)

[Reproduce the trials and inspect raw evidence](benchmarks/README.md) · [Explore the interactive results](https://28-rohan.github.io/relay-portfolio/#benchmarks)

## Run locally

Use Docker Desktop with Linux containers and Compose v2. **Local replay requires no API keys.** For a fresh checkout, run the following once from the repository root with Python 3.12. It creates an ignored `.env` with a random database password and refuses to overwrite an existing file.

```sh
python -c "import pathlib,secrets; pathlib.Path('.env').open('x').write('RELAY_DB_PASSWORD='+secrets.token_hex(32)+'\n')"
```

Keep this password with the PostgreSQL volume. If you already have a database, set `RELAY_DB_PASSWORD` to its current role password. Changing the file alone will not rotate an existing role. Start the stack with the following commands.

```sh
docker compose build api
docker compose up -d --no-build
```

Open [Relay on localhost](http://127.0.0.1:8787/) and select **Run demo batch**. If the dashboard already contains runs, choose **New run → Local replay → All three demo repositories**. Select a task to inspect **Activity**, **Terminal** and **Changes**.

| Mode | Code and tests | Requirements |
| --- | --- | --- |
| Local replay | Scripted edits to bundled fixtures with real Node.js and Python checks in temporary directories | Local runtime only |
| Sandbox | Scripted fixtures tested in isolated cloud environments | Modal account and sandbox allowance |
| Live AI | Model-directed edits and tests on a pinned repository revision | Modal, a configured Gemini, OpenAI or Anthropic provider, and GitHub App access for private repositories or publishing |

Stop with `docker compose down`. PostgreSQL records persist in a named volume. Rebuild the API image after source changes because the worker uses the same image.

## Scope and safeguards

Relay is designed for a trusted local operator. Keep the control plane on loopback. The [public site](https://28-rohan.github.io/relay-portfolio/) serves only compiled assets from a [separate repository](https://github.com/28-rohan/relay-portfolio).

- Live mode targets small root-level projects and edits existing source files. Agents work independently.
- Private code sharing requires provider eligibility and explicit repository consent. Private projects with dependencies need a prepared sandbox image.
- Relay expires completed runs and their events after 24 hours. External provider logs, backups and published GitHub history have separate retention policies.
- A multi-user deployment would need stronger credential separation, versioned database migrations and a security review.

## Development

### Run without Docker

Use Python 3.12, Node.js 24 or newer, and a virtual environment. The compiled dashboard is included. From PowerShell with uv installed, run the following commands.

```powershell
uv venv --python 3.12
uv pip install -r requirements.txt
.\.venv\Scripts\python.exe -m uvicorn relay.api:app --host 127.0.0.1 --port 8787 --no-access-log
```

With no DATABASE_URL or REDIS_URL the API uses SQLite in .relay and an eight-thread local executor. This mode loads variables from the process environment. Compose additionally loads .env. Run only one control plane on port 8787 at a time.

### Develop and verify

```sh
python -m pytest -q
cd web
npm ci --ignore-scripts
npm run build
```

Use the activated Python environment for tests. The suite creates a disposable database, uses the bundled fixtures, and substitutes simulated network services. The CI job has no cloud credentials. The dashboard uses React, TypeScript, Tailwind CSS and Vite. FastAPI serves the compiled bundle from web/dist.

- [Cloud, provider and GitHub configuration](docs/integrations.md)
- [Runtime architecture, operational limits and recovery](docs/architecture.md)
- [Interactive API reference](http://127.0.0.1:8787/docs) and [OpenAPI JSON](http://127.0.0.1:8787/openapi.json)
- [Metrics endpoint](http://127.0.0.1:8787/metrics)

### Optional monitoring

Set GRAFANA_PASSWORD in your environment. After the main stack is running, use `docker compose -f compose.yaml -f monitoring.yaml up -d --no-build` to add the optional Prometheus and Grafana services. Open [Grafana](http://127.0.0.1:3030) and select the Relay dashboard. Stop both stacks with `docker compose -f compose.yaml -f monitoring.yaml down`. The monitoring configuration was validated separately from the core stack.

### Rebuild the portfolio

The public repository contains only the compiled output and a `.nojekyll` marker. To rebuild, run `python -X utf8 -m benchmarks.portfolio` from the project root with Python and Node 24 available. Then run `npm ci --ignore-scripts` and `npm run portfolio` inside `web`. From the root, run `node tests/portfolio.cjs web/portfolio-dist` with Playwright and Chromium installed. Supply the hosted URL as a second argument to test the deployed demo.

Before publishing updates, review the fixture and benchmark JSON as public data, including anything available via Export JSON. Deploy only the tested `web/portfolio-dist` contents to the separate Pages repository. Keep the dashboard build, server, database, private runs and environment files out of that repository.
