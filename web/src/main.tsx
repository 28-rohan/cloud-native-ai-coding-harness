import React, { useEffect, useState, useRef } from "react";
import { createRoot } from "react-dom/client";
import {
  Activity,
  ArrowUpRight,
  ArrowLeft,
  Box,
  Braces,
  ChevronDown,
  Check,
  CheckCircle2,
  Clock3,
  CodeXml,
  Copy,
  Download,
  FileCode2,
  GitBranch,
  GitFork,
  GitPullRequest,
  GitCommitHorizontal,
  Layers3,
  ListFilter,
  LoaderCircle,
  Plus,
  RotateCcw,
  Search,
  Settings2,
  Square,
  SquareTerminal,
  Workflow,
  X,
  XCircle,
  TriangleAlert,
  Play,
  Radio,
  Server,
  ChartColumn,
  ArrowRight,
  ChevronRight,
} from "lucide-react";
import "@fontsource-variable/inter";
import "@fontsource/ibm-plex-mono/400.css";
import "./style.css";

const RecordedBenchmarks = React.lazy(() => import("./RecordedBenchmarks"));

function App() {
  const [cfg, C] = useState<Config>(),
    [runs, R] = useState<Run[]>([]),
    [selected, S] = useState(""),
    [filter, F] = useState("All runs"),
    [query, Q] = useState(""),
    [dlg, D] = useState(""),
    [error, E] = useState(""),
    [mobile, B] = useState(false),
    [page, P] = useState(
      location.hash === "#benchmarks" ? "Benchmarks" : "Runs",
    );
  useEffect(() => {
    const sync = () =>
      P(location.hash === "#benchmarks" ? "Benchmarks" : "Runs");
    window.addEventListener("hashchange", sync);
    return () => window.removeEventListener("hashchange", sync);
  }, []);
  const refresh = async (id?: string) => {
    try {
      const rows = await api("runs");
      R(rows);
      if (id) {
        S(id);
        B(true);
        Q("");
        F("All runs");
        if (location.hash === "#benchmarks") location.hash = "";
        P("Runs");
      }
      E("");
    } catch (e) {
      E((e as Error).message);
    }
  };
  useEffect(() => {
    api("config")
      .then(C)
      .catch((e) => E(e.message));
    refresh();
    const t = setInterval(() => {
      refresh();
      api("config")
        .then(C)
        .catch(() => {});
    }, 2000);
    return () => clearInterval(t);
  }, []);
  const list = runs.filter(
    (r) =>
      (filter === "All runs" ||
        (filter === "Active" && !r.ended) ||
        (filter === "Ready" && done(r)) ||
        (filter === "Stopped" && r.ended && !done(r))) &&
      [r.repo, r.task, r.id]
        .join(" ")
        .toLowerCase()
        .includes(query.toLowerCase()),
  );
  const active = list.find((r) => r.id === selected) || list[0];
  const completed = runs.filter(done),
    work = runs.filter((r) => !r.ended),
    stopped = runs.filter((r) => r.ended && !done(r));
  const stats = [
    ["Total runs", runs, Layers3, "slate"],
    ["Active", work, Activity, "orange"],
    ["Ready for review", completed, CheckCircle2, "green"],
    ["Stopped", stopped, XCircle, "gray"],
  ] as const;
  const close = () => D("");
  return (
    <>
      <header>
        <div className="wrap bar">
          <div className="brand">
            <Mark />
            Relay
          </div>
          <nav>
            {["Runs", "Benchmarks"].map((n, i) => (
              <button
                className={page === n ? "current" : ""}
                onClick={() => {
                  location.hash = i ? "benchmarks" : "";
                  P(n);
                }}
                key={n}
              >
                {i ? <ChartColumn size={16} /> : <Workflow size={16} />}
                {n}
              </button>
            ))}
          </nav>
          <div className="right">
            <span className="system">
              <i />
              {cfg?.engine || "Connecting"}
            </span>
            <button
              aria-label="Settings"
              title="Settings"
              onClick={() => D("settings")}
              className="plain"
            >
              <Settings2 size={18} />
            </button>
            <button className="avatar" onClick={() => D("settings")}>
              {cfg?.user?.slice(0, 2).toUpperCase() || "LO"}
            </button>
          </div>
        </div>
      </header>
      <main className="wrap">
        <div className="row heading">
          <div>
            <h1>{page === "Runs" ? "Agent runs" : "Benchmarks"}</h1>
            <p>
              {page === "Runs"
                ? "Monitor execution, inspect changes, and review patches."
                : "Recorded local concurrency and Modal startup trials, followed by your recent runs."}
            </p>
          </div>
          <button
            className="primary"
            disabled={!cfg}
            onClick={() => D("create")}
          >
            <Plus size={18} /> New run
          </button>
        </div>
        {error && <p className="error">{error}</p>}
        {page === "Benchmarks" ? (
          <>
            <React.Suspense fallback={<p>Loading benchmark reports…</p>}>
              <RecordedBenchmarks />
            </React.Suspense>
            <h2>Recent workspace runs</h2>
            <p style={{ marginBottom: 14 }}>
              {runs.length} recent {runs.length === 1 ? "run" : "runs"} in this
              session · updated every 2 seconds · separate from recorded trials
            </p>
            <Bench rows={runs} />
          </>
        ) : (
          <>
            <section className="metrics panel">
              {stats.map(([n, items, I, c]) => (
                <div key={n}>
                  <i className={c}>
                    <I size={19} />
                  </i>
                  <div>
                    <small>{n}</small>
                    <b>{items.length}</b>
                  </div>
                </div>
              ))}
            </section>
            {runs.length ? (
              <div className={"split " + (mobile ? "show" : "")}>
                <aside className="panel">
                  <div className="tools">
                    <div className="search">
                      <Search size={16} />
                      <input
                        placeholder="Search runs"
                        value={query}
                        onChange={(e) => Q(e.target.value)}
                      />
                    </div>
                    <label className="filter">
                      <ListFilter size={15} />
                      {filter}
                      <ChevronDown size={13} />
                      <select
                        aria-label="Filter runs"
                        value={filter}
                        onChange={(e) => F(e.target.value)}
                      >
                        {["All runs", "Active", "Ready", "Stopped"].map((n) => (
                          <option key={n}>{n}</option>
                        ))}
                      </select>
                    </label>
                  </div>
                  <div className="entries">
                    {list.map((r) => (
                      <button
                        key={r.id}
                        className={"entry " + (active === r ? "chosen" : "")}
                        onClick={() => {
                          S(r.id);
                          B(true);
                        }}
                      >
                        <Status r={r} icon />
                        <div>
                          <b>{r.task}</b>
                          <Repo r={r} />
                          <div className="sub">
                            <span>
                              {r.id.slice(0, 7)} · {clock(r.accepted)}
                            </span>
                            <span>{age(r)}</span>
                          </div>
                        </div>
                      </button>
                    ))}
                    {!list.length && <p className="pad">No matching runs.</p>}
                  </div>
                </aside>
                {active ? (
                  <Detail
                    key={active.id}
                    r={active}
                    refresh={refresh}
                    back={() => B(false)}
                  />
                ) : (
                  <div className="empty panel">
                    <button
                      className="mini"
                      onClick={() => {
                        F("All runs");
                        Q("");
                        B(false);
                      }}
                    >
                      Clear filters
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <section className="empty panel">
                <div className="art">
                  <span>
                    <GitBranch />
                  </span>
                  <i></i>
                  <Mark />
                  <i></i>
                  <span>
                    <CheckCircle2 />
                  </span>
                </div>
                <h2>Run your first coding task</h2>
                <p>
                  Try three bundled repositories with scripted fixes and real
                  tests.
                  <br />
                  No API keys or cloud credits required.
                </p>
                <button
                  className="dark"
                  disabled={!cfg}
                  onClick={async () => {
                    try {
                      const r = await api("batches", {
                        tasks: cfg!.demos.map((d) => ({ repo: d.repo })),
                      });
                      refresh(r.id);
                    } catch (e) {
                      E((e as Error).message);
                    }
                  }}
                >
                  <Play size={15} /> Run demo batch
                </button>
              </section>
            )}
          </>
        )}
        <footer>
          <span>Relay / Developer workspace</span>
          <span>Private data expires in 24 hours</span>
        </footer>
      </main>
      {cfg && dlg === "create" && (
        <Create
          c={cfg}
          close={close}
          created={(id) => {
            close();
            refresh(id);
          }}
        />
      )}
      {cfg && dlg === "settings" && (
        <Dialog title="Workspace settings" close={close}>
          <p>
            Provider keys and spending limits are managed on the server. Local
            replay never contacts a model.
          </p>
          {cfg.providers.map((p) => (
            <div className="row setting" key={p.id}>
              <b>{p.id}</b>
              <span>{p.enabled ? p.model : "Disabled"}</span>
            </div>
          ))}
          <div className="row setting">
            <b>Modal</b>
            {cfg.cloud ? "Enabled" : "Disabled"}
          </div>
          <Allowance c={cfg} provider="gemini" />
          {cfg.user && <ProviderAccess cfg={cfg} />}
          {cfg.user ? (
            <button
              className="mini"
              onClick={async () => {
                await api("logout", {});
                location.reload();
              }}
            >
              Sign out of {cfg.user}
            </button>
          ) : cfg.github ? (
            <a href="/v1/auth/github/start" className="dark">
              Connect GitHub
            </a>
          ) : (
            <p>
              GitHub is offline. Configure the GitHub App in the server
              environment to connect a repository.
            </p>
          )}
        </Dialog>
      )}
    </>
  );
}
function ProviderAccess({ cfg }: { cfg: Config }) {
  const [repo, R] = useState(""),
    [p, P] = useState("gemini"),
    [result, M] = useState("");
  return (
    <>
      <label>
        Revoke private repository access
        <input
          placeholder="owner/repository"
          value={repo}
          onChange={(e) => R(e.target.value)}
        />
      </label>
      <select
        aria-label="Provider"
        value={p}
        onChange={(e) => P(e.target.value)}
      >
        {cfg.providers.map((x) => (
          <option key={x.id}>{x.id}</option>
        ))}
      </select>
      <button
        className="mini"
        disabled={!/^[\w.-]+\/[\w.-]+$/.test(repo)}
        onClick={async () => {
          try {
            await api(
              "repositories/" + repo + "/providers/" + p,
              undefined,
              "DELETE",
            );
            M("Provider access revoked");
          } catch (e) {
            M((e as Error).message);
          }
        }}
      >
        Revoke provider access
      </button>
      {result && <p>{result}</p>}
    </>
  );
}
function Bench({ rows }: { rows: Run[] }) {
  return (
    <div className="bench">
      {["replay", "sandbox", "live"].map((mode, i) => {
        const runs = rows.filter((r) => r.mode === mode),
          ok = runs.filter(done).length,
          cached = runs.filter((r) => r.cached && r.ended);
        const fast = cached.filter(
          (r) => r.ready && r.ready - r.accepted < 5 && done(r),
        ).length;
        return (
          <section className="panel" key={mode}>
            <h2>{["Local replay", "Sandbox load", "Live agents"][i]}</h2>
            <p>
              {
                [
                  "Scripted fixes with local tests",
                  "Recorded actions in Modal",
                  "Hosted models and real tools",
                ][i]
              }
            </p>
            <b>
              {ok} / {runs.length}
            </b>
            <p>Verified patches</p>
            <div className="meter">
              <div style={{ width: (ok / (runs.length || 1)) * 100 + "%" }} />
            </div>
            <span>
              {cached.length
                ? fast +
                  " of " +
                  cached.length +
                  " cached runs ready in <5s and verified"
                : mode === "replay"
                  ? "Local tests only"
                  : "No cached cloud samples"}
            </span>
          </section>
        );
      })}
    </div>
  );
}
createRoot(document.getElementById("root")!).render(<App />);

type Run = {
  id: string;
  task: string;
  repo: string;
  lang: string;
  rev: string;
  ref: string;
  mode: string;
  model: string;
  provider: string;
  state: string;
  accepted: number;
  started: number;
  ended: number;
  ready: number;
  cached: number;
  seq: number;
  tests: string;
  patch: string;
  sha256: string;
  publication?: Publication;
  route?: { path: string; expected: object };
  has_patch: boolean;
  tokens: number;
  private: boolean;
  batch: string;
};
type Publication = { state: string; url: string };
type Target = {
  repo: string;
  ref: string;
  rev: string;
  private: boolean;
  write: boolean;
};
type Meter = { left: number; limit: number; used: number };
function Allowance({ c, provider }: { c: Config; provider: string }) {
  const b = c.budget;
  const items: [string, Meter][] = [
    ["Cloud tasks", b.tasks],
    ["Sandbox starts", b.starts],
  ];
  if (provider) items.push([provider + " token budget", b.providers[provider]]);
  return (
    <section className="allowance">
      <b>Daily limits · resets at 00:00 UTC</b>
      {items.map(([title, m]) => (
        <div key={title}>
          <div className="row">
            <span>{title}</span>
            <span>
              {m.left.toLocaleString()} / {m.limit.toLocaleString()} left
            </span>
          </div>
          <progress value={m.left} max={m.limit || 1} />
        </div>
      ))}
      <p>
        {provider && (
          <>
            Up to {b.calls} model requests and {b.tokens.toLocaleString()}{" "}
            estimated tokens per task.{" "}
          </>
        )}
        Each sandbox stops after {b.seconds}s. These limits cover Relay usage
        only. Provider charges may apply.
      </p>
    </section>
  );
}
type Config = {
  budget: {
    tasks: Meter;
    starts: Meter;
    providers: Record<string, Meter>;
    calls: number;
    tokens: number;
    seconds: number;
    batch: number;
  };
  user: string;
  github: boolean;
  private_providers: string[];
  cloud: boolean;
  engine: string;
  demos: { repo: string; lang: string; task: string }[];
  providers: { id: string; model: string; enabled: boolean }[];
};
type Log = { seq: number; stamp: number; kind: string; text: string };
async function api(
  path: string,
  body?: unknown,
  method = body ? "POST" : "GET",
) {
  const res = await fetch("/v1/" + path, {
    method,
    headers: {
      "Content-Type": "application/json",
      "X-Relay": "1",
      "Idempotency-Key": crypto.randomUUID(),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json();
  if (!res.ok)
    throw Error(
      typeof data.detail === "string"
        ? data.detail
        : "Please check your inputs.",
    );
  return data;
}
const clock = (t: number) => new Date(t * 1000).toLocaleTimeString("en-GB");
const duration = (v: number) =>
  v < 60
    ? v.toFixed(1) + "s"
    : Math.floor(v / 60) + "m " + Math.floor(v % 60) + "s";
const age = (r: Run) =>
  duration(Math.max(0, (r.ended || Date.now() / 1000) - r.accepted));
const done = (r: Run) => r.state === "ready_for_review";
const label = (r: Run) =>
  done(r) ? "Ready for review" : r.state.replaceAll("_", " ");
function Status({ r, icon = false }: { r: Run; icon?: boolean }) {
  const I = done(r)
    ? CheckCircle2
    : !r.ended
      ? r.state === "queued"
        ? Clock3
        : LoaderCircle
      : r.state === "incomplete"
        ? TriangleAlert
        : XCircle;
  return (
    <span
      className={
        "badge " +
        (done(r) ? "ok" : !r.ended ? "busy" : "bad") +
        (icon ? " icon" : "")
      }
      title={label(r)}
    >
      <I
        className={!r.ended && r.started ? "spin" : ""}
        size={icon ? 17 : 13}
      />
      {!icon && label(r)}
    </span>
  );
}
function Mark() {
  return (
    <svg width="32" height="32" viewBox="0 0 32 32" aria-hidden="true">
      <rect width="32" height="32" rx="9" fill="#fa5929" />
      <path
        d="M7 8h9l4 6H11zm5 10h9l4 6h-9zM22 8h4l-4 6-2-3zM10 18l2 3-2 3H6z"
        fill="white"
      />
    </svg>
  );
}
const colors: Record<string, string> = {
  TypeScript: "#397ed0",
  JavaScript: "#e6b92a",
  Python: "#1b9f86",
};
function Repo({ r }: { r: Run }) {
  return (
    <span className="repo">
      <i style={{ background: colors[r.lang] || "#999" }} />
      {r.repo}
    </span>
  );
}
function Dialog({
  title,
  close,
  children,
}: {
  title: string;
  close: () => void;
  children: React.ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  return (
    <dialog
      ref={ref}
      onCancel={close}
      onClick={(e) => {
        if (e.target === ref.current) close();
      }}
    >
      <div className="modal">
        <div className="row">
          <h2>{title}</h2>
          <button aria-label="Close" onClick={close} className="plain">
            <X size={19} />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  );
}
function Create({
  c,
  close,
  created,
}: {
  c: Config;
  close: () => void;
  created: (id: string) => void;
}) {
  const [repo, R] = useState(c.demos[0].repo),
    [mode, M] = useState("replay"),
    [count, N] = useState(1),
    [provider, P] = useState(
      c.providers.find((p) => p.enabled)?.id || "gemini",
    ),
    [task, T] = useState(""),
    [git, G] = useState(""),
    [ref, F] = useState(""),
    [error, E] = useState(""),
    [saving, S] = useState(false),
    [consent, C] = useState(false);
  const github = repo === "github",
    live = mode === "live",
    mixed = repo === "mixed";
  const demo = c.demos.find((d) => d.repo === repo);
  const [confirm, setConfirm] = useState(false);
  const [installed, setInstalled] = useState<
    { repo: string; private: boolean; installed: boolean }[]
  >([]);
  const [target, setTarget] = useState<Target>();
  const [route, setRoute] = useState(false);
  const [path, setPath] = useState("/health");
  const [expected, setExpected] = useState('{"status":"ok"}');
  useEffect(() => {
    if (!github || !c.user) return;
    let current = true;
    api("repositories")
      .then((rows) => {
        if (current)
          setInstalled(rows.filter((x: { installed: boolean }) => x.installed));
      })
      .catch(() => {
        if (current)
          E("Unable to list installations. Enter a repository URL below.");
      });
    return () => {
      current = false;
    };
  }, [github, c.user]);
  useEffect(() => {
    setTarget(undefined);
    C(false);
    E("");
    setRoute(false);
  }, [git, ref, repo]);
  useEffect(() => {
    setConfirm(false);
  }, [git, ref, repo, provider, task, count, route, path, expected]);
  async function inspect() {
    S(true);
    E("");
    setTarget(undefined);
    C(false);
    try {
      setTarget(await api("repositories/resolve", { repo: git, ref }));
    } catch (e) {
      E((e as Error).message);
    } finally {
      S(false);
    }
  }
  const restricted = target?.private && !c.private_providers.includes(provider);
  const blocked =
    mode !== "replay" &&
    (count > c.budget.tasks.left ||
      count * 2 > c.budget.starts.left ||
      (live && c.budget.providers[provider].left < 1800));
  async function launch() {
    S(true);
    E("");
    try {
      let check: Run["route"];
      if (github && target?.private && consent && !restricted) {
        await api(
          "repositories/" + target.repo + "/providers/" + provider,
          {},
          "PUT",
        );
      }
      if (github && route && !target?.private) {
        try {
          const value = JSON.parse(expected);
          if (!value || typeof value !== "object" || Array.isArray(value))
            throw Error();
          check = { path, expected: value };
        } catch {
          throw Error("Enter a JSON object for the expected response.");
        }
      }
      const tasks = Array.from({ length: count }, (_, i) => ({
        mode,
        provider,
        task: live ? task || demo?.task || "" : "",
        repo: github ? target!.repo : mixed ? c.demos[i % 3].repo : repo,
        ref: github ? target!.ref : "",
        revision: github ? target!.rev : "",
        route: check,
      }));
      const data = await api("batches", { tasks });
      created(data.id);
    } catch (e) {
      E((e as Error).message);
    } finally {
      S(false);
    }
  }
  return (
    <Dialog title="New run" close={close}>
      <label>
        Execution
        <select
          value={mode}
          onChange={(e) => {
            M(e.target.value);
            R(e.target.value === "live" ? "demo/calendar" : c.demos[0].repo);
            setConfirm(false);
            T("");
            C(false);
            F("");
            N(1);
          }}
        >
          <option value="replay">Local replay · scripted fix</option>
          <option value="sandbox" disabled={!c.cloud}>
            Modal · scripted fix
          </option>
          <option value="live" disabled={!c.providers.some((p) => p.enabled)}>
            Live AI · hosted model
          </option>
        </select>
      </label>
      <label>
        Repository
        <select
          value={repo}
          onChange={(e) => {
            R(e.target.value);
            T("");
            C(false);
            if (e.target.value === "mixed") N(3);
          }}
        >
          {c.demos.map((d) => (
            <option key={d.repo} value={d.repo}>
              {d.repo} · {d.lang}
            </option>
          ))}
          {(mode === "replay" || c.budget.batch >= 3) && (
            <option value="mixed">All three demo repositories</option>
          )}
          {live && <option value="github">GitHub repository</option>}
        </select>
      </label>
      {github && (
        <>
          {c.user ? (
            <label>
              Installed repositories
              <select
                disabled={saving}
                value={installed.some((i) => i.repo === git) ? git : ""}
                onChange={(e) => G(e.target.value)}
              >
                <option value="">Choose a repository or enter a URL</option>
                {installed.map((i) => (
                  <option key={i.repo} value={i.repo}>
                    {i.repo} · {i.private ? "Private" : "Public"}
                  </option>
                ))}
              </select>
            </label>
          ) : (
            <p>
              Sign in from Settings to publish pull requests. Public
              repositories support patch downloads.
            </p>
          )}
          <input
            disabled={saving}
            aria-label="Repository URL"
            value={git}
            onChange={(e) => {
              G(e.target.value);
              C(false);
            }}
            placeholder="https://github.com/owner/repository"
          />
          <input
            disabled={saving}
            value={ref}
            onChange={(e) => F(e.target.value)}
            placeholder="Branch (default branch)"
            aria-label="Branch"
          />
          <button
            className="mini"
            disabled={!git.trim() || saving}
            onClick={inspect}
          >
            <GitBranch size={15} /> Check repository
          </button>
          {target && (
            <section className="allowance">
              <b>
                {target.repo} · {target.private ? "Private" : "Public"}
              </b>
              <p>
                {target.ref} @ {target.rev.slice(0, 9)} ·{" "}
                {target.write && c.user
                  ? "Direct PR available"
                  : "Patch download or personal fork"}
              </p>
            </section>
          )}
          {target && !target.private && (
            <>
              <label>
                Verification
                <select
                  value={route ? "route" : "suite"}
                  onChange={(e) => setRoute(e.target.value === "route")}
                >
                  <option value="suite">Repository test suite</option>
                  <option value="route">FastAPI · check two GET routes</option>
                </select>
              </label>
              {route && (
                <>
                  <p>
                    For public uv projects with main.app and httpx. Checks GET /
                    for 200 and the route below for 200 and matching JSON. Runs
                    instead of the repository suite.
                  </p>
                  <label>
                    GET path
                    <input
                      value={path}
                      onChange={(e) => setPath(e.target.value)}
                    />
                  </label>
                  <label>
                    Expected JSON
                    <input
                      value={expected}
                      onChange={(e) => setExpected(e.target.value)}
                    />
                  </label>
                </>
              )}
            </>
          )}
        </>
      )}
      {live && (
        <label>
          Model
          <select
            value={provider}
            onChange={(e) => {
              P(e.target.value);
              C(false);
            }}
          >
            {c.providers.map((p) => (
              <option key={p.id} disabled={!p.enabled} value={p.id}>
                {p.id} · {p.model || "Disabled"}
              </option>
            ))}
          </select>
        </label>
      )}
      {github && restricted && (
        <p className="error">
          Private code sharing is disabled for {provider} on this server.
        </p>
      )}
      {github && target?.private && !restricted && (
        <label className="agree">
          <input
            type="checkbox"
            checked={consent}
            onChange={(e) => C(e.target.checked)}
          />
          Allow {provider} to receive private code excerpts and test output for
          this repository. Provider retention terms apply.
        </label>
      )}
      {!mixed && (
        <label>
          Task
          <textarea
            placeholder={demo?.task || "Describe the change"}
            value={live ? task : demo?.task}
            readOnly={!live}
            onChange={(e) => T(e.target.value)}
          />
        </label>
      )}
      <label>
        Parallel tasks
        <select value={count} onChange={(e) => N(+e.target.value)}>
          {[1, 3, 5, 10, 25, 50, 100]
            .filter((x) => !mixed || x >= 3)
            .filter((x) => mode === "replay" || x <= c.budget.batch)
            .map((x) => (
              <option key={x}>{x}</option>
            ))}
        </select>
      </label>
      {mode === "replay" ? (
        <p>
          Uses bundled code and real local tests. No model calls or cloud
          charges.
        </p>
      ) : (
        <>
          <Allowance c={c} provider={live ? provider : ""} />
          {blocked ? (
            <p className="error">
              Insufficient daily allowance. Local replay is still available.
            </p>
          ) : (
            <label className="agree">
              <input
                type="checkbox"
                checked={confirm}
                onChange={(e) => setConfirm(e.target.checked)}
              />
              Use cloud credits for this submission
            </label>
          )}
        </>
      )}
      {error && <p className="error">{error}</p>}
      <button
        className="primary"
        disabled={
          saving ||
          blocked ||
          (mode !== "replay" && !confirm) ||
          (github &&
            (!target ||
              !task.trim() ||
              (target.private && (!consent || !!restricted))))
        }
        onClick={launch}
      >
        <Play size={15} />
        {saving
          ? "Submitting…"
          : count === 1
            ? "Start run"
            : "Start " + count + " tasks"}
      </button>
    </Dialog>
  );
}
function PublicationLink({ value }: { value: Publication }) {
  return (
    <a className="dark" href={value.url} target="_blank" rel="noreferrer">
      <GitPullRequest size={15} />
      {value.state === "opened"
        ? "View pull request"
        : "Continue on GitHub"}{" "}
      <ArrowUpRight size={14} />
    </a>
  );
}
function Review({
  r,
  close,
  published,
}: {
  r: Run;
  close: () => void;
  published: (p: Publication) => void;
}) {
  const [fork, F] = useState(""),
    [error, E] = useState(""),
    [link, L] = useState<Publication>(),
    [approved, setApproved] = useState(false),
    [busy, B] = useState(false);
  async function publish() {
    B(true);
    E("");
    try {
      const a = await api("runs/" + r.id + "/approvals", {
        sha256: r.sha256,
        fork,
      });
      const p = await api("approvals/" + a.id + "/publish", {});
      L(p);
      published(p);
    } catch (e) {
      E((e as Error).message);
    } finally {
      B(false);
    }
  }
  return (
    <Dialog
      title={link ? "Branch published" : "Review pull request"}
      close={() => {
        if (!busy) close();
      }}
    >
      <b>{r.task}</b>
      <p>
        Tests passed ·{" "}
        {r.route ? "FastAPI route checks" : "Sandbox verification"}
      </p>
      <p>Head · relay/{r.id}</p>
      <p>
        Base · {r.repo} / {r.ref} @ {r.rev.slice(0, 9)}
      </p>
      <code>SHA-256 · {r.sha256}</code>
      {!link && !r.private && (
        <label>
          Personal fork (optional)
          <input
            placeholder="owner/repo"
            value={fork}
            disabled={busy}
            onChange={(e) => {
              F(e.target.value);
              setApproved(false);
            }}
          />
        </label>
      )}
      {!link && (
        <p>
          {fork
            ? "Push a new branch to " +
              fork +
              " and finish the pull request on GitHub."
            : "Push a new branch to " +
              r.repo +
              " and open a pull request. This may trigger CI."}
        </p>
      )}
      {error && <p className="error">{error}</p>}
      {link ? (
        <PublicationLink value={link} />
      ) : (
        <>
          <label className="agree">
            <input
              type="checkbox"
              checked={approved}
              disabled={busy}
              onChange={(e) => setApproved(e.target.checked)}
            />
            I reviewed this diff and approve publishing this branch. No merge
            will occur.
          </label>
          <button
            className="primary"
            disabled={busy || !approved}
            onClick={publish}
          >
            {busy
              ? "Publishing…"
              : fork
                ? "Approve and push to fork"
                : "Approve and open PR"}
          </button>
        </>
      )}
    </Dialog>
  );
}
function Detail({
  r,
  refresh,
  back,
}: {
  r: Run;
  refresh: (id?: string) => void;
  back: () => void;
}) {
  const [events, A] = useState<Log[]>([]),
    [tab, T] = useState("Activity"),
    [detail, D] = useState<Run>(),
    [err, E] = useState(""),
    [review, V] = useState(false),
    [copied, K] = useState(false);
  const terminal = useRef<HTMLPreElement>(null);
  useEffect(() => {
    const s = new EventSource("/v1/runs/" + r.id + "/events");
    s.onmessage = (e) => {
      const item: Log = JSON.parse(e.data);
      A((old) =>
        old.some((it) => it.seq === item.seq)
          ? old
          : [...old.slice(-249), item],
      );
    };
    s.addEventListener("done", () => {
      s.close();
      refresh();
    });
    s.addEventListener("denied", () => {
      s.close();
      A([]);
      D(undefined);
      E("Access expired");
    });
    return () => s.close();
  }, [r.id]);
  useEffect(() => {
    if (r.ended || r.has_patch)
      api("runs/" + r.id)
        .then(D)
        .catch((e) => E(e.message));
  }, [r.ended, r.has_patch, r.seq]);
  useEffect(() => {
    if (terminal.current)
      terminal.current.scrollTop = terminal.current.scrollHeight;
  }, [events, tab]);
  async function handle(action: string) {
    if (action === "verify" && !window.confirm(
      "Use one cloud task to run the repository tests on this saved patch? No model calls.",
    )) return;
    if (
      action === "retry" &&
      r.mode !== "replay" &&
      !window.confirm("Use cloud credits to run this task again?")
    )
      return;
    try {
      const result = await api("runs/" + r.id + "/" + action, {});
      refresh(result.id);
    } catch (e) {
      E((e as Error).message);
    }
  }
  const patch = detail?.patch || "";
  const logs = events.filter((e) => ["command", "output"].includes(e.kind));
  const steps = events.filter(
    (e) => !["command", "output", "command_end", "model_end"].includes(e.kind),
  );
  const adds = patch
    .split("\n")
    .filter((x) => x.startsWith("+") && !x.startsWith("+++")).length;
  const dels = patch
    .split("\n")
    .filter((x) => x.startsWith("-") && !x.startsWith("---")).length;
  const consoleBox = (
    <div className="console">
      <div className="row">
        <span>
          <SquareTerminal size={15} /> Terminal
        </span>
        <button
          className="plain"
          aria-label="Copy output"
          onClick={() => {
            navigator.clipboard.writeText(logs.map((e) => e.text).join("\n"));
            K(true);
            setTimeout(() => K(false), 1500);
          }}
        >
          {copied ? <Check size={15} /> : <Copy size={15} />}
        </button>
      </div>
      <pre ref={terminal}>
        {logs.length
          ? logs.map((e) => (
              <div key={e.seq} className={e.kind}>
                {e.kind === "command" ? "$ " : ""}
                {e.text.trim()}
              </div>
            ))
          : "Waiting for output…"}
      </pre>
    </div>
  );
  return (
    <section className="detail panel">
      <div className="intro">
        <div className="row">
          <div className="inline">
            <button className="plain back" onClick={back}>
              <ArrowLeft size={16} />
            </button>
            <span className="mono">RUN / {r.id.slice(0, 8)}</span>
            {detail?.publication ? (
              <PublicationLink value={detail.publication} />
            ) : (
              <Status r={r} />
            )}
          </div>
          <button
            className="mini"
            style={r.ended && r.mode === "verify" ? { display: "none" } : undefined}
            onClick={() => handle(r.ended ? "retry" : "cancel")}
          >
            {r.ended ? (
              <>
                <RotateCcw size={14} /> Rerun
              </>
            ) : (
              <>
                <Square size={12} /> Cancel
              </>
            )}
          </button>
        </div>
        <h2>{r.task}</h2>
        {detail?.route && (
          <p>
            FastAPI checks · GET / and GET {detail.route.path} →{" "}
            {JSON.stringify(detail.route.expected)}
          </p>
        )}
        <div className="meta">
          <Repo r={r} />
          <span>
            <GitBranch size={14} />
            {r.ref}
          </span>
          <span>
            <Clock3 size={14} />
            {age(r)}
          </span>
          <span>
            <Box size={14} />
            {r.mode === "replay"
              ? "Local replay"
              : r.mode === "sandbox"
                ? "Modal replay"
                : r.model}
          </span>
          {r.mode === "live" && <span>{r.tokens.toLocaleString()} tokens</span>}
        </div>
      </div>
      <div className="tabs">
        {["Activity", "Terminal", "Changes"].map((n, i) => {
          const I = [Activity, SquareTerminal, FileCode2][i];
          return (
            <button
              key={n}
              className={tab === n ? "selected" : ""}
              onClick={() => T(n)}
            >
              <I size={15} />
              {n}
              {n === "Changes" && patch && (
                <b>{patch.split("--- a/").length - 1}</b>
              )}
            </button>
          );
        })}
      </div>
      {err && <p className="error">{err}</p>}
      <div className={"content " + tab}>
        {tab === "Activity" && (
          <div className="steps">
            {steps.length === 0 && <p>Waiting for a worker…</p>}
            {steps.map((e) => {
              const I =
                (
                  {
                    sandbox: Box,
                    file: FileCode2,
                    edit: CodeXml,
                    error: XCircle,
                    test: Activity,
                    result: CheckCircle2,
                    model: Workflow,
                  } as Record<string, typeof Box>
                )[e.kind] || GitCommitHorizontal;
              return (
                <div className={"step " + e.kind} key={e.seq}>
                  <i>
                    <I size={15} />
                  </i>
                  <span>{e.text}</span>
                  <time>{clock(e.stamp)}</time>
                </div>
              );
            })}
          </div>
        )}
        {tab !== "Changes" && consoleBox}
        {tab === "Changes" &&
          (patch ? (
            <div className="diff">
              <div className="row">
                <span>
                  <GitCommitHorizontal size={16} /> {r.rev.slice(0, 9)}
                </span>
                <span>
                  <em>+{adds}</em>
                  <strong>−{dels}</strong>
                </span>
              </div>
              <pre>
                {patch
                  .trimEnd()
                  .split("\n")
                  .map((l, i) => (
                    <div
                      key={i}
                      className={
                        l.startsWith("+++") || l.startsWith("---")
                          ? "path"
                          : l.startsWith("+")
                            ? "add"
                            : l.startsWith("-")
                              ? "del"
                              : l.startsWith("@@")
                                ? "hunk"
                                : ""
                      }
                    >
                      {l || " "}
                    </div>
                  ))}
              </pre>
            </div>
          ) : (
            <p>No patch available yet.</p>
          ))}
      </div>
      <div className="actions">
        <span className={done(r) ? "verified" : ""}>
          {done(r) ? <CheckCircle2 size={16} /> : <Clock3 size={16} />}
          {r.tests}
        </span>
        {patch && (
          <div className="inline">
            <a className="mini" href={"/v1/runs/" + r.id + "/patch"}>
              <Download size={15} /> Download patch
            </a>
            {r.mode === "live" && !r.private && !r.repo.startsWith("demo/") &&
              !detail?.route && ["failed", "incomplete"].includes(r.state) && (
                <button className="mini" onClick={() => handle("verify")}>
                  Verify saved patch
                </button>
              )}
            {tab !== "Changes" ? (
              <button className="dark" onClick={() => T("Changes")}>
                View diff <ArrowRight size={14} />
              </button>
            ) : (
              done(r) &&
              detail?.state === "ready_for_review" &&
              !detail.publication &&
              (r.mode === "live" || r.mode === "verify") &&
              !r.repo.startsWith("demo/") && (
                <button className="dark" onClick={() => V(true)}>
                  <GitPullRequest size={15} /> Review PR
                </button>
              )
            )}
          </div>
        )}
      </div>
      {review && detail && (
        <Review
          r={detail}
          published={(publication) => D({ ...detail, publication })}
          close={() => V(false)}
        />
      )}
    </section>
  );
}
