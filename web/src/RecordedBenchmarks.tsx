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
import modal from "../../benchmarks/cached-30.json";
import ramp from "../../benchmarks/modal-ramp.json";
import evaluation from "../../benchmarks/gemini-20.json";
import "./recorded.css";

function prepare(report: typeof normal, samples: number[][]) {
  const origin = Math.min(...report.runs.map((run) => run.accepted));
  const events = report.runs
    .flatMap((run) => [
      [run.started - origin, 1],
      [run.ended - origin, -1],
    ])
    .sort((left, right) => left[0] - right[0] || left[1] - right[1]);
  let active = 0;
  const steps = events.map(([time, delta]) => [time, (active += delta)]);
  const processes = samples.map(([time, count]) => [time - origin, count]);
  const p95 = (key: "ended" | "ready") =>
    report.runs
      .map((run) => run[key] - run.accepted)
      .sort((left, right) => left - right)[Math.ceil(report.tasks * 0.95) - 1];
  return {
    report,
    steps,
    processes,
    peak: Math.max(...steps.map((point) => point[1])),
    testPeak: Math.max(...processes.map((point) => point[1])),
    ready: p95("ready"),
    end: p95("ended"),
  };
}
const trials = [prepare(normal, normalSamples), prepare(fast, fastSamples)];
const seconds = (count: number) => count.toFixed(2) + " s";
const at = (steps: number[][], elapsed: number) =>
  steps.reduce((prev, [time, count]) => (time <= elapsed ? count : prev), 0);
const totalSeconds = Math.ceil(
  Math.max(normal.wall_seconds, fast.wall_seconds),
);
const scale = Math.max(normal.tasks, fast.tasks);
const target = 5;
const maxBar =
  Math.max(target, ...modal.samples.map((sample) => sample.ready_s)) * 1.12;
const pct = (sample: number) => (100 * sample) / maxBar + "%";
const cached = modal.samples.filter((sample) => sample.cached);
const date = new Date(modal.utc).toLocaleDateString("en-GB", {
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: "UTC",
});

function Timeline({ trial }: { trial: (typeof trials)[number] }) {
  const { steps, processes, peak, testPeak } = trial;
  const [cursor, setCursor] = useState<number | null>(null);
  const plotX = (elapsed: number) => (elapsed / totalSeconds) * 1000;
  const plotY = (count: number) => 200 - (200 * count) / scale;
  const path =
    "M0 200" +
    steps
      .map(([elapsed, count]) => "H" + plotX(elapsed) + "V" + plotY(count))
      .join("") +
    "H1000";
  const elapsed = cursor ?? steps.find(([, count]) => count === peak)![0];
  const label =
    elapsed.toFixed(2) +
    " s · " +
    at(steps, elapsed) +
    " jobs · " +
    at(processes, elapsed) +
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
        {[0, 25, 50, 75, 100].map((count) => (
          <div key={count} style={{ bottom: count + "%" }}>
            <span>{(scale * count) / 100}</span>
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
          <i style={{ left: (elapsed / totalSeconds) * 100 + "%" }}>
            <b style={{ top: plotY(at(steps, elapsed)) / 2 + "%" }} />
          </i>
        )}
        <input
          type="range"
          aria-label="Inspect elapsed time"
          aria-valuetext={label}
          min={0}
          max={totalSeconds}
          step={0.01}
          value={elapsed}
          onChange={(event) => setCursor(+event.target.value)}
          onPointerMove={(event) => {
            const bounds = event.currentTarget.getBoundingClientRect();
            setCursor(
              Math.min(
                totalSeconds,
                Math.max(
                  0,
                  ((event.clientX - bounds.left) * totalSeconds) / bounds.width,
                ),
              ),
            );
          }}
          onPointerLeave={() => setCursor(null)}
          onFocus={() => setCursor(elapsed)}
          onBlur={() => setCursor(null)}
        />
      </div>
      <div className="traceTicks">
        {Array.from({ length: 6 }, (_, index) => (
          <span key={index}>{(index * totalSeconds) / 5}s</span>
        ))}
      </div>
    </>
  );
}

const startupBars = [
  {
    label: "Initial checkout",
    value: modal.samples[0].ready_s,
    color: "#8291aa",
  },
  { label: "Cached p50", value: modal.p50_cached_s, color: "#159773" },
  { label: "Cached p95", value: modal.p95_cached_s, color: "#159773" },
];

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
        {startupBars.map(({ label, value, color }) => (
          <div className="barSample" key={label}>
            <div className="row">
              <span>{label}</span>
              <strong>{seconds(value)}</strong>
            </div>
            <div className="barTrack">
              <div style={{ width: pct(value), background: color }} />
            </div>
          </div>
        ))}
      </div>
      <p>
        Includes image lookup, allocation and readiness checks. Excludes queue
        time and snapshot creation. The p95 is the 29th fastest of 30 sequential
        restores.
      </p>
      <details>
        <summary>Startup breakdown</summary>
        <table>
          <thead>
            <tr>
              <th>Trial</th>
              <th>Lookup</th>
              <th>Creation</th>
              <th>Probe</th>
            </tr>
          </thead>
          <tbody>
            {modal.samples.map((sample, index) => (
              <tr key={index}>
                <th>{index || "Seed"}</th>
                <td>{seconds(sample.lookup_and_budget_s)}</td>
                <td>{seconds(sample.create_s)}</td>
                <td>{seconds(sample.after_create_s)}</td>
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
    report = trial.report;
  const metrics = [
    ["Peak local jobs", trial.peak, Layers3, "orange"],
    [
      "Verified patches",
      report.verified + " / " + report.tasks,
      CheckCircle2,
      "green",
    ],
    [
      "Throughput",
      (report.tasks / report.wall_seconds).toFixed(2) + " /s",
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
              ramp,
              evaluation,
            },
            null,
            2,
          ),
        ],
        { type: "application/json" },
      ),
    );
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = "relay-benchmarks.json";
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  return (
    <div className="recorded">
      <div className="row reportHeader">
        <h2>
          Recorded trials <small>Cloud · {date}</small>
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
              {["350 ms delay", "No delay"].map((name, optionIndex) => (
                <button
                  key={name}
                  aria-pressed={index === optionIndex}
                  onClick={() => setIndex(optionIndex)}
                >
                  {name}
                </button>
              ))}
            </div>
          </div>
          <p>
            18 Dec 2026 · {report.tasks} scripted jobs · {report.unique_tasks}{" "}
            demo repositories · {report.engine} · 100 threads
          </p>
          <Timeline key={index} trial={trial} />
          <div className="trialStats">
            {[
              ["Wall time", report.wall_seconds],
              ["P95 ready", trial.ready],
              ["P95 complete", trial.end],
            ].map(([name, value]) => (
              <div key={name}>
                {name}
                <strong>{seconds(+value)}</strong>
              </div>
            ))}
          </div>
          <p>
            Job overlap includes waits. Up to {trial.testPeak} local test
            processes ran together. These replays used no hosted models.
          </p>
        </section>
        <Startup />
        <section className="panel resultCard summaryCard">
          <h2>Concurrent Modal sandboxes</h2>
          <p>
            Every sandbox checked its revision, loaded pytest and reproduced the
            bug before the group was released to apply the same scripted fix.
          </p>
          <table>
            <thead>
              <tr>
                <th>Batch</th>
                <th>Ready together</th>
                <th>Passed</th>
                <th>Wall time</th>
              </tr>
            </thead>
            <tbody>
              {ramp.batches.map((batch) => (
                <tr key={batch.size}>
                  <th>{batch.size}</th>
                  <td>{batch.peak_ready}</td>
                  <td>{batch.verified}</td>
                  <td>{seconds(batch.elapsed_s)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p>
            Overlap includes time waiting for peers. No model calls were made in
            this trial.
          </p>
        </section>
        <section className="panel resultCard summaryCard">
          <h2>Python bug repair</h2>
          <p>
            {evaluation.model} · {evaluation.runs.length} historical bugs in
            more-itertools
          </p>
          <div className="trialStats">
            <div>
              Resolved
              <strong>
                {evaluation.resolved}/{evaluation.runs.length} (
                {(evaluation.resolve_rate * 100).toFixed(0)}%)
              </strong>
            </div>
            <div>
              Calls / bug<strong>{evaluation.mean_steps.toFixed(2)}</strong>
            </div>
            <div>
              Model / bug
              <strong>${evaluation.mean_model_usd.toFixed(2)}</strong>
            </div>
          </div>
          <p>
            The model received the affected function or class and a bug
            description. Each edit had to pass the upstream regression suite for
            that component in local Docker.
          </p>
          <p>
            Free-tier API cost excludes local compute. Calls include retries and
            three reservations for an interrupted case. That case and one
            token-limited case count as unresolved. This trial measures repair
            with the bug location supplied.
          </p>
        </section>
      </div>
    </div>
  );
}
