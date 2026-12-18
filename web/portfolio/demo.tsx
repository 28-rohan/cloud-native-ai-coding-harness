import React, { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  Activity,
  ArrowUpRight,
  CheckCircle2,
  ChartColumn,
  Clock3,
  CodeXml,
  Download,
  FileCode2,
  GitPullRequest,
  Layers3,
  Pause,
  Play,
  RotateCcw,
  SquareTerminal,
  Workflow,
} from "lucide-react";
import "@fontsource-variable/inter";
import "@fontsource/ibm-plex-mono/400.css";
import "../src/style.css";
import RecordedBenchmarks from "../src/RecordedBenchmarks";
import report from "../../benchmarks/local-100-0.35.json";
import demos from "./demos.json";
import "./portfolio.css";

const zero = Math.min(...report.runs.map((r) => r.accepted));
const jobs = report.runs.map((r, i) => ({
  ...demos.find((d) => d.repo === r.repo)!,
  id: i + 1,
  start: r.started - zero,
  end: r.ended - zero,
}));
const length = report.wall_seconds;
const scenarios = [
  [
    "Page one skips the first five products.",
    "Convert the one-based page number to a zero-based offset.",
  ],
  [
    "1900 is incorrectly treated as a leap year.",
    "Exclude century years unless divisible by 400.",
  ],
  [
    "Fractional quantities and numeric strings pass validation.",
    "Require a positive integer before accepting a quantity.",
  ],
];
const colors = ["#417fd6", "#189879", "#db9e12"];
const sampleFor = (job: (typeof jobs)[number]) =>
  demos.findIndex((d) => d.repo === job.repo);
const two = (n: number) => n.toFixed(2) + "s";
function App() {
  const [bench, setBench] = useState(location.hash === "#benchmarks");
  const [time, setTime] = useState(length);
  const [playing, play] = useState(false);
  const [selected, select] = useState(0);
  const [diff, showDiff] = useState(false);
  useEffect(() => {
    function sync() {
      setBench(location.hash === "#benchmarks");
    }
    window.addEventListener("hashchange", sync);
    return () => window.removeEventListener("hashchange", sync);
  }, []);
  useEffect(() => {
    if (!playing) return;
    const origin = performance.now() - time * 1000;
    const timer = setInterval(() => {
      const t = Math.min(length, (performance.now() - origin) / 1000);
      setTime(t);
      if (t >= length) play(false);
    }, 50);
    return () => clearInterval(timer);
  }, [playing]);
  const finished = jobs.filter((j) => time >= j.end).length;
  const active = jobs.filter((j) => time >= j.start && time < j.end).length;
  const job = jobs[selected],
    sample = sampleFor(job),
    done = time >= job.end;
  const events = [
    [FileCode2, "Inspect " + job.file],
    [Activity, scenarios[sample][0]],
    [CodeXml, scenarios[sample][1]],
    [CheckCircle2, job.output],
  ] as const;
  const progress = done
    ? 4
    : time < job.start
      ? 0
      : Math.min(
          3,
          1 + Math.floor(((time - job.start) / (job.end - job.start)) * 3),
        );
  function toggle() {
    if (time >= length) {
      setTime(0);
      showDiff(false);
    }
    play(!playing);
  }
  return (
    <>
      <header>
        <div className="wrap bar">
          <a className="brand" href="#runs">
            <span className="logo">
              <Workflow size={21} />
            </span>
            Relay
          </a>
          <nav>
            <a className={!bench ? "current" : ""} href="#runs">
              <Workflow size={16} />
              Runs
            </a>
            <a className={bench ? "current" : ""} href="#benchmarks">
              <ChartColumn size={16} />
              Benchmarks
            </a>
          </nav>
          <div className="right">
            <span className="badge ok">Portfolio demo</span>
            <a
              className="mini"
              href="https://github.com/28-rohan/fastapi_blog/pull/2"
              target="_blank"
              rel="noreferrer"
            >
              <GitPullRequest size={15} />
              Example PR
              <ArrowUpRight size={13} />
            </a>
          </div>
        </div>
      </header>
      <main className="wrap">
        <div className="row heading">
          <div>
            <h1>{bench ? "Benchmarks" : "Agent runs"}</h1>
            <p>
              {bench
                ? "Compare local job overlap and cloud sandbox readiness."
                : "Explore a recorded batch of 100 scripted coding jobs across three demo repositories."}
            </p>
          </div>
          {!bench && (
            <button className="primary" onClick={toggle}>
              {playing ? <Pause size={16} /> : <Play size={16} />}
              {playing
                ? "Pause"
                : time >= length
                  ? "Replay 100 jobs"
                  : "Resume"}
            </button>
          )}
        </div>
        {bench ? (
          <RecordedBenchmarks />
        ) : (
          <>
            <section className="metrics panel">
              {(
                [
                  ["Total jobs", jobs.length, Layers3, "slate"],
                  ["Active", active, Activity, "orange"],
                  ["Verified", finished, CheckCircle2, "green"],
                  ["Queued", jobs.length - active - finished, Clock3, "gray"],
                ] as const
              ).map(([title, n, Icon, color]) => (
                <div key={title}>
                  <i className={color}>
                    <Icon size={19} />
                  </i>
                  <div>
                    <small>{title}</small>
                    <b>{n}</b>
                  </div>
                </div>
              ))}
            </section>
            <section className="panel playback">
              <div className="row">
                <h2>Batch replay</h2>
                <div className="inline">
                  <span className="mono">
                    {two(time)} / {two(length)}
                  </span>
                  <button
                    className="plain"
                    aria-label="Restart replay"
                    onClick={() => {
                      setTime(0);
                      play(true);
                      showDiff(false);
                    }}
                  >
                    <RotateCcw size={16} />
                  </button>
                </div>
              </div>
              <div className="slots">
                {jobs.map((j, i) => (
                  <button
                    key={j.id}
                    aria-label={"Job " + j.id + " · " + j.task}
                    aria-pressed={selected === i}
                    title={"Job " + j.id + " · " + j.task}
                    className={
                      time >= j.end
                        ? "verifiedSlot"
                        : time >= j.start
                          ? "activeSlot"
                          : ""
                    }
                    onClick={() => {
                      select(i);
                      showDiff(false);
                    }}
                  />
                ))}
              </div>
              <input
                aria-label="Replay time"
                type="range"
                min="0"
                max={length}
                step=".001"
                value={time}
                onChange={(e) => {
                  play(false);
                  setTime(+e.target.value);
                }}
              />
              <div className="row">
                <p>
                  Select a job or drag the timeline. Playback runs entirely in
                  your browser.
                </p>
                <a href="#benchmarks">
                  View metrics <ArrowUpRight size={14} />
                </a>
              </div>
            </section>
            <div className="portfolioGrid">
              <aside className="panel">
                <h2>Demo repositories</h2>
                {demos.map((d, i) => {
                  const group = jobs.filter((j) => j.repo === d.repo);
                  return (
                    <button
                      key={d.repo}
                      className={"entry " + (sample === i ? "chosen" : "")}
                      onClick={() => {
                        select(jobs.findIndex((j) => j.repo === d.repo));
                        showDiff(false);
                      }}
                    >
                      <div>
                        <b>{d.task}</b>
                        <span className="repo">
                          <i style={{ background: colors[i] }} />
                          {d.repo}
                        </span>
                        <div className="sub">
                          <span>{d.language}</span>
                          {group.filter((j) => j.end <= time).length} /{" "}
                          {group.length} verified
                        </div>
                      </div>
                    </button>
                  );
                })}
              </aside>
              <section className="panel">
                <div className="intro">
                  <div className="row">
                    <span className="mono">
                      JOB / {String(job.id).padStart(3, "0")} · {job.repo}
                    </span>
                    <span className={"badge " + (done ? "ok" : "busy")}>
                      {done ? "Verified" : progress ? "Running" : "Queued"}
                    </span>
                  </div>
                  <h2>{job.task}</h2>
                </div>
                <div className="tabs">
                  <button
                    className={!diff ? "selected" : ""}
                    onClick={() => showDiff(false)}
                  >
                    <Activity size={15} />
                    Activity
                  </button>
                  <button
                    disabled={!done}
                    className={diff ? "selected" : ""}
                    onClick={() => showDiff(true)}
                  >
                    <CodeXml size={15} />
                    Changes
                  </button>
                </div>
                <div className="content">
                  {diff && done ? (
                    <div className="diff">
                      <div className="row">
                        {job.file}
                        <span>+1 / −1</span>
                      </div>
                      <pre>
                        {job.patch
                          .trimEnd()
                          .split("\n")
                          .map((l, i) => (
                            <div
                              key={i}
                              className={
                                i < 2
                                  ? "path"
                                  : l.startsWith("@")
                                    ? "hunk"
                                    : l.startsWith("+")
                                      ? "add"
                                      : l.startsWith("-")
                                        ? "del"
                                        : ""
                              }
                            >
                              {l}
                            </div>
                          ))}
                      </pre>
                    </div>
                  ) : (
                    <>
                      <div className="steps">
                        {events.map(([Icon, label], i) => (
                          <div
                            key={i}
                            className={
                              "step " +
                              (progress <= i
                                ? "pending"
                                : i === 3
                                  ? "result"
                                  : i === 2
                                    ? "edit"
                                    : "")
                            }
                          >
                            <i>
                              <Icon size={14} />
                            </i>
                            {label}
                          </div>
                        ))}
                      </div>
                      <div className="console">
                        <div className="row">
                          <span>
                            <SquareTerminal size={15} />
                            Test replay
                          </span>
                        </div>
                        <pre>
                          {progress === 0
                            ? "Waiting for worker…"
                            : "$ " +
                              job.command +
                              "\n" +
                              (progress >= 2
                                ? "Baseline failed · " + scenarios[sample][0]
                                : "Checking baseline…") +
                              (done
                                ? "\n$ " + job.command + "\n" + job.output
                                : "")}
                        </pre>
                      </div>
                    </>
                  )}
                </div>
                <div className="actions">
                  <span>
                    {done
                      ? "Verified in " + two(job.end - job.start)
                      : "Replay in progress"}
                  </span>
                  {done &&
                    (diff ? (
                      <a
                        className="mini"
                        href={
                          "data:text/plain;charset=utf-8," +
                          encodeURIComponent(job.patch)
                        }
                        download={job.file + ".patch"}
                      >
                        <Download size={15} />
                        Download patch
                      </a>
                    ) : (
                      <button className="dark" onClick={() => showDiff(true)}>
                        Review patch
                      </button>
                    ))}
                </div>
              </section>
            </div>
          </>
        )}
        <footer>
          <span>
            Relay · Built by <a href="https://github.com/28-rohan">28-rohan</a>
          </span>
          <span>Static demo · No live AI or sandbox access</span>
          <a href="./THIRD_PARTY.txt">Licenses</a>
        </footer>
      </main>
    </>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
