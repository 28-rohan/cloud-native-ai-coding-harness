"""Export only the three trusted fixtures. Run from the repo with python -m benchmarks.portfolio."""

import difflib
import json
from pathlib import Path
from relay.fixtures import DEMOS, command, local_check


def main():
    demos = []
    for repo, fixture in DEMOS.items():
        before, failure = local_check(fixture, False)
        after, output = local_check(fixture, True)
        if before != 1 or after or "checks passed" not in output:
            raise ValueError(f"Fixture verification failed for {repo}")
        patch = "".join(
            difflib.unified_diff(
                fixture.source.splitlines(True),
                fixture.fixed().splitlines(True),
                fromfile="a/" + fixture.path,
                tofile="b/" + fixture.path,
            )
        )
        demos.append(
            {
                "repo": repo,
                "task": fixture.task,
                "language": fixture.lang,
                "file": fixture.path,
                "command": " ".join(command(fixture)),
                "output": output.strip(),
                "patch": patch,
            }
        )
    (Path(__file__).resolve().parents[1] / "web/portfolio/demos.json").write_text(
        json.dumps(demos, indent=2) + "\n", encoding="utf-8"
    )


if __name__ == "__main__":
    main()
