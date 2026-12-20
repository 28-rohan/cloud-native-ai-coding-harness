"""User-scoped GitHub App access. No access tokens in archives or model inputs."""

import io
import json
import os
import re
import zipfile
from urllib.parse import quote, urlparse

import httpx
from fastapi import HTTPException

from .fixtures import DEMOS, test_name
from .store import decrypt, digest, get, now, put

NAME = re.compile(
    r"^[A-Za-z0-9_-][A-Za-z0-9_.-]{0,99}/[A-Za-z0-9_-][A-Za-z0-9_.-]{0,99}$"
)


def name(repo):
    repo = repo.strip().removesuffix("/").removesuffix(".git")
    for prefix in ["https://github.com/", "https://www.github.com/"]:
        if repo.startswith(prefix):
            repo = repo[len(prefix):]
            break
    if not NAME.fullmatch(repo):
        raise HTTPException(422, "Use owner/repository or a GitHub URL")
    return repo


def token(owner):
    data = get("login:" + owner)
    return decrypt(data["token"]) if data else None


def gh(owner, path, method="GET", body=None, optional=False):
    key = token(owner)
    if not key and (method != "GET" or path == "/user"):
        raise HTTPException(403, "Connect your GitHub App")
    headers = {"Accept": "application/vnd.github+json"}
    if key:
        headers["Authorization"] = "Bearer " + key
    try:
        res = httpx.request(
            method,
            "https://api.github.com" + path,
            headers=headers,
            json=body,
            timeout=20,
        )
    except httpx.HTTPError:
        raise HTTPException(502, "GitHub is unavailable")
    if res.status_code == 404 and optional:
        return None
    if res.status_code in (401, 403, 404):
        raise HTTPException(403, "GitHub access denied or repository unavailable")
    if res.status_code >= 300:
        raise HTTPException(
            409, "GitHub rejected this operation. Check permissions and branch rules."
        )
    return res.json()


def resolve(owner, repo, ref=""):
    repo = name(repo)
    if repo in DEMOS:
        f = DEMOS[repo]
        return dict(
            repo=repo,
            ref="fixture",
            rev=digest(f.source + f.test)[:40],
            lang=f.lang,
            private=False,
            write=False,
        )
    info = gh(owner, "/repos/" + repo)
    ref = ref or info["default_branch"]
    if not re.fullmatch(r"[\w./-]{1,150}", ref) or ".." in ref:
        raise HTTPException(422, "Invalid ref")
    rev = gh(owner, "/repos/" + repo + "/commits/" + quote(ref, safe=""))["sha"]
    return dict(
        repo=info["full_name"],
        ref=ref,
        rev=rev,
        lang=info.get("language") or "Other",
        private=info["private"],
        write=info.get("permissions", {}).get("push", False),
    )


def allowed(r):
    if r.private:
        if not token(r.owner):
            raise HTTPException(403, "Reconnect GitHub")
        gh(r.owner, "/repos/" + r.repo + "/commits/" + r.rev)


def grant_key(owner, repo, provider):
    return f"grant:{owner}:{repo.lower()}:{provider}"


def consent(r):
    if r.private:
        allowed(r)
        eligible = os.getenv("PRIVATE_PROVIDERS", "").split(",")
        if r.provider not in eligible or not get(
            grant_key(r.owner, r.repo, r.provider)
        ):
            raise HTTPException(
                403,
                "The provider needs account eligibility and explicit repository approval",
            )


def safe(path):
    return (
        bool(re.fullmatch(r"[A-Za-z0-9_@./+ -]{1,220}", path))
        and not path.startswith(("/", "-"))
        and all(
            part not in ("", "..", ".", "node_modules", "__pycache__")
            and not part.startswith(".")
            for part in path.split("/")
        )
        and not re.search(
            r"(credentials|private.key|secrets?|id_rsa|\.pem$|\.key$|\.p12$)",
            path,
            re.I,
        )
    )


def checkout(r):
    if r.repo in DEMOS:
        f = DEMOS[r.repo]
        return {f.path: f.source, test_name(f): f.test}
    consent(r)
    auth = token(r.owner)
    headers = {"Authorization": "Bearer " + auth} if auth else {}
    url = "https://api.github.com/repos/" + r.repo + "/zipball/" + r.rev
    res = httpx.get(url, headers=headers, timeout=20)
    link = res.headers.get("location", "")
    if urlparse(link).hostname != "codeload.github.com" or not link.startswith(
        "https://codeload.github.com/"
    ):
        raise ValueError("Cannot fetch a pinned GitHub archive")
    buf = io.BytesIO()
    with httpx.stream("GET", link, timeout=30) as stream:
        stream.raise_for_status()
        for b in stream.iter_bytes():
            if buf.tell() + len(b) > 12_000_000:
                raise ValueError("Archive exceeds 12 MB")
            buf.write(b)
    files = {}
    with zipfile.ZipFile(buf) as z:
        if (
            len(z.infolist()) > 5000
            or sum(i.file_size for i in z.infolist()) > 30_000_000
        ):
            raise ValueError("Repository exceeds demo limits")
        for i in z.infolist():
            path = i.filename.partition("/")[2]
            if (
                not safe(path)
                or i.is_dir()
                or i.file_size > 2_000_000
                or (i.external_attr >> 28) == 10
            ):
                continue
            try:
                text = z.read(i).decode()
            except UnicodeError:
                continue
            if "\0" not in text:
                files[path] = text
    return files


def approval_id(r, sha, dest):
    return digest(json.dumps([r.owner, r.id, r.rev, sha, dest]))


def published(r):
    if r.state != "ready_for_review" or r.repo in DEMOS:
        return None
    aid = approval_id(r, r.value(True)["sha256"], r.repo)
    return get("published:" + aid) or get("fork-link:" + r.id)


def approve(r, sha, fork):
    allowed(r)
    if r.repo in DEMOS or r.state != "ready_for_review" or not r.patch:
        raise HTTPException(409, "Only verified GitHub patches can be published")
    diff = r.value(True)
    if sha != diff["sha256"]:
        raise HTTPException(409, "Patch changed. Refresh the diff.")
    dest = name(fork) if fork else r.repo
    verify_target(r, dest)
    aid = approval_id(r, sha, dest)
    put(
        "approval:" + aid,
        dict(owner=r.owner, run=r.id, dest=dest, sha=sha),
        min(1800, r.ended + 86400 - now()),
    )
    return {"id": aid, "destination": dest}


def verify_target(r, dest):
    if not token(r.owner):
        raise HTTPException(403, "Connect GitHub before publishing")
    src = resolve(r.owner, r.repo, r.ref)
    if src["rev"] != r.rev or bool(src["private"]) != bool(r.private):
        raise HTTPException(409, "Base changed. Run and review again.")
    if dest == r.repo:
        if not src["write"]:
            raise HTTPException(403, "Choose a writable fork or download the patch")
        return
    if r.private:
        raise HTTPException(403, "Private forks are disabled")
    fork = gh(r.owner, "/repos/" + dest)
    parents = [(fork.get(k) or {}).get("full_name") for k in ("parent", "source")]
    if (
        fork["private"]
        or r.repo not in parents
        or not fork.get("permissions", {}).get("push")
        or fork["owner"]["login"] != gh(r.owner, "/user")["login"]
    ):
        raise HTTPException(403, "Select a writable personal fork of this project")


def publish(r, aid):
    a = get("approval:" + aid)
    if (
        not a
        or a["owner"] != r.owner
        or a["run"] != r.id
        or a["sha"] != r.value(True)["sha256"]
    ):
        raise HTTPException(409, "Approval missing or expired")
    dest = a["dest"]
    verify_target(r, dest)
    branch = "relay/" + r.id
    root = "/repos/" + dest

    def call(path, body=None, optional=False):
        return gh(r.owner, root + path, "POST" if body else "GET", body, optional)

    prior = get("published:" + aid)
    if prior:
        return prior
    edits = json.loads(decrypt(r.edits) if r.private else r.edits)
    if not edits or not all(safe(p) for p in edits):
        raise HTTPException(409, "Unsupported changes")
    base = call("/git/commits/" + r.rev)
    nodes = [
        dict(path=p, mode="100644", type="blob", content=edits[p])
        for p in sorted(edits)
    ]
    tree = call("/git/trees", dict(base_tree=base["tree"]["sha"], tree=nodes))["sha"]
    ref = call("/git/ref/heads/" + branch, optional=True)
    if ref:
        existing = call("/git/commits/" + ref["object"]["sha"])
        if existing["tree"]["sha"] != tree or [
            v["sha"] for v in existing["parents"]
        ] != [r.rev]:
            raise HTTPException(409, "Branch conflict")
    else:
        profile = gh(r.owner, "/user")
        identity = dict(
            name=profile["login"],
            email=f"{profile['id']}+{profile['login']}@users.noreply.github.com",
        )
        commit = call(
            "/git/commits",
            dict(
                author=identity,
                committer=identity,
                tree=tree,
                parents=[r.rev],
                message="Apply reviewed Relay patch " + r.id[:8],
            ),
        )
        call("/git/refs", dict(ref="refs/heads/" + branch, sha=commit["sha"]))
    if dest != r.repo:
        result = dict(
            state="confirmation_required",
            url=f"https://github.com/{r.repo}/compare/{r.ref}...{dest.split('/')[0]}:{branch}?expand=1",
        )
    else:
        matches = call(
            "/pulls?state=all&head=" + quote(dest.split("/")[0] + ":" + branch, safe="")
        )
        pr = (
            matches[0]
            if matches
            else call(
                "/pulls",
                dict(
                    title="Relay update for " + ", ".join(sorted(edits))[:130],
                    head=branch,
                    base=r.ref,
                    body="Relay verification: " + r.tests,
                ),
            )
        )
        result = dict(state="opened", url=pr["html_url"])
    if dest != r.repo:
        put("fork-link:" + r.id, result, max(1, r.ended + 86400 - now()))
    put("published:" + aid, result, max(1, r.ended + 86400 - now()))
    return result
