import { useEffect, useRef, useState } from "react";
import {
  Activity,
  ArrowLeft,
  Box,
  Check,
  CheckCircle2,
  Clock3,
  CodeXml,
  Copy,
  Download,
  FileCode2,
  GitBranch,
  GitPullRequest,
  GitCommitHorizontal,
  RotateCcw,
  Square,
  SquareTerminal,
  Workflow,
  XCircle,
  ArrowRight,
} from "lucide-react";
import type { Run, Log } from "./types";
import { api } from "./api";
import { clock, age, done } from "./format";
import { Status, Repo } from "./Shared";
import { PublicationLink, Review } from "./Review";

export function RunDetail({
  run,
  refresh,
  back,
}: {
  run: Run;
  refresh: (id?: string) => void;
  back: () => void;
}) {
  const [events, setEvents] = useState<Log[]>([]),
    [tab, setTab] = useState("Activity"),
    [detail, setDetail] = useState<Run>(),
    [error, setError] = useState(""),
    [review, setReview] = useState(false),
    [copied, setCopied] = useState(false);
  const terminal = useRef<HTMLPreElement>(null);
  useEffect(() => {
    const stream = new EventSource("/v1/runs/" + run.id + "/events");
    stream.onmessage = (event) => {
      const item: Log = JSON.parse(event.data);
      setEvents((old) =>
        old.some((it) => it.seq === item.seq)
          ? old
          : [...old.slice(-249), item],
      );
    };
    stream.addEventListener("done", () => {
      stream.close();
      refresh();
    });
    stream.addEventListener("denied", () => {
      stream.close();
      setEvents([]);
      setDetail(undefined);
      setError("Access expired");
    });
    return () => stream.close();
  }, [run.id]);
  useEffect(() => {
    if (run.ended || run.has_patch)
      api("runs/" + run.id)
        .then(setDetail)
        .catch((event) => setError(event.message));
  }, [run.ended, run.has_patch, run.seq]);
  useEffect(() => {
    if (terminal.current)
      terminal.current.scrollTop = terminal.current.scrollHeight;
  }, [events, tab]);
  async function handle(action: string) {
    if (
      action === "verify" &&
      !window.confirm(
        "Use one cloud task to run the repository tests on this saved patch? No model calls.",
      )
    )
      return;
    if (
      action === "retry" &&
      run.mode !== "replay" &&
      !window.confirm("Use cloud credits to run this task again?")
    )
      return;
    try {
      const result = await api("runs/" + run.id + "/" + action, {});
      refresh(result.id);
    } catch (event) {
      setError((event as Error).message);
    }
  }
  const patch = detail?.patch || "";
  const logs = events.filter((event) =>
    ["command", "output"].includes(event.kind),
  );
  const steps = events.filter(
    (event) =>
      !["command", "output", "command_end", "model_end"].includes(event.kind),
  );
  const adds = patch
    .split("\n")
    .filter((line) => line.startsWith("+") && !line.startsWith("+++")).length;
  const dels = patch
    .split("\n")
    .filter((line) => line.startsWith("-") && !line.startsWith("---")).length;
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
            navigator.clipboard.writeText(
              logs.map((event) => event.text).join("\n"),
            );
            setCopied(true);
            setTimeout(() => setCopied(false), 1500);
          }}
        >
          {copied ? <Check size={15} /> : <Copy size={15} />}
        </button>
      </div>
      <pre ref={terminal}>
        {logs.length
          ? logs.map((event) => (
              <div key={event.seq} className={event.kind}>
                {event.kind === "command" ? "$ " : ""}
                {event.text.trim()}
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
            <span className="mono">RUN / {run.id.slice(0, 8)}</span>
            {detail?.publication ? (
              <PublicationLink value={detail.publication} />
            ) : (
              <Status run={run} />
            )}
          </div>
          <button
            className="mini"
            style={
              run.ended && run.mode === "verify"
                ? { display: "none" }
                : undefined
            }
            onClick={() => handle(run.ended ? "retry" : "cancel")}
          >
            {run.ended ? (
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
        <h2>{run.task}</h2>
        {detail?.route && (
          <p>
            FastAPI checks · GET / and GET {detail.route.path} →{" "}
            {JSON.stringify(detail.route.expected)}
          </p>
        )}
        <div className="meta">
          <Repo run={run} />
          <span>
            <GitBranch size={14} />
            {run.ref}
          </span>
          <span>
            <Clock3 size={14} />
            {age(run)}
          </span>
          <span>
            <Box size={14} />
            {run.mode === "replay"
              ? "Local replay"
              : run.mode === "sandbox"
                ? "Modal replay"
                : run.model}
          </span>
          {run.mode === "live" && (
            <span>{run.tokens.toLocaleString()} tokens</span>
          )}
        </div>
      </div>
      <div className="tabs">
        {["Activity", "Terminal", "Changes"].map((tabName, index) => {
          const Icon = [Activity, SquareTerminal, FileCode2][index];
          return (
            <button
              key={tabName}
              className={tab === tabName ? "selected" : ""}
              onClick={() => setTab(tabName)}
            >
              <Icon size={15} />
              {tabName}
              {tabName === "Changes" && patch && (
                <b>{patch.split("--- a/").length - 1}</b>
              )}
            </button>
          );
        })}
      </div>
      {error && <p className="error">{error}</p>}
      <div className={"content " + tab}>
        {tab === "Activity" && (
          <div className="steps">
            {steps.length === 0 && <p>Waiting for a worker…</p>}
            {steps.map((event) => {
              const Icon =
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
                )[event.kind] || GitCommitHorizontal;
              return (
                <div className={"step " + event.kind} key={event.seq}>
                  <i>
                    <Icon size={15} />
                  </i>
                  <span>{event.text}</span>
                  <time>{clock(event.stamp)}</time>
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
                  <GitCommitHorizontal size={16} /> {run.rev.slice(0, 9)}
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
                  .map((line, index) => (
                    <div
                      key={index}
                      className={
                        line.startsWith("+++") || line.startsWith("---")
                          ? "path"
                          : line.startsWith("+")
                            ? "add"
                            : line.startsWith("-")
                              ? "del"
                              : line.startsWith("@@")
                                ? "hunk"
                                : ""
                      }
                    >
                      {line || " "}
                    </div>
                  ))}
              </pre>
            </div>
          ) : (
            <p>No patch available yet.</p>
          ))}
      </div>
      <div className="actions">
        <span className={done(run) ? "verified" : ""}>
          {done(run) ? <CheckCircle2 size={16} /> : <Clock3 size={16} />}
          {run.tests}
        </span>
        {patch && (
          <div className="inline">
            <a className="mini" href={"/v1/runs/" + run.id + "/patch"}>
              <Download size={15} /> Download patch
            </a>
            {run.mode === "live" &&
              !run.private &&
              !run.repo.startsWith("demo/") &&
              !detail?.route &&
              ["failed", "incomplete"].includes(run.state) && (
                <button className="mini" onClick={() => handle("verify")}>
                  Verify saved patch
                </button>
              )}
            {tab !== "Changes" ? (
              <button className="dark" onClick={() => setTab("Changes")}>
                View diff <ArrowRight size={14} />
              </button>
            ) : (
              done(run) &&
              detail?.state === "ready_for_review" &&
              !detail.publication &&
              (run.mode === "live" || run.mode === "verify") &&
              !run.repo.startsWith("demo/") && (
                <button className="dark" onClick={() => setReview(true)}>
                  <GitPullRequest size={15} /> Review PR
                </button>
              )
            )}
          </div>
        )}
      </div>
      {review && detail && (
        <Review
          run={detail}
          published={(publication) => setDetail({ ...detail, publication })}
          close={() => setReview(false)}
        />
      )}
    </section>
  );
}
