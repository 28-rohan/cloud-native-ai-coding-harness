import { useState } from "react";
import { ArrowUpRight, GitPullRequest } from "lucide-react";
import type { Run, Publication } from "./types";
import { api } from "./api";

import { Dialog } from "./Shared";

export function PublicationLink({ value }: { value: Publication }) {
  return (
    <a className="dark" href={value.url} target="_blank" rel="noreferrer">
      <GitPullRequest size={15} />
      {value.state === "opened"
        ? "View pull request"
        : "Continue on GitHub"}{" "}
      <ArrowUpRight size={14} />
    </a>
  );
}
export function Review({
  run,
  close,
  published,
}: {
  run: Run;
  close: () => void;
  published: (publication: Publication) => void;
}) {
  const [fork, setFork] = useState(""),
    [error, setError] = useState(""),
    [link, setLink] = useState<Publication>(),
    [approved, setApproved] = useState(false),
    [busy, setBusy] = useState(false);
  async function publish() {
    setBusy(true);
    setError("");
    try {
      const approval = await api("runs/" + run.id + "/approvals", {
        sha256: run.sha256,
        fork,
      });
      const publication = await api(
        "approvals/" + approval.id + "/publish",
        {},
      );
      setLink(publication);
      published(publication);
    } catch (event) {
      setError((event as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog
      title={link ? "Branch published" : "Review pull request"}
      close={() => {
        if (!busy) close();
      }}
    >
      <b>{run.task}</b>
      <p>
        Tests passed ·{" "}
        {run.route ? "FastAPI route checks" : "Sandbox verification"}
      </p>
      <p>Head · relay/{run.id}</p>
      <p>
        Base · {run.repo} / {run.ref} @ {run.rev.slice(0, 9)}
      </p>
      <code>SHA-256 · {run.sha256}</code>
      {!link && !run.private && (
        <label>
          Personal fork (optional)
          <input
            placeholder="owner/repo"
            value={fork}
            disabled={busy}
            onChange={(event) => {
              setFork(event.target.value);
              setApproved(false);
            }}
          />
        </label>
      )}
      {!link && (
        <p>
          {fork
            ? "Push a new branch to " +
              fork +
              " and finish the pull request on GitHub."
            : "Push a new branch to " +
              run.repo +
              " and open a pull request. This may trigger CI."}
        </p>
      )}
      {error && <p className="error">{error}</p>}
      {link ? (
        <PublicationLink value={link} />
      ) : (
        <>
          <label className="agree">
            <input
              type="checkbox"
              checked={approved}
              disabled={busy}
              onChange={(event) => setApproved(event.target.checked)}
            />
            I reviewed this diff and approve publishing this branch. No merge
            will occur.
          </label>
          <button
            className="primary"
            disabled={busy || !approved}
            onClick={publish}
          >
            {busy
              ? "Publishing…"
              : fork
                ? "Approve and push to fork"
                : "Approve and open PR"}
          </button>
        </>
      )}
    </Dialog>
  );
}
