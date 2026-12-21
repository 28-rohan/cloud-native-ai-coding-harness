import type { Run } from "./types";

export const clock = (timestamp: number) =>
  new Date(timestamp * 1000).toLocaleTimeString("en-GB");
const duration = (seconds: number) =>
  seconds < 60
    ? seconds.toFixed(1) + "s"
    : Math.floor(seconds / 60) + "m " + Math.floor(seconds % 60) + "s";
export const age = (run: Run) =>
  duration(Math.max(0, (run.ended || Date.now() / 1000) - run.accepted));
export const done = (run: Run) => run.state === "ready_for_review";
export const label = (run: Run) =>
  done(run) ? "Ready for review" : run.state.replaceAll("_", " ");
