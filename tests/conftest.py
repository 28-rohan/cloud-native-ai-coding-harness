import os
import tempfile

testroot = tempfile.TemporaryDirectory()
os.environ.update(
    RELAY_DATA=testroot.name, REPLAY_DELAY="0", RELAY_MODAL="0", RELAY_LIVE="0"
)
for key in ["DATABASE_URL", "REDIS_URL", "GITHUB_CLIENT_ID", "GITHUB_CLIENT_SECRET"]:
    os.environ.pop(key, None)
from cryptography.fernet import Fernet

from relay import store, worker

store.init()


def pytest_sessionfinish(session, exitstatus):
    worker.pool.shutdown(wait=True)
    store.engine.dispose()
    testroot.cleanup()


os.environ["RELAY_KEY"] = Fernet.generate_key().decode()
