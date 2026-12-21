import { useEffect, useState } from "react";
import { GitBranch, Play } from "lucide-react";
import type { Run, Target, Config } from "./types";
import { Allowance } from "./Allowance";
import { api } from "./api";

import { Dialog } from "./Shared";

export function CreateRun({
  config,
  close,
  created,
}: {
  config: Config;
  close: () => void;
  created: (id: string) => void;
}) {
  const [repo, setRepo] = useState(config.demos[0].repo),
    [mode, setMode] = useState("replay"),
    [count, setCount] = useState(1),
    [provider, setProvider] = useState(
      config.providers.find((option) => option.enabled)?.id || "gemini",
    ),
    [task, setTask] = useState(""),
    [git, setGit] = useState(""),
    [ref, setRef] = useState(""),
    [error, setError] = useState(""),
    [saving, setSaving] = useState(false),
    [consent, setConsent] = useState(false);
  const github = repo === "github",
    live = mode === "live",
    mixed = repo === "mixed";
  const demo = config.demos.find((demo) => demo.repo === repo);
  const [confirm, setConfirm] = useState(false);
  const [installed, setInstalled] = useState<
    { repo: string; private: boolean; installed: boolean }[]
  >([]);
  const [target, setTarget] = useState<Target>();
  const [route, setRoute] = useState(false);
  const [path, setPath] = useState("/health");
  const [expected, setExpected] = useState('{"status":"ok"}');
  useEffect(() => {
    if (!github || !config.user) return;
    let current = true;
    api("repositories")
      .then((rows) => {
        if (current)
          setInstalled(
            rows.filter(
              (repository: { installed: boolean }) => repository.installed,
            ),
          );
      })
      .catch(() => {
        if (current)
          setError(
            "Unable to list installations. Enter a repository URL below.",
          );
      });
    return () => {
      current = false;
    };
  }, [github, config.user]);
  useEffect(() => {
    setTarget(undefined);
    setConsent(false);
    setError("");
    setRoute(false);
  }, [git, ref, repo]);
  useEffect(() => {
    setConfirm(false);
  }, [git, ref, repo, provider, task, count, route, path, expected]);
  async function inspect() {
    setSaving(true);
    setError("");
    setTarget(undefined);
    setConsent(false);
    try {
      setTarget(await api("repositories/resolve", { repo: git, ref }));
    } catch (event) {
      setError((event as Error).message);
    } finally {
      setSaving(false);
    }
  }
  const restricted =
    target?.private && !config.private_providers.includes(provider);
  const blocked =
    mode !== "replay" &&
    (count > config.budget.tasks.left ||
      count * 2 > config.budget.starts.left ||
      (live && config.budget.providers[provider].left < 1800));
  async function launch() {
    setSaving(true);
    setError("");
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
      const tasks = Array.from({ length: count }, (_, index) => ({
        mode,
        provider,
        task: live ? task || demo?.task || "" : "",
        repo: github
          ? target!.repo
          : mixed
            ? config.demos[index % 3].repo
            : repo,
        ref: github ? target!.ref : "",
        revision: github ? target!.rev : "",
        route: check,
      }));
      const data = await api("batches", { tasks });
      created(data.id);
    } catch (event) {
      setError((event as Error).message);
    } finally {
      setSaving(false);
    }
  }
  return (
    <Dialog title="New run" close={close}>
      <label>
        Execution
        <select
          value={mode}
          onChange={(event) => {
            setMode(event.target.value);
            setRepo(
              event.target.value === "live"
                ? "demo/calendar"
                : config.demos[0].repo,
            );
            setConfirm(false);
            setTask("");
            setConsent(false);
            setRef("");
            setCount(1);
          }}
        >
          <option value="replay">Local replay · scripted fix</option>
          <option value="sandbox" disabled={!config.cloud}>
            Modal · scripted fix
          </option>
          <option
            value="live"
            disabled={!config.providers.some((option) => option.enabled)}
          >
            Live AI · hosted model
          </option>
        </select>
      </label>
      <label>
        Repository
        <select
          value={repo}
          onChange={(event) => {
            setRepo(event.target.value);
            setTask("");
            setConsent(false);
            if (event.target.value === "mixed") setCount(3);
          }}
        >
          {config.demos.map((demo) => (
            <option key={demo.repo} value={demo.repo}>
              {demo.repo} · {demo.lang}
            </option>
          ))}
          {(mode === "replay" || config.budget.batch >= 3) && (
            <option value="mixed">All three demo repositories</option>
          )}
          {live && <option value="github">GitHub repository</option>}
        </select>
      </label>
      {github && (
        <>
          {config.user ? (
            <label>
              Installed repositories
              <select
                disabled={saving}
                value={
                  installed.some((repository) => repository.repo === git)
                    ? git
                    : ""
                }
                onChange={(event) => setGit(event.target.value)}
              >
                <option value="">Choose a repository or enter a URL</option>
                {installed.map((repository) => (
                  <option key={repository.repo} value={repository.repo}>
                    {repository.repo} ·{" "}
                    {repository.private ? "Private" : "Public"}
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
            onChange={(event) => {
              setGit(event.target.value);
              setConsent(false);
            }}
            placeholder="https://github.com/owner/repository"
          />
          <input
            disabled={saving}
            value={ref}
            onChange={(event) => setRef(event.target.value)}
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
                {target.write && config.user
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
                  onChange={(event) => setRoute(event.target.value === "route")}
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
                      onChange={(event) => setPath(event.target.value)}
                    />
                  </label>
                  <label>
                    Expected JSON
                    <input
                      value={expected}
                      onChange={(event) => setExpected(event.target.value)}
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
            onChange={(event) => {
              setProvider(event.target.value);
              setConsent(false);
            }}
          >
            {config.providers.map((option) => (
              <option
                key={option.id}
                disabled={!option.enabled}
                value={option.id}
              >
                {option.id} · {option.model || "Disabled"}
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
            onChange={(event) => setConsent(event.target.checked)}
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
            onChange={(event) => setTask(event.target.value)}
          />
        </label>
      )}
      <label>
        Parallel tasks
        <select
          value={count}
          onChange={(event) => setCount(+event.target.value)}
        >
          {[1, 3, 5, 10, 25, 50, 100]
            .filter((size) => !mixed || size >= 3)
            .filter((size) => mode === "replay" || size <= config.budget.batch)
            .map((size) => (
              <option key={size}>{size}</option>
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
          <Allowance config={config} provider={live ? provider : ""} />
          {blocked ? (
            <p className="error">
              Insufficient daily allowance. Local replay is still available.
            </p>
          ) : (
            <label className="agree">
              <input
                type="checkbox"
                checked={confirm}
                onChange={(event) => setConfirm(event.target.checked)}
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
