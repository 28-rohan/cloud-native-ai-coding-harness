# How Relay processes a task

```text
React + TypeScript
  │  POST /v1/batches                 ▲ event stream and review
  ▼                                   │
FastAPI ─────────────────────── PostgreSQL
  │                                  ▲
  │ IDs via Redis                    │ fenced events and patches
  ▼                                  │
Celery workers ──────────────────────┘
  ├── scripted demo → trusted temporary test directories
  └── hosted model → validated edit → isolated Modal test run

Reviewed fingerprint → approval → GitHub publisher → branch / PR
```

## Implementation map

| File | Responsibility |
| --- | --- |
| relay/api.py | FastAPI routes, session checks, batch and run status, SSE and metrics |
| relay/store.py | SQLAlchemy schema, record expiry, leases, cancellation, ordered events |
| relay/worker.py | Dispatch scan, Celery task, local pool, lease recovery and cleanup |
| relay/agent.py | Scripted replay, bounded model loop, diffs and verification |
| relay/fixtures.py | Three immutable examples and standalone checks |
| relay/cloud.py | Modal setup, network policy, cache and fresh test environments |
| relay/limits.py | Shared model and sandbox reservations |
| relay/models.py | OpenAI, Anthropic, Gemini requests and usage normalization |
| relay/github.py | App access, pinned archives, fork validation and publication |
| web/src | React dashboard and responsive styles |
| tests | Offline integration tests and provider doubles |
| benchmarks | Driver and recorded local runs |

## Durable state and retries

The portfolio build uses a compact schema. Runs also act as dispatch records. A batch is a common indexed ID. The queue receives a run ID, and the worker atomically claims a lease before doing work. The API scans for undispatched records and reoffers stalled deliveries. An old attempt cannot append new results once it loses the lease. Jobs may be attempted more than once. External model usage during a crashed attempt can still incur costs.

- **runs** holds the pinned source, owner, mode, task, timestamps, attempt, sandbox identifier, latest patch and verification outcome.
- **events** is ordered by run ID and sequence number. An SSE client resumes from Last-Event-ID. Selecting one task opens its event stream. The dashboard refreshes the run list every two seconds.
- **records** stores scoped, expiring idempotency receipts, session tokens, grants, snapshot references and approvals.
- **reservations** stores UTC quota counters by provider and time window. The counters hold no code or prompts.
- **totals** preserves anonymous duration and outcome data. The cleanup scan deletes finished run records and their events after 24 hours. The API rejects expired reads even before the next scan. Physical cleanup is periodic and depends on a running API. Database backups and old storage pages are outside this logical deletion rule.

The publisher is a module in the API process. The app and worker share a trusted control plane. Workers do not send GitHub tokens to the sandbox. For a hardened deployment, separate the publishing credentials and key-management service at the process and network boundaries.

## Contract example

A client can submit a scripted task from PowerShell against the default local server.

```powershell
$headers = @{ 'X-Relay' = '1'; 'Idempotency-Key' = [guid]::NewGuid().ToString() }
$job = Invoke-RestMethod -Method Post -Uri 'http://127.0.0.1:8787/v1/runs' -Headers $headers -ContentType 'application/json' -Body '{"repo":"demo/storefront","mode":"replay"}'
Invoke-RestMethod -Uri "http://127.0.0.1:8787/v1/runs/$($job.id)"
```

Reusing the same key and body returns the original submission. A different body with that key returns HTTP 409. Mutating endpoints require the X-Relay header. The [OpenAPI contract](http://127.0.0.1:8787/openapi.json) describes the running version.

| Route under /v1 | Result |
| --- | --- |
| POST /runs or /batches | One task or a list under tasks, then HTTP 202 with run IDs |
| GET /runs or /batches/{id} | Recent runs or the selected batch |
| GET /runs/{id}/events | Ordered progress, command output and state transitions |
| GET /batches/{id}/events | Batch snapshots until all tasks finish |
| GET /batches/{id}/activity | Observed model and command intervals for live runs |
| POST /runs/{id}/cancel or /retry | Fence active work or submit a new run |
| GET /runs/{id}/diff or /patch | Reviewed diff with digest or downloadable patch |
| POST /runs/{id}/approvals | Approval bound to the patch and destination |
| POST /approvals/{id}/publish | Create or reconcile the approved branch and PR |
| GET /approvals/{id}/publication | Recover publication status |

## Supported projects and failure cases

The three fixtures cover TypeScript, JavaScript, and Python. Live checkout accepts up to 12 MB compressed and 30 MB expanded, with at most 5,000 entries. It skips hidden files, symlinks, binary content, credential-like paths and files above 2 MB. Projects depending on these inputs or an external service may fail. The harness supports root npm or pnpm test scripts, pytest and uv-based pytest. It recognizes a subset of successful test summaries. An unrecognized result stays unverified. Review test output even when a suite passes.

Private prompts, patches, edited files, event bodies, cached source and GitHub access tokens use authenticated encryption. Repository identifiers, run counts, branch names and timing metadata are visible to the trusted database. The worker checks permission and consent before private model calls. GitHub publication rechecks access and base revision. GitHub Actions may run when the approved branch is pushed.

If no workers start, inspect `docker compose logs --tail 50 api worker` and verify database and Redis health. If a run is interrupted, the worker lease expires after 90 seconds without renewal. The scheduler allows three attempts. Modal workspaces also have a ten-minute lifetime. Use the retry button after correcting a configuration or quota problem. Download patches before expiry.
