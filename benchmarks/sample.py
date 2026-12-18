"""Sample live test child processes in the isolated Linux worker."""
import json
import time
from pathlib import Path

samples = []
while not Path("/tmp/stop-sampling").exists():
    count = 0
    for entry in Path("/proc").glob("[0-9]*/cmdline"):
        try:
            args = entry.read_bytes().split(b"\0")
            if len(args) > 1 and args[1] in (b"check.mjs", b"check.py"):
                count += 1
        except OSError:
            continue
    samples.append([time.time(), count])
    time.sleep(0.005)
Path("/tmp/processes.json").write_text(json.dumps(samples))
