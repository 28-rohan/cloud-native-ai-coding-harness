import { useEffect, useRef } from "react";
import {
  CheckCircle2,
  Clock3,
  LoaderCircle,
  X,
  XCircle,
  TriangleAlert,
} from "lucide-react";
import type { Run } from "./types";
import { done, label } from "./format";
import React from "react";

export function Status({ run, icon = false }: { run: Run; icon?: boolean }) {
  const Icon = done(run)
    ? CheckCircle2
    : !run.ended
      ? run.state === "queued"
        ? Clock3
        : LoaderCircle
      : run.state === "incomplete"
        ? TriangleAlert
        : XCircle;
  return (
    <span
      className={
        "badge " +
        (done(run) ? "ok" : !run.ended ? "busy" : "bad") +
        (icon ? " icon" : "")
      }
      title={label(run)}
    >
      <Icon
        className={!run.ended && run.started ? "spin" : ""}
        size={icon ? 17 : 13}
      />
      {!icon && label(run)}
    </span>
  );
}
export function Mark() {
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
export function Repo({ run }: { run: Run }) {
  return (
    <span className="repo">
      <i style={{ background: colors[run.lang] || "#999" }} />
      {run.repo}
    </span>
  );
}
export function Dialog({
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
      onClick={(event) => {
        if (event.target === ref.current) close();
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
