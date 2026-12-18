# Enabling optional integrations

The shipped settings leave cloud execution off. Verify your own free credits and account quotas before enabling a service. Flags and counters limit usage but cannot guarantee an external invoice of zero. Use the bundled replay if credit coverage is unknown.

## Environment

### Dashboard spending controls

Choose **New run → Live AI · hosted model** to review the task, provider and remaining allowances. Replay is still the default. The confirmation applies to one submission. Settings shows the daily Gemini allowance. The API and worker enforce the limits even for requests outside the dashboard.

- DAILY_CLOUD_TASKS defaults to one shared cloud task per UTC day, including scripted Modal runs. A cancelled or failed task still counts. Reusing an idempotency key returns the original job without reserving another slot.
- DAILY_SANDBOX_STARTS is separate. Allow three starts for a cold task. SANDBOX_SECONDS defaults to 120 per environment. Setup, verification and additional repairs may each require a start.
- RUN_CALL_LIMIT defaults to five requests including provider retries. RUN_TOKEN_LIMIT bounds estimated token reservations across those requests. The provider's daily token budget is shared across runs. The dashboard shows remaining estimates, which can differ from provider token counts.
- Limits are recorded in the deployment database. Other deployments, standalone scripts, image builds and external provider usage do not appear in these counters. They are usage controls, not a dollar guarantee. Leave billing disabled on the Gemini project and check Modal credits before confirming.

To change limits, update the local .env file and recreate both services. For an immediate pause, set RELAY_MODAL and RELAY_LIVE to 0 and recreate the API and worker. A temporary Modal token needs renewal when it expires.

Follow the [first-run database setup](../README.md#run-locally), then add the required values from `.env.example` to your existing `.env`. Preserve `RELAY_DB_PASSWORD`. Recreate the services with `docker compose up -d --no-build --force-recreate api worker`. The Compose project binds only to 127.0.0.1. Never commit .env. Keep secrets out of prompts, screenshots, reports and repository files.

### Modal

- Configure MODAL_TOKEN_ID and MODAL_TOKEN_SECRET, then set RELAY_MODAL=1. Use a dedicated workspace. Verify credit balance under [Modal pricing](https://modal.com/pricing) and current [sandbox limits](https://modal.com/docs/guide/sandbox-scale).
- Set DAILY_SANDBOX_STARTS to a positive number within that allowance. Default zero rejects cloud work. One cold prepared run may need three starts for setup, baseline, and independent verification. Repairs need more. CLOUD_BATCH_LIMIT defaults to one and applies to each submission.
- Try **Modal · scripted fix** with one prepared task first. Repeating the same revision can use a cached snapshot. A fresh snapshot expires in 23 hours and the harness stops using it after 22.5 hours.
- The default runtime is a Node 24 image with Python 3.12, pytest, uv and pnpm. For private repositories that require installed dependencies, supply RELAY_IMAGE as an authorized Modal image ID with all dependencies preinstalled. Private setup does not fetch packages. The custom image must have an empty /project directory and the same runtime tools.
- Public dependency setup uses an allowlist for the npm and Python package registries. Execution and test sandboxes block outbound network access. The host never receives a request to execute arbitrary shell text.

### Hosted models

Set RELAY_LIVE=1 in addition to the Modal settings. Select an available text model that can follow structured JSON instructions. Supply an API key, model identifier, and positive daily token allowance for each provider you intend to use. Each run stays with its selected provider.

| Provider | Key | Model setting | Daily estimate limit |
| --- | --- | --- | --- |
| OpenAI | OPENAI_API_KEY | OPENAI_MODEL | OPENAI_DAILY_TOKENS |
| Anthropic | ANTHROPIC_API_KEY | ANTHROPIC_MODEL | ANTHROPIC_DAILY_TOKENS |
| Google Gemini | GEMINI_API_KEY | GEMINI_MODEL | GEMINI_DAILY_TOKENS |

The worker reserves estimated request capacity using the UTF-8 prompt size plus an output allowance before each call. Provider-specific RPM and TPM settings cap requests and estimated tokens in fixed UTC minute windows. RUN_TOKEN_LIMIT also limits an individual run. Reservations are intentionally conservative and are not price quotes. These counters are shared by workers on the same database.

The agent asks for one action per turn. It can search repository text, read source, apply one exact replacement, or run the repository checks. A run stops after 20 turns, two repair retries, a deadline, or an exhausted limit. Failed or incomplete runs cannot publish. A partial diff may still be inspected.

### GitHub App

1. Create a GitHub App with the callback `http://127.0.0.1:8787/v1/auth/github/callback`. Keep RELAY_ORIGIN consistent with the browser origin. Install the app only on repositories you choose. See [GitHub App permissions](https://docs.github.com/en/apps/creating-github-apps/registering-a-github-app/choosing-permissions-for-a-github-app).
2. Request Contents read for checkout. For publication, authorize Contents write and Pull requests write where required. The developer must independently have access. The implementation uses a GitHub App user token, without a bot private key.
3. Supply GITHUB_CLIENT_ID and GITHUB_CLIENT_SECRET. Generate a local Fernet encryption key with `python -c "from cryptography.fernet import Fernet; print(Fernet.generate_key().decode())"` in the installed Python environment. Store it as RELAY_KEY. Use the same key for API and worker. Replacing it makes previous encrypted data inaccessible.
4. Select **Settings → Connect GitHub**. A session lasts at most 24 hours or until the GitHub token expires. Runs are scoped to that session. Download work before signing out. The local anonymous workspace is shared by clients on this machine.
5. Choose **New run → Live AI → GitHub repository**. Select an installed repository or enter its URL. Choose a branch or leave it blank for the default. Click **Check repository** and confirm the commit. If the branch moves before submission, check it again.
   - Use **Repository test suite** for projects with supported tests. Public FastAPI projects without tests can use **FastAPI · check two GET routes** instead. This requires a root `main.py` exporting `app`, a frozen uv project with FastAPI and httpx, and a working GET `/`. The second GET must return 200 with the exact JSON object entered in the form. Include that expectation in the task description. A fresh checkout can use three sandbox starts for preparation, baseline and verification.
   - Review the spending allowance, authorize cloud use and click **Start run**. Follow **Activity** and **Terminal**. Inspect **Changes** and download a patch if desired.
   - After verification, select **Review PR**. Confirm the base commit and branch, check the approval box, then choose **Approve and open PR**. This creates a branch and opens an unmerged PR. The link remains available in the run detail during retention. A public repository without write access needs an authorized personal fork. Enter its owner and repository, then finish on GitHub using the comparison link. Private read-only projects support downloads.
6. Use a dedicated test repository to check approval, branch rules, retries and permission revocation before considering real work. This project does not publish or merge automatically.

### Private repositories

Keep PRIVATE_PROVIDERS empty unless the developer is authorized to share source and the provider account is eligible. Enter a comma-separated list of provider IDs such as `openai,anthropic`. The task form also asks for explicit consent per repository and provider. Revoke the grant from Settings. Free and paid service data terms may differ. Review [OpenAI data controls](https://developers.openai.com/api/docs/guides/your-data), [Anthropic retention](https://privacy.claude.com/en/articles/7996866-how-long-do-you-store-my-organization-s-data), and [Google’s terms](https://ai.google.dev/gemini-api/terms).

Keep sensitive repositories out of this portfolio environment pending an independent review. Filtering is best effort. The sandbox receives the filtered checkout, and the chosen provider can receive code snippets, paths, task text, and test output. The API and workers are trusted processes. Anyone with database and key access could read stored data. The harness cannot erase external provider logs or previously published GitHub changes.
