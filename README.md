# Relay · Cloud coding harness

Relay takes a coding task from repository inspection to a tested diff. Review the evidence, download a patch, or explicitly approve a GitHub branch. The default demo works without API keys or paid services.

![Reviewing a verified TypeScript patch in the local replay dashboard](docs/review.png)

## Public portfolio

[Open the interactive demo](https://28-rohan.github.io/relay-portfolio/) or [view the recorded benchmarks](https://28-rohan.github.io/relay-portfolio/#benchmarks). Playback uses measured job intervals and illustrative intermediate steps. The patches come from three scripted fixtures. No credentials, provider calls, GitHub writes or remote code execution are available through the site.

The public repository contains only the compiled output and a `.nojekyll` marker. To rebuild, run `python -X utf8 -m benchmarks.portfolio` from the project root with Python and Node 24 available. Then run `npm ci --ignore-scripts` and `npm run portfolio` inside `web`. From the root, run `node tests/portfolio.cjs web/portfolio-dist` with Playwright and Chromium installed. Supply the hosted URL as a second argument to test the deployed demo.

Before publishing updates, review the fixture and benchmark JSON as public data, including anything available via Export JSON. Deploy only the tested `web/portfolio-dist` contents to the separate Pages repository. Keep the dashboard build, server, database, private runs and environment files out of that repository.

## Start locally

Use Docker Desktop with Linux containers and Docker Compose v2. Run these commands from the directory containing this README.

```sh
docker compose build api
docker compose up -d --no-build
```

Open [Relay](http://127.0.0.1:8787). The API binds to the loopback interface. The first build downloads the base images and dependencies. No model account or cloud subscription is needed for replay.

1. Select **Run demo batch** on an empty dashboard. If there are previous runs, choose **New run**, **Local replay**, and **All three demo repositories**.
2. Select **Fix product pagination**. In **Terminal**, confirm the original failure and the final three passing checks. The independent checks cover both pages and the empty page.
3. Open **Changes**. Inspect the one-line correction and download the patch. Prepared examples deliberately do not publish to GitHub.
4. Use **New run** to submit multiple tasks. Watch the status counts and select a run to inspect it. Try cancelling one while the others finish.
5. Open **Benchmarks** to compare replay, sandbox and live results. The displayed counts cover the latest 250 runs for this session.

Stop with `docker compose down`. The named PostgreSQL volume retains the local records. Start again with `docker compose up -d --no-build`. Rebuild the API image after changing source. That image also powers the worker.

## What runs where

| Mode | Execution | Evidence |
| --- | --- | --- |
| Local replay | Three fixed source pairs and deterministic repairs. Node.js and Python run real checks in temporary directories. | Orchestration, local tests, streaming and patch review. No AI or cloud isolation. |
| Sandbox | The same scripted cases in Modal. Each task starts in a separate environment. | Sandbox setup, cache and termination behavior. No model inference. |
| Live | One configured hosted model inspects files and requests bounded actions. The worker applies edits and tests them in fresh Modal environments. | Actual model and tool execution, subject to account access. |

Local replay never executes pasted repository code or model-generated text. Live mode is deliberately limited to small root-level projects and existing source file edits. It is a portfolio implementation for a trusted local operator. Keep it off the public internet.

## Measured results

Open [Benchmarks](http://127.0.0.1:8787/#benchmarks) to compare the two recorded 100-job local replays. Switch the replay delay or move across the timeline to inspect overlapping jobs and sampled test processes. Peak job overlap was 100 with the 350 ms delay and 87 without it. Both trials peaked at six local test processes. Neither trial used hosted models.

The Modal chart shows initial checkout and two cached restores against the five-second target. The restores took 3.19 and 3.12 seconds from lookup through readiness. These two observations exclude queueing and cannot establish a p95. Expand **Startup breakdown** for phase timings or use **Export JSON** for the recorded data. Recent workspace runs are separate.

The dashboard bundles the [benchmark reports](benchmarks/README.md) at build time. Rebuild the web app after replacing the reports. Opening this view uses no cloud credits.

## Run without Docker

Use Python 3.12, Node.js 24 or newer, and a virtual environment. The compiled dashboard is included. From PowerShell with uv installed, run the following commands.

```powershell
uv venv --python 3.12
uv pip install -r requirements.txt
.\.venv\Scripts\python.exe -m uvicorn relay.api:app --host 127.0.0.1 --port 8787 --no-access-log
```

With no DATABASE_URL or REDIS_URL the API uses SQLite in .relay and an eight-thread local executor. This mode loads variables from the process environment. Compose additionally loads .env. Run only one control plane on port 8787 at a time.

## Develop and verify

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

## Optional monitoring

Set GRAFANA_PASSWORD in your environment. After the main stack is running, use `docker compose -f compose.yaml -f monitoring.yaml up -d --no-build` to add the optional Prometheus and Grafana services. Open [Grafana](http://127.0.0.1:3030) and select the Relay dashboard. Stop both stacks with `docker compose -f compose.yaml -f monitoring.yaml down`. The monitoring configuration was validated separately from the core stack.

## Current limitations

- Hosted inference, real Modal workspaces, live GitHub authorization and publication need operator credentials and have not been exercised in the local replay tests.
- The five-second goal includes queueing and warm checkout. The cloud readiness probe checks the revision marker, nonempty checkout, and runtime or pytest availability. Project-specific dependency readiness is ultimately tested by the baseline command. Measure that separately before claiming the full startup objective.
- Provider data retention, billing and GitHub history are external. The 24-hour cleanup applies to harness records. Private repositories with dependencies require a prepared image.
- The initial version uses a single database schema created at startup. Add versioned migrations, stronger credential separation and a deployment-specific security review before operating as a multi-user service. Self-hosted sandboxes and agents collaborating on a single patch remain future work.
