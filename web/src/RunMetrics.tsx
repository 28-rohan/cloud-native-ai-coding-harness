import type { Run } from "./types";
import { done } from "./format";

export function RunMetrics({ rows }: { rows: Run[] }) {
  return (
    <div className="bench">
      {["replay", "sandbox", "live"].map((mode, index) => {
        const runs = rows.filter((run) => run.mode === mode),
          ok = runs.filter(done).length,
          cached = runs.filter((run) => run.cached && run.ended);
        const fast = cached.filter(
          (run) => run.ready && run.ready - run.accepted < 5 && done(run),
        ).length;
        return (
          <section className="panel" key={mode}>
            <h2>{["Local replay", "Sandbox load", "Live agents"][index]}</h2>
            <p>
              {
                [
                  "Scripted fixes with local tests",
                  "Recorded actions in Modal",
                  "Hosted models and real tools",
                ][index]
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
