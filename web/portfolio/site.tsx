import { useRef, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  ArrowRight,
  ArrowUpRight,
  Play,
  Pause,
  RotateCcw,
  GitBranch,
  GitPullRequest,
  GitMerge,
  Terminal,
  Box,
  X,
  Activity,
  FileCode2,
  Layers,
  Clock,
  CheckCircle2,
  Workflow,
  Database,
  ShieldCheck,
  Cpu,
  Monitor,
  Github,
} from "lucide-react";
import Trials from "./demo";
import trace from "./pr1.json";
import "./site.css";
const video = new URL("../../docs/relay-workflow.mp4", import.meta.url).href;
const poster = new URL("../../docs/workflow-preview.png", import.meta.url).href;
const repo = "https://github.com/28-rohan/cloud-native-ai-coding-harness",
  pr = repo + "/pull/1";
function Orbit() {
  return (
    <svg className="orbit" viewBox="0 0 640 430" aria-hidden="true">
      <defs>
        <linearGradient id="edge">
          <stop stopColor="#ffba73" />
          <stop offset=".5" stopColor="#ff6736" />
          <stop offset="1" stopColor="#b73915" />
        </linearGradient>
        <linearGradient id="lid" x2="0.8" y2="1">
          <stop stopColor="#ffb361" />
          <stop offset=".55" stopColor="#ff6933" />
          <stop offset="1" stopColor="#ec4214" />
        </linearGradient>
        <radialGradient id="halo">
          <stop stopColor="#ff531e" stopOpacity=".52" />
          <stop offset="1" stopColor="#ff5c20" stopOpacity="0" />
        </radialGradient>
        <pattern id="dots" width="28" height="16" patternUnits="userSpaceOnUse">
          <circle cx="1" cy="1" r="1" fill="#8992a6" />
          <circle cx="15" cy="9" r="1" fill="#8992a6" />
        </pattern>
        <radialGradient id="fade">
          <stop stopColor="white" />
          <stop offset="1" />
        </radialGradient>
        <mask id="soft">
          <rect width="640" height="430" fill="url(#fade)" />
        </mask>
        <path
          id="tile"
          d="M -110 -8 L -15 -61 Q 0 -69 15 -61 L 110 -8 Q 124 0 110 8 L 15 61 Q 0 69 -15 61 L -110 8 Q -124 0 -110 -8Z"
        />
        <path
          id="rail"
          d="M 92 263 L 191 320 Q 203 327 218 318 L 480 168 Q 492 161 504 168 L 559 199"
        />
      </defs>
      <rect
        width="640"
        height="430"
        fill="url(#dots)"
        opacity=".6"
        mask="url(#soft)"
      />
      <g stroke="#697589" strokeWidth="1" opacity=".28" mask="url(#soft)">
        {Array.from({ length: 24 }, (_, i) => (
          <path
            key={i}
            d={"M" + (i * 56 - 440) + " 0 l750 430 m-750 0 l750 -430"}
          />
        ))}
      </g>
      <ellipse cx="325" cy="243" rx="231" ry="166" fill="url(#halo)" />
      <use href="#rail" fill="none" stroke="#ff7747" strokeWidth="2" />
      <use
        href="#rail"
        fill="none"
        stroke="#ffe7ba"
        strokeWidth="3"
        strokeDasharray="18 680"
        className="flow"
      />
      {[1.35, 1.6].map((s) => (
        <use
          key={s}
          href="#tile"
          transform={"translate(325 254) scale(" + s + ")"}
          fill="none"
          stroke="#ff8953"
          opacity=".35"
          strokeDasharray="4 6"
        />
      ))}
      {[260, 207, 154].map((y, i) => (
        <g key={y} transform={"translate(325 " + y + ")"}>
          <path
            d="M-117 0 v18 q0 5 7 9 l95 53 q15 8 30 0 l95 -53 q7 -4 7 -9 V0"
            fill={i === 2 ? "url(#edge)" : "#202635"}
            stroke={i === 2 ? "#ff9b69" : "#747a89"}
          />
          <use
            href="#tile"
            y="19"
            fill="none"
            stroke="#ff7542"
            strokeWidth="2"
          />
          <use
            href="#tile"
            fill={i === 2 ? "url(#lid)" : "#333948"}
            stroke={i === 2 ? "#ffd398" : "#9799a0"}
            strokeWidth="1.5"
          />
          {i < 2 ? (
            <>
              <use
                href="#tile"
                transform="scale(.88)"
                fill="url(#halo)"
                stroke="#ff7439"
              />
              {[0, 1, 2].map((n) => (
                <circle
                  key={n}
                  cx={-89 + 8 * n}
                  cy={31 + 4.5 * n}
                  r="2.3"
                  fill="#ffaf75"
                />
              ))}
            </>
          ) : (
            <g transform="matrix(1 .55 -1 .55 0 -3)">
              <Terminal
                x="-34"
                y="-34"
                width="68"
                height="68"
                color="#fff"
                strokeWidth={3}
              />
            </g>
          )}
        </g>
      ))}
      {[
        [92, 251],
        [555, 185],
      ].map(([x, y], i) => (
        <g key={x} transform={"translate(" + x + " " + y + ")"}>
          <rect
            x="-30"
            y="-30"
            width="60"
            height="60"
            rx="16"
            fill="#191f2b"
            stroke="#575e71"
          />
          {i ? (
            <GitPullRequest
              x="-14"
              y="-14"
              width="28"
              height="28"
              color="#bfa7ff"
            />
          ) : (
            <GitBranch x="-14" y="-14" width="28" height="28" color="#ff9062" />
          )}
          <text
            y="-46"
            textAnchor="middle"
            fontSize="14"
            fill="#c7cfdd"
            fontFamily="var(--mono)"
          >
            {i ? "Pull request" : "Repository"}
          </text>
        </g>
      ))}
    </svg>
  );
}
function Movie() {
  const ref = useRef<HTMLDialogElement>(null);
  return (
    <>
      <button
        className="action"
        onClick={() => {
          ref.current!.showModal();
          ref
            .current!.querySelector("video")!
            .play()
            .catch(() => {});
        }}
      >
        <Play size={16} fill="currentColor" />
        Watch demo <span>0:54</span>
      </button>
      <dialog
        ref={ref}
        className="movie"
        aria-label="Workflow video"
        onClose={() => ref.current?.querySelector("video")?.pause()}
      >
        <div className="lineup">
          <b>PR #1 · Dashboard replay</b>
          <button aria-label="Close video" onClick={() => ref.current?.close()}>
            <X />
          </button>
        </div>
        <video
          controls
          playsInline
          preload="none"
          src={video}
          poster={poster}
        />
        <p>
          Silent replay with on-screen captions. The prompt and timing are
          condensed.
        </p>
      </dialog>
    </>
  );
}
function Home() {
  return (
    <>
      <section className="hero">
        <div>
          <div className="eyebrow">
            <i />
            Cloud coding agent
          </div>
          <h1>
            From task to
            <br />
            <em>pull request.</em>
          </h1>
          <p>
            Describe a change. Relay edits your code, runs tests in an isolated
            sandbox, and waits for your approval before opening a pull request.
          </p>
          <div className="cta">
            <Movie />
            <a href="#runs">
              Explore a real run <ArrowRight size={17} />
            </a>
          </div>
        </div>
        <Orbit />
      </section>
      <div className="stats">
        {(
          [
            [Layers, "100", "Concurrent Modal sandboxes", "benchmarks"],
            [Clock, "3.17 s", "Median cached startup", "benchmarks"],
            [CheckCircle2, "25", "Tests passed on PR #1", "runs"],
          ] as const
        ).map(([Icon, value, title, page]) => (
          <a href={"#" + page} key={title}>
            <Icon />
            <div>
              <b>{value}</b>
              <small>{title}</small>
            </div>
            <ArrowUpRight size={16} />
          </a>
        ))}
      </div>
      <section className="feature">
        <div className="eyebrow">Featured run</div>
        <h2>Relay fixed its own URL parser.</h2>
        <p>
          Follow the edit, the token limit that interrupted testing, and the
          saved patch that made it into main.
        </p>
        <a className="action" href="#runs">
          Replay PR #1 <ArrowRight size={16} />
        </a>
        <Patch short />
      </section>
    </>
  );
}
function Patch({ short = false }) {
  return (
    <div className="patchbox">
      <div className="lineup">
        <FileCode2 size={16} />
        relay/github.py <span>+5</span>
        <strong>−6</strong>
      </div>
      <pre>
        {trace.patch
          .trimEnd()
          .split("\n")
          .slice(3)
          .filter((l) => !short || l.startsWith("+"))
          .map((l, i) => (
            <code
              key={i}
              className={
                l.startsWith("+")
                  ? "addition"
                  : l.startsWith("-")
                    ? "deletion"
                    : ""
              }
            >
              {l + "\n"}
            </code>
          ))}
      </pre>
    </div>
  );
}
const stages = [
  [
    "Task",
    "Accept GitHub links with or without www. Keep rejecting nested links and other hosts.",
  ],
  [
    "Checkout",
    "Relay pinned main at 14c9ca2df and ran the original test suite in Modal.",
  ],
  [
    "Edit",
    "Gemini read the parser and updated one file. The token limit stopped the run before it could verify the edit.",
  ],
  [
    "Verification",
    "The operator used Verify saved patch to run pytest in a fresh sandbox. The same patch passed without another model call.",
  ],
  [
    "Approval",
    "The operator reviewed the diff and approved publishing a branch based on the pinned commit.",
  ],
  [
    "Merged",
    "Relay opened PR #1. Both CI checks passed and the maintainer merged the change into main.",
  ],
];
function Run() {
  const [i, set] = useState(0),
    [playing, play] = useState(false);
  useEffect(() => {
    if (!playing) return;
    if (i === 5) {
      play(false);
      return;
    }
    const id = setTimeout(() => set(i + 1), 5500);
    return () => clearTimeout(id);
  }, [i, playing]);
  let logs =
    i === 1
      ? trace.live.slice(0, 5)
      : i === 2
        ? trace.live.slice(5)
        : trace.verify;
  return (
    <section className="storyPage">
      <div className="eyebrow">Recorded run · PR #1</div>
      <h1>Support www.github.com URLs</h1>
      <p>
        28-rohan/cloud-native-ai-coding-harness · Gemini 3.1 Flash Lite · Python
      </p>
      <div className="case">
        <div className="lineup">
          <button
            className="action"
            onClick={() => {
              if (i === 5) set(0);
              play(!playing);
            }}
          >
            {playing ? (
              <Pause size={16} />
            ) : i === 5 ? (
              <RotateCcw size={16} />
            ) : (
              <Play size={16} />
            )}
            {playing ? "Pause" : i === 5 ? "Restart" : "Play replay"}
          </button>
          <span>Step {i + 1} of 6</span>
          <a href={pr}>
            PR #1 <ArrowUpRight size={16} />
          </a>
        </div>
        <div className="storySplit">
          <div className="rail">
            {stages.map(([name], j) => (
              <button
                key={name}
                aria-pressed={i === j}
                onClick={() => {
                  play(false);
                  set(j);
                }}
              >
                0{j + 1} <b>{name}</b>
              </button>
            ))}
          </div>
          <div className="stage">
            <h2>{stages[i][0]}</h2>
            <p>{stages[i][1]}</p>
            {i === 0 ? (
              <div className="brief">
                <GitBranch />
                main · 14c9ca2df
                <pre>
                  https://www.github.com/owner/repo
                  <br />↓<br />
                  owner/repo
                </pre>
              </div>
            ) : i < 4 ? (
              <div className="logs">
                <div>
                  {i === 3 ? "Verification run" : "Coding run"} · selected
                  events
                </div>
                {logs.map(([t, msg], j) => (
                  <div key={j}>
                    <time>+{t}s</time>
                    {msg}
                  </div>
                ))}
              </div>
            ) : i === 4 ? (
              <Patch />
            ) : (
              <div className="brief">
                <GitMerge />
                Merged · 1 file changed
                <a href={pr + "/files"}>
                  View on GitHub <ArrowUpRight size={16} />
                </a>
              </div>
            )}
            <div className="moves">
              <button
                disabled={!i}
                onClick={() => {
                  play(false);
                  set(i - 1);
                }}
              >
                Back
              </button>
              {i < 5 ? (
                <button
                  onClick={() => {
                    play(false);
                    set(i + 1);
                  }}
                >
                  Next step <ArrowRight size={15} />
                </button>
              ) : (
                <a href="#architecture">
                  Architecture <ArrowRight size={15} />
                </a>
              )}
            </div>
          </div>
        </div>
      </div>
      <p>
        Condensed playback of two recorded runs. Event times start at zero for
        each run. Approval and merge are summarized from PR #1.
      </p>
    </section>
  );
}
function Architecture() {
  return (
    <section className="storyPage">
      <div className="eyebrow">Architecture</div>
      <h1>How Relay runs a task</h1>
      <p>
        The private dashboard runs locally. This public site only plays saved
        examples.
      </p>
      <div className="flowgrid">
        {(
          [
            [
              Monitor,
              "React dashboard",
              "Select a repository, describe the change and authorize the estimated cloud usage.",
            ],
            [
              Database,
              "FastAPI + PostgreSQL",
              "Pin a commit, reserve the task allowance and store run events for the dashboard.",
            ],
            [
              Cpu,
              "Redis + Celery",
              "Queue a run ID. A worker claims the run and asks a hosted model for the next action.",
            ],
            [
              Box,
              "Modal sandbox",
              "Test the baseline, apply edits to a clean checkout and run the suite again.",
            ],
            [
              Activity,
              "Server-sent events",
              "Stream progress, command output and file changes back to React for review.",
            ],
            [
              ShieldCheck,
              "GitHub App",
              "Check the approved patch hash, destination and base before opening a PR. The developer controls the merge.",
            ],
          ] as const
        ).map(([Icon, name, desc], i) => (
          <article key={name}>
            <Icon />
            <small>0{i + 1}</small>
            <h2>{name}</h2>
            <p>{desc}</p>
          </article>
        ))}
      </div>
      <a className="action" href={repo + "/blob/main/docs/architecture.md"}>
        Read the architecture notes <ArrowUpRight size={16} />
      </a>
    </section>
  );
}
const pages = ["Overview", "Runs", "Benchmarks", "Architecture"];
function Site() {
  const current = () => location.hash.slice(1) || "overview";
  const [page, go] = useState(current);
  useEffect(() => {
    function next() {
      go(current());
      window.scrollTo(0, 0);
    }
    window.addEventListener("hashchange", next);
    return () => window.removeEventListener("hashchange", next);
  }, []);
  const trial = page === "benchmarks" || page === "batch";
  return (
    <div
      className={
        "site " + (page === "batch" ? "trial" : trial ? "reportPage" : "")
      }
    >
      <div className="mast">
        <div className="bound">
          <a className="word" href="#overview">
            <Workflow />
            Relay
          </a>
          <div className="links" role="navigation" aria-label="Portfolio">
            {pages.map((n) => (
              <a
                key={n}
                href={"#" + n.toLowerCase()}
                aria-current={
                  (trial ? "benchmarks" : page) === n.toLowerCase()
                    ? "page"
                    : undefined
                }
              >
                {n}
              </a>
            ))}
          </div>
          <a className="source" href={repo}>
            <Github size={17} />
            GitHub
            <ArrowUpRight size={14} />
          </a>
        </div>
      </div>
      {trial ? (
        <Trials key={page} bench={page === "benchmarks"} />
      ) : (
        <main className="bound">
          {page === "runs" ? (
            <Run />
          ) : page === "architecture" ? (
            <Architecture />
          ) : (
            <Home />
          )}
        </main>
      )}
      <footer className="bound">
        <a href="https://github.com/28-rohan">Built by 28-rohan</a>
        <span>Recorded examples · No live compute</span>
        <a href="./THIRD_PARTY.txt">Licenses</a>
      </footer>
    </div>
  );
}
createRoot(document.getElementById("root")!).render(<Site />);
