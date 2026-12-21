import { useEffect, useState } from "react";
import {
  Activity,
  ChevronDown,
  CheckCircle2,
  GitBranch,
  Layers3,
  ListFilter,
  Plus,
  Search,
  Settings2,
  Workflow,
  XCircle,
  Play,
  ChartColumn,
} from "lucide-react";
import { ProviderAccess } from "./ProviderAccess";
import { RunMetrics } from "./RunMetrics";
import type { Run, Config } from "./types";
import { Allowance } from "./Allowance";
import { api } from "./api";
import { clock, age, done } from "./format";
import { Status, Mark, Repo, Dialog } from "./Shared";
import { CreateRun } from "./CreateRun";
import { RunDetail } from "./RunDetail";
import React from "react";

const RecordedBenchmarks = React.lazy(() => import("./RecordedBenchmarks"));

export function App() {
  const [config, setConfig] = useState<Config>(),
    [runs, setRuns] = useState<Run[]>([]),
    [selected, setSelected] = useState(""),
    [filter, setFilter] = useState("All runs"),
    [query, setQuery] = useState(""),
    [dialog, setDialog] = useState(""),
    [error, setError] = useState(""),
    [mobile, setMobile] = useState(false),
    [page, setPage] = useState(
      location.hash === "#benchmarks" ? "Benchmarks" : "Runs",
    );
  useEffect(() => {
    const sync = () =>
      setPage(location.hash === "#benchmarks" ? "Benchmarks" : "Runs");
    window.addEventListener("hashchange", sync);
    return () => window.removeEventListener("hashchange", sync);
  }, []);
  const refresh = async (id?: string) => {
    try {
      const rows = await api("runs");
      setRuns(rows);
      if (id) {
        setSelected(id);
        setMobile(true);
        setQuery("");
        setFilter("All runs");
        if (location.hash === "#benchmarks") location.hash = "";
        setPage("Runs");
      }
      setError("");
    } catch (event) {
      setError((event as Error).message);
    }
  };
  useEffect(() => {
    api("config")
      .then(setConfig)
      .catch((event) => setError(event.message));
    refresh();
    const refreshTimer = setInterval(() => {
      refresh();
      api("config")
        .then(setConfig)
        .catch(() => {});
    }, 2000);
    return () => clearInterval(refreshTimer);
  }, []);
  const list = runs.filter(
    (run) =>
      (filter === "All runs" ||
        (filter === "Active" && !run.ended) ||
        (filter === "Ready" && done(run)) ||
        (filter === "Stopped" && run.ended && !done(run))) &&
      [run.repo, run.task, run.id]
        .join(" ")
        .toLowerCase()
        .includes(query.toLowerCase()),
  );
  const active = list.find((run) => run.id === selected) || list[0];
  const completed = runs.filter(done),
    work = runs.filter((run) => !run.ended),
    stopped = runs.filter((run) => run.ended && !done(run));
  const stats = [
    ["Total runs", runs, Layers3, "slate"],
    ["Active", work, Activity, "orange"],
    ["Ready for review", completed, CheckCircle2, "green"],
    ["Stopped", stopped, XCircle, "gray"],
  ] as const;
  const close = () => setDialog("");
  return (
    <>
      <header>
        <div className="wrap bar">
          <div className="brand">
            <Mark />
            Relay
          </div>
          <nav>
            {["Runs", "Benchmarks"].map((name, index) => (
              <button
                className={page === name ? "current" : ""}
                onClick={() => {
                  location.hash = index ? "benchmarks" : "";
                  setPage(name);
                }}
                key={name}
              >
                {index ? <ChartColumn size={16} /> : <Workflow size={16} />}
                {name}
              </button>
            ))}
          </nav>
          <div className="right">
            <span className="system">
              <i />
              {config?.engine || "Connecting"}
            </span>
            <button
              aria-label="Settings"
              title="Settings"
              onClick={() => setDialog("settings")}
              className="plain"
            >
              <Settings2 size={18} />
            </button>
            <button className="avatar" onClick={() => setDialog("settings")}>
              {config?.user?.slice(0, 2).toUpperCase() || "LO"}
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
                : "Local, Modal and bug repair trials, followed by your recent runs."}
            </p>
          </div>
          <button
            className="primary"
            disabled={!config}
            onClick={() => setDialog("create")}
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
            <RunMetrics rows={runs} />
          </>
        ) : (
          <>
            <section className="metrics panel">
              {stats.map(([name, items, Icon, color]) => (
                <div key={name}>
                  <i className={color}>
                    <Icon size={19} />
                  </i>
                  <div>
                    <small>{name}</small>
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
                        onChange={(event) => setQuery(event.target.value)}
                      />
                    </div>
                    <label className="filter">
                      <ListFilter size={15} />
                      {filter}
                      <ChevronDown size={13} />
                      <select
                        aria-label="Filter runs"
                        value={filter}
                        onChange={(event) => setFilter(event.target.value)}
                      >
                        {["All runs", "Active", "Ready", "Stopped"].map(
                          (name) => (
                            <option key={name}>{name}</option>
                          ),
                        )}
                      </select>
                    </label>
                  </div>
                  <div className="entries">
                    {list.map((run) => (
                      <button
                        key={run.id}
                        className={"entry " + (active === run ? "chosen" : "")}
                        onClick={() => {
                          setSelected(run.id);
                          setMobile(true);
                        }}
                      >
                        <Status run={run} icon />
                        <div>
                          <b>{run.task}</b>
                          <Repo run={run} />
                          <div className="sub">
                            <span>
                              {run.id.slice(0, 7)} · {clock(run.accepted)}
                            </span>
                            <span>{age(run)}</span>
                          </div>
                        </div>
                      </button>
                    ))}
                    {!list.length && <p className="pad">No matching runs.</p>}
                  </div>
                </aside>
                {active ? (
                  <RunDetail
                    key={active.id}
                    run={active}
                    refresh={refresh}
                    back={() => setMobile(false)}
                  />
                ) : (
                  <div className="empty panel">
                    <button
                      className="mini"
                      onClick={() => {
                        setFilter("All runs");
                        setQuery("");
                        setMobile(false);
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
                  disabled={!config}
                  onClick={async () => {
                    try {
                      const batch = await api("batches", {
                        tasks: config!.demos.map((demo) => ({
                          repo: demo.repo,
                        })),
                      });
                      refresh(batch.id);
                    } catch (event) {
                      setError((event as Error).message);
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
      {config && dialog === "create" && (
        <CreateRun
          config={config}
          close={close}
          created={(id) => {
            close();
            refresh(id);
          }}
        />
      )}
      {config && dialog === "settings" && (
        <Dialog title="Workspace settings" close={close}>
          <p>
            Provider keys and spending limits are managed on the server. Local
            replay never contacts a model.
          </p>
          {config.providers.map((provider) => (
            <div className="row setting" key={provider.id}>
              <b>{provider.id}</b>
              <span>{provider.enabled ? provider.model : "Disabled"}</span>
            </div>
          ))}
          <div className="row setting">
            <b>Modal</b>
            {config.cloud ? "Enabled" : "Disabled"}
          </div>
          <Allowance config={config} provider="gemini" />
          {config.user && <ProviderAccess config={config} />}
          {config.user ? (
            <button
              className="mini"
              onClick={async () => {
                await api("logout", {});
                location.reload();
              }}
            >
              Sign out of {config.user}
            </button>
          ) : config.github ? (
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
