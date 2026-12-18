import { useState } from "react";
import {
  Layers3,
  CheckCircle2,
  Timer,
  Gauge,
  Download,
  ChartNoAxesCombined,
  Box,
} from "lucide-react";
import normal from "../../benchmarks/local-100-0.35.json";
import normalSamples from "../../benchmarks/local-100-0.35-processes.json";
import fast from "../../benchmarks/local-100-0.json";
import fastSamples from "../../benchmarks/local-100-0-processes.json";
import modal from "../../benchmarks/cached-modal.json";
import "./recorded.css";

function prepare(report: typeof normal, samples: number[][]) {
  const origin = Math.min(...report.runs.map((r) => r.accepted));
  const events = report.runs
    .flatMap((r) => [
      [r.started - origin, 1],
      [r.ended - origin, -1],
    ])
    .sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  let active = 0;
  const steps = events.map(([time, delta]) => [time, (active += delta)]);
  const processes = samples.map(([time, n]) => [time - origin, n]);
  const p95 = (key: "ended" | "ready") =>
    report.runs.map((r) => r[key] - r.accepted).sort((a, b) => a - b)[
      Math.ceil(report.tasks * 0.95) - 1
    ];
  return {
    report,
    steps,
    processes,
    peak: Math.max(...steps.map((x) => x[1])),
    testPeak: Math.max(...processes.map((x) => x[1])),
    ready: p95("ready"),
    end: p95("ended"),
  };
}
const trials = [prepare(normal, normalSamples), prepare(fast, fastSamples)];
const seconds = (n: number) => n.toFixed(2) + " s";
const at = (steps: number[][], t: number) =>
  steps.reduce((prev, [time, n]) => (time <= t ? n : prev), 0);
const totalSeconds = Math.ceil(
  Math.max(normal.wall_seconds, fast.wall_seconds),
);
const scale = Math.max(normal.tasks, fast.tasks);
const target = 5;
const maxBar = Math.max(target, ...modal.samples.map((s) => s.ready_s)) * 1.12;
const pct = (s: number) => (100 * s) / maxBar + "%";
const cached = modal.samples.filter((s) => s.cached);
const date = new Date(modal.utc).toLocaleDateString("en-GB", {
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: "UTC",
});

function Timeline({ trial }: { trial: (typeof trials)[number] }) {
  const { steps, processes, peak, testPeak } = trial;
  const [cursor, setCursor] = useState<number | null>(null);
  const x = (t: number) => (t / totalSeconds) * 1000;
  const y = (n: number) => 200 - (200 * n) / scale;
  const path =
    "M0 200" +
    steps.map(([t, n]) => "H" + x(t) + "V" + y(n)).join("") +
    "H1000";
  const t = cursor ?? steps.find(([, n]) => n === peak)![0];
  const label =
    t.toFixed(2) +
    " s · " +
    at(steps, t) +
    " jobs · " +
    at(processes, t) +
    " test processes";
  return (
    <>
      <div className="traceLegend">
        <span>Active jobs</span>
        <output>
          {cursor === null
            ? "Peak " + peak + " jobs · " + testPeak + " test processes"
            : label}
        </output>
      </div>
      <div className="tracePlot">
        {[0, 25, 50, 75, 100].map((n) => (
          <div key={n} style={{ bottom: n + "%" }}>
            <span>{(scale * n) / 100}</span>
          </div>
        ))}
        <svg
          viewBox="0 0 1000 200"
          preserveAspectRatio="none"
          role="img"
          aria-label={"Overlapping replay jobs over time, peak " + peak}
        >
          <defs>
            <linearGradient id="jobFill" x1="0" x2="0" y1="0" y2="1">
              <stop stopColor="#f96328" stopOpacity=".26" />
              <stop offset="1" stopColor="#f96328" stopOpacity=".025" />
            </linearGradient>
          </defs>
          <path d={path + "Z"} fill="url(#jobFill)" />
          <path
            d={path}
            fill="none"
            stroke="#ed571f"
            strokeWidth="2.2"
            vectorEffect="non-scaling-stroke"
          />
        </svg>
        {cursor !== null && (
          <i style={{ left: (t / totalSeconds) * 100 + "%" }}>
            <b style={{ top: y(at(steps, t)) / 2 + "%" }} />
          </i>
        )}
        <input
          type="range"
          aria-label="Inspect elapsed time"
          aria-valuetext={label}
          min={0}
          max={totalSeconds}
          step={0.01}
          value={t}
          onChange={(e) => setCursor(+e.target.value)}
          onPointerMove={(e) => {
            const r = e.currentTarget.getBoundingClientRect();
            setCursor(
              Math.min(
                totalSeconds,
                Math.max(0, ((e.clientX - r.left) * totalSeconds) / r.width),
              ),
            );
          }}
          onPointerLeave={() => setCursor(null)}
          onFocus={() => setCursor(t)}
          onBlur={() => setCursor(null)}
        />
      </div>
      <div className="traceTicks">
        {Array.from({ length: 6 }, (_, i) => (
          <span key={i}>{(i * totalSeconds) / 5}s</span>
        ))}
      </div>
    </>
  );
}

function Startup() {
  return (
    <section className="panel resultCard">
      <div className="row">
        <h2>
          <Box size={18} />
          Sandbox startup
        </h2>
        <span className="hit">
          {modal.cached_under_5s}/{cached.length} under 5s
        </span>
      </div>
      <p>
        Modal · {modal.fixture} · {modal.distinct_sandboxes} fresh sandboxes
      </p>
      <div className="bars">
        <div className="threshold" style={{ left: pct(target) }}>
          <span>5s target</span>
        </div>
        {modal.samples.map((s, i) => (
          <div className="barSample" key={i}>
            <div className="row">
              <span>
                {s.cached ? "Cached restore " + i : "Initial checkout"}
              </span>
              <strong>{seconds(s.ready_s)}</strong>
            </div>
            <div className="barTrack">
              <div
                style={{
                  width: pct(s.ready_s),
                  background: s.cached
                    ? s.under_5s
                      ? "#159773"
                      : "#ed571f"
                    : "#8291aa",
                }}
              />
            </div>
          </div>
        ))}
      </div>
      <p>
        Includes image lookup, allocation and readiness checks. Excludes queue
        time and snapshot creation. Two restores are too few to estimate p95.
      </p>
      <details>
        <summary>Startup breakdown</summary>
        <table>
          <thead>
            <tr>
              <th>Phase</th>
              <th>Initial</th>
              <th>Cache 1</th>
              <th>Cache 2</th>
            </tr>
          </thead>
          <tbody>
            {(
              ["lookup_and_budget_s", "create_s", "after_create_s"] as const
            ).map((k, i) => (
              <tr key={k}>
                <th>{["Lookup & quota", "Creation", "After creation"][i]}</th>
                {modal.samples.map((s, j) => (
                  <td key={j}>{seconds(s[k])}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        <p>
          Checkout is included in the initial after-creation time. Each restore
          passed four fixture checks after the timer stopped.
        </p>
      </details>
    </section>
  );
}

export default function RecordedBenchmarks() {
  const [index, setIndex] = useState(0);
  const trial = trials[index],
    r = trial.report;
  const metrics = [
    ["Peak local jobs", trial.peak, Layers3, "orange"],
    ["Verified patches", r.verified + " / " + r.tasks, CheckCircle2, "green"],
    [
      "Throughput",
      (r.tasks / r.wall_seconds).toFixed(2) + " /s",
      Gauge,
      "slate",
    ],
    ["Median cached startup", seconds(modal.median_cached_s), Timer, "green"],
  ] as const;
  function download() {
    const url = URL.createObjectURL(
      new Blob(
        [
          JSON.stringify(
            {
              standard: normal,
              standardProcesses: normalSamples,
              noDelay: fast,
              noDelayProcesses: fastSamples,
              modal,
            },
            null,
            2,
          ),
        ],
        { type: "application/json" },
      ),
    );
    const a = document.createElement("a");
    a.href = url;
    a.download = "relay-benchmarks.json";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  return (
    <div className="recorded">
      <div className="row reportHeader">
        <h2>
          Recorded trials <small>{date}</small>
        </h2>
        <button className="mini" onClick={download}>
          <Download size={14} />
          Export JSON
        </button>
      </div>
      <section
        className="metrics panel"
        aria-label="Recorded metrics"
        aria-live="polite"
      >
        {metrics.map(([name, value, Icon, color]) => (
          <div key={name}>
            <i className={color}>
              <Icon size={19} />
            </i>
            <div>
              <small>{name}</small>
              <b>{value}</b>
            </div>
          </div>
        ))}
      </section>
      <div className="resultGrid">
        <section className="panel resultCard">
          <div className="row">
            <h2>
              <ChartNoAxesCombined size={19} />
              Local concurrency
            </h2>
            <div role="group" aria-label="Replay delay" className="trialChoice">
              {["350 ms delay", "No delay"].map((name, i) => (
                <button
                  key={name}
                  aria-pressed={index === i}
                  onClick={() => setIndex(i)}
                >
                  {name}
                </button>
              ))}
            </div>
          </div>
          <p>
            {r.tasks} scripted jobs · {r.unique_tasks} demo repositories ·{" "}
            {r.engine} · 100 threads
          </p>
          <Timeline key={index} trial={trial} />
          <div className="trialStats">
            {[
              ["Wall time", r.wall_seconds],
              ["P95 ready", trial.ready],
              ["P95 complete", trial.end],
            ].map(([name, n]) => (
              <div key={name}>
                {name}
                <strong>{seconds(+n)}</strong>
              </div>
            ))}
          </div>
          <p>
            Job overlap includes waits. Up to {trial.testPeak} local test
            processes ran together. These replays used no hosted models.
          </p>
        </section>
        <Startup />
      </div>
    </div>
  );
}
