"""Remote sandbox adapter. No host subprocesses for model or repository input."""

import io
import json
import os
import re
import shlex
import tomllib
import zipfile

import modal

from .fixtures import DEMOS, command
from .github import checkout
from .limits import sandbox_budget
from .store import check, digest, emit, get, put

IMAGE_VERSION = "node24-python312-v2"


ROUTE_TEST = """
import asyncio, json, sys, httpx
from main import app

async def verify():
    spec = json.loads(sys.argv[1])
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url='http://test') as client:
        home = await client.get('/')
        assert home.status_code == 200, ('GET /', home.status_code)
        response = await client.get(spec['path'])
        assert response.status_code == 200, (spec['path'], response.status_code)
        assert response.json() == spec['expected'], 'JSON response mismatch'
        print('2 checks passed')

asyncio.run(verify())
"""


def profile(r, files):
    if r.repo in DEMOS:
        return [], command(DEMOS[r.repo])
    route = get("route:" + r.id) if getattr(r, "id", None) else None
    if route:
        if not {"main.py", "uv.lock", "pyproject.toml"} <= files.keys():
            raise ValueError(
                "FastAPI checks require main.py, pyproject.toml and uv.lock"
            )
        return [], [
            "python",
            "-c",
            ROUTE_TEST,
            json.dumps(route),
        ]
    if "package.json" in files:
        manifest = json.loads(files["package.json"])
        if not manifest.get("scripts", {}).get("test"):
            raise ValueError("Missing package test script")
        if "pnpm-lock.yaml" in files:
            return ["pnpm", "install", "--frozen-lockfile", "--ignore-scripts"], [
                "pnpm",
                "test",
            ]
        if "package-lock.json" in files:
            return ["npm", "ci", "--ignore-scripts", "--no-audit", "--no-fund"], [
                "npm",
                "test",
            ]
        if manifest.get("dependencies") or manifest.get("devDependencies"):
            raise ValueError("A supported lockfile is required")
        return [], ["npm", "test"]
    if "uv.lock" in files:
        return ["uv", "sync", "--frozen", "--no-install-project"], [
            ".venv/bin/python",
            "-m",
            "pytest",
            "-q",
        ]
    if any(path.endswith(".py") for path in files):
        deps = (
            [
                "python",
                "-m",
                "pip",
                "install",
                "--only-binary=:all:",
                "-r",
                "requirements.txt",
            ]
            if "requirements.txt" in files
            else []
        )
        return deps, ["python", "-m", "pytest", "-q"]
    raise ValueError("No supported project found at repository root")


def archive(files):
    b = io.BytesIO()
    with zipfile.ZipFile(b, "w", zipfile.ZIP_DEFLATED) as z:
        for path, content in files.items():
            z.writestr(path, content)
    return b.getvalue()


def route_packages(lock):
    packages = tomllib.loads(lock)["package"]
    pins = []
    for name in ("fastapi", "httpx", "starlette"):
        matches = [p for p in packages if p["name"] == name]
        if (
            len(matches) != 1
            or not re.fullmatch(r"[0-9]+(?:\.[0-9]+){1,3}", matches[0]["version"])
            or matches[0].get("source", {}).get("registry", "").rstrip("/")
            != "https://pypi.org/simple"
        ):
            raise ValueError(
                "Route checks need single PyPI versions of FastAPI, httpx and Starlette"
            )
        pins.append(name + "==" + matches[0]["version"])
    return pins


class Workspace:
    def __init__(self, r):
        self.r = r
        self.app = modal.App.lookup("relay-harness", create_if_missing=True)
        self.sb = None
        self.key = "cache:" + digest(
            f"{r.owner}:{r.repo}:{r.rev}:{IMAGE_VERSION}:{os.getenv('RELAY_IMAGE', '')}"
        )

    def close(self):
        if self.sb:
            sb, self.sb = self.sb, None
            sb.terminate()

    def start(self, img, setup=False):
        self.close()
        check(self.r)
        sandbox_budget()
        network = (
            {
                "outbound_domain_allowlist": [
                    "registry.npmjs.org",
                    "pypi.org",
                    "files.pythonhosted.org",
                ]
            }
            if setup
            else {"block_network": True}
        )
        self.sb = modal.Sandbox.create(
            app=self.app,
            image=img,
            cpu=(0.5, 1.0),
            memory=(1024, 2048),
            timeout=int(os.getenv("SANDBOX_SECONDS", "120")),
            idle_timeout=min(90, int(os.getenv("SANDBOX_SECONDS", "120"))),
            **network,
        )
        emit(
            self.r, "sandbox", "Isolated workspace allocated", sandbox=self.sb.object_id
        )

    def run(self, argv, cwd="/project", limit=50):
        check(self.r)
        emit(self.r, "command", shlex.join(argv)[:280])
        proc = self.sb.exec(
            *argv,
            workdir=cwd,
            timeout=limit,
            stderr=modal.stream_type.StreamType.STDOUT,
            env={"CI": "true"},
        )
        output = ""
        sent = 0
        for line in proc.stdout:
            if len(output) < 12000:
                output += line[: 12000 - len(output)]
                if len(output) - sent >= 700 or sent == 0:
                    emit(self.r, "output", output[sent:])
                    sent = len(output)
        proc.wait()
        emit(self.r, "command_end", f"Exit {proc.returncode}")
        if not output or len(output) > sent:
            emit(self.r, "output", output[sent:] or f"Exit code {proc.returncode}")
        return proc.returncode, output

    def base(self):
        if os.getenv("RELAY_IMAGE"):
            return modal.Image.from_id(os.environ["RELAY_IMAGE"])
        if self.r.repo == "demo/calendar":
            return (
                modal.Image.debian_slim(python_version="3.12")
                .pip_install("pytest")
                .run_commands("mkdir -p /project")
            )
        return (
            modal.Image.from_registry("node:24-bookworm-slim", add_python="3.12")
            .pip_install("pytest", "uv")
            .run_commands("npm install --global pnpm@10", "mkdir -p /project")
        )

    def prepare(self):
        # Cache source alongside the snapshot to avoid another archive download.
        from .store import decrypt, encrypt

        cached = get(self.key)
        if cached:
            self.files = json.loads(
                decrypt(cached["source"]) if self.r.private else cached["source"]
            )
        else:
            self.files = checkout(self.r)
        install, self.tests = profile(self.r, self.files)
        if ROUTE_TEST in self.tests:
            # Keep the repository out of the image build and both test sandboxes offline.
            pins = route_packages(self.files["uv.lock"])
            self.image = (
                modal.Image.debian_slim(python_version="3.12")
                .pip_install("pytest", *pins)
                .run_commands("mkdir -p /project")
            )
            emit(
                self.r,
                "sandbox",
                "Minimal FastAPI route environment: " + ", ".join(pins),
            )
            self.start(self.image)
            self.load_routes()
            return False
        if self.r.private and install and not os.getenv("RELAY_IMAGE"):
            raise ValueError("Private dependencies require a prebuilt RELAY_IMAGE")
        if self.r.private:
            install = []
        if cached:
            self.image = modal.Image.from_id(cached["image"])
            self.start(self.image)
        else:
            self.start(self.base(), bool(install))
            self.sb.filesystem.write_bytes(archive(self.files), "/tmp/checkout.zip")
            code, _ = self.run(
                ["python", "-m", "zipfile", "-e", "/tmp/checkout.zip", "/project"], "/"
            )
            if code:
                raise ValueError("Checkout failed")
            if install and self.run(install)[0]:
                raise ValueError("Dependency setup failed")
            self.sb.filesystem.write_text(self.r.rev, "/tmp/relay-revision")
            self.image = self.sb.snapshot_filesystem(ttl=82800)
            source = json.dumps(self.files)
            put(
                self.key,
                {
                    "image": self.image.object_id,
                    "source": encrypt(source) if self.r.private else source,
                },
                81000,
            )
            self.start(self.image)
        self.probe()
        return bool(cached)

    def load_routes(self):
        self.sb.filesystem.write_bytes(archive(self.files), "/tmp/checkout.zip")
        if self.run(
            ["python", "-m", "zipfile", "-e", "/tmp/checkout.zip", "/project"], "/"
        )[0]:
            raise ValueError("Route checkout failed")
        if self.run(["python", "-c", "import httpx, fastapi"])[0]:
            raise ValueError("FastAPI environment unavailable")

    def probe(self):
        code, _ = self.run(
            [
                "python",
                "-c",
                "import os,sys; assert os.listdir('.') and open('/tmp/relay-revision').read()==sys.argv[1]",
                self.r.rev,
            ]
        )
        if code:
            raise ValueError("Empty checkout")
        cmd = self.tests
        if cmd[0] in ("node", "npm", "pnpm"):
            probe = [cmd[0], "--version"]
        else:
            probe = [
                cmd[0],
                "-c",
                "import httpx, fastapi" if ROUTE_TEST in cmd else "import pytest",
            ]
        if self.run(probe)[0]:
            raise ValueError("Test runner unavailable")

    def test(self, edits, reset=True):
        # Every candidate starts again from the unmodified snapshot.
        if reset:
            self.start(self.image)
            if ROUTE_TEST in self.tests:
                self.load_routes()
        for path, content in edits.items():
            self.sb.filesystem.write_bytes(content.encode(), "/project/" + path)
        return self.run(self.tests)
