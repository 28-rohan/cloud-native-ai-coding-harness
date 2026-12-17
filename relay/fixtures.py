"""Only these immutable source pairs are executable on the local host."""

import subprocess
import sys
import tempfile
from dataclasses import dataclass
from pathlib import Path


@dataclass(frozen=True)
class Fixture:
    lang: str
    task: str
    path: str
    source: str
    before: str
    after: str
    test: str

    def fixed(self):
        return self.source.replace(self.before, self.after)


DEMOS = {
    "demo/storefront": Fixture(
        "TypeScript",
        "Fix product pagination",
        "products.ts",
        """export function products(page: number, size: number) {
  const items = Array.from({ length: 10 }, (_, i) => i + 1);
  const start = page * size;
  return items.slice(start, start + size);
}
""",
        "page * size",
        "(page - 1) * size",
        """import { products } from './products.ts';
import assert from 'node:assert/strict';
assert.deepEqual(products(1, 5), [1,2,3,4,5]);
assert.deepEqual(products(2, 5), [6,7,8,9,10]);
assert.deepEqual(products(3, 5), []);
console.log('3 checks passed · page one, page two, empty page');
""",
    ),
    "demo/calendar": Fixture(
        "Python",
        "Handle leap years in February",
        "calendar_days.py",
        """def february_days(year):
    leap = year % 4 == 0
    return 29 if leap else 28
""",
        "year % 4 == 0",
        "year % 4 == 0 and (year % 100 != 0 or year % 400 == 0)",
        """from calendar_days import february_days
assert february_days(1900) == 28, '1900 is not a leap year'
assert february_days(2000) == 29
assert february_days(2024) == 29
assert february_days(2025) == 28
print('4 checks passed · century and leap year cases')
""",
    ),
    "demo/checkout": Fixture(
        "JavaScript",
        "Reject invalid checkout quantities",
        "quantity.mjs",
        """export function validQuantity(value) {
  return value > 0;
}
""",
        "value > 0",
        "Number.isInteger(value) && value > 0",
        """import {validQuantity as valid} from './quantity.mjs';
import assert from 'node:assert/strict';
assert.equal(valid(1.2), false);
assert.equal(valid('3'), false);
assert.equal(valid(0), false);
assert.equal(valid(3), true);
console.log('4 checks passed · decimal, string, zero, integer');
""",
    ),
}


def test_name(f):
    return "check.py" if f.lang == "Python" else "check.mjs"


def command(f):
    return ["python", "check.py"] if f.lang == "Python" else ["node", "check.mjs"]


from threading import BoundedSemaphore

local_process_slots = BoundedSemaphore(6)


def local_check(f, patched):
    # No model outputs, external repository files or commands enter this function.
    if not any(f is v for v in DEMOS.values()):
        raise ValueError("Unknown local fixture")
    with local_process_slots, tempfile.TemporaryDirectory() as tmp:
        d = Path(tmp)
        (d / f.path).write_text(f.fixed() if patched else f.source, encoding="utf8")
        (d / test_name(f)).write_text(f.test, encoding="utf8")
        cmd = command(f)
        if cmd[0] == "python":
            cmd[0] = sys.executable
        result = subprocess.run(
            cmd,
            cwd=d,
            timeout=12,
            capture_output=True,
            encoding="utf-8",
            errors="replace",
        )
        return result.returncode, (result.stdout + result.stderr).replace(
            tmp, "/project"
        )[:1200]
