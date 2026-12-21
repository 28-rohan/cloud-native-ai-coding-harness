// Run against localhost:8787 with Playwright installed. Only GET /v1/config reaches Relay.
const { chromium } = require("playwright");
const assert = require("node:assert/strict");
(async () => {
  const b = await chromium.launch({
    executablePath: process.env.BROWSER_PATH,
    headless: true,
  });
  try {
    const page = await b.newPage({ viewport: { width: 1280, height: 900 } });
    page.setDefaultTimeout(6000);
    const repo = "sample/blog",
      url = "https://github.com/sample/blog/pull/2";
    let run,
      publication,
      approved = false;
    await page.route("**/v1/**", async (route) => {
      const req = route.request(),
        path = new URL(req.url()).pathname.slice(4);
      const json = (value) => route.fulfill({ json: value });
      if (path === "config") {
        const config = await (await route.fetch()).json();
        assert.ok(config.private_providers);
        return json({
          ...config,
          user: "tester",
          providers: [{ id: "gemini", model: "fixture", enabled: true }],
          budget: {
            ...config.budget,
            providers: { gemini: { used: 0, limit: 30000, left: 30000 } },
            tasks: { used: 0, left: 1, limit: 1 },
            starts: { used: 0, left: 3, limit: 3 },
          },
        });
      }
      if (path === "repositories")
        return json([{ repo, installed: true, private: false }]);
      if (path === "repositories/resolve")
        return json({
          repo,
          ref: "main",
          rev: "abcd",
          write: true,
          private: false,
        });
      if (path === "runs") return json(run ? [run] : []);
      if (path === "batches") {
        const t = req.postDataJSON().tasks[0];
        assert.equal(t.repo, repo);
        assert.equal(t.revision, "abcd");
        assert.equal(t.route.path, "/health");
        run = {
          ...t,
          id: "testid",
          rev: "abcd",
          lang: "Python",
          tests: "Passed",
          tokens: 10,
          state: "ready_for_review",
          accepted: 1,
          ended: 3,
          has_patch: true,
          seq: 2,
        };
        return json({ id: run.id });
      }
      if (path === "runs/testid")
        return json({
          ...run,
          publication,
          sha256: "hash",
          patch: "--- a/main.py\n+++ b/main.py\n+def health(): pass",
        });
      if (path === "runs/testid/events")
        return route.fulfill({
          contentType: "text/event-stream",
          body: "event: done\ndata: {}\n\n",
        });
      if (path === "runs/testid/approvals") {
        assert.equal(req.postDataJSON().sha256, "hash");
        approved = true;
        return json({ id: "approved" });
      }
      if (path === "approvals/approved/publish") {
        assert.ok(approved);
        publication = { state: "opened", url };
        return json(publication);
      }
      return route.abort();
    });
    const btn = (name) => page.getByRole("button", { name, exact: true });
    await page.goto(process.env.RELAY_TEST_URL || "http://127.0.0.1:8787/");
    await btn("New run").click();
    const selects = page.locator("dialog select");
    await selects.nth(0).selectOption("live");
    await selects.nth(1).selectOption("github");
    await selects.nth(2).selectOption(repo);
    await btn("Check repository").click();
    await page.getByLabel("Verification").selectOption("route");
    await page.locator("textarea").fill("Add a health endpoint");
    assert.equal(await btn("Start run").isEnabled(), false);
    await page.getByText("Use cloud credits for this submission").click();
    await btn("Start run").click();
    await btn("View diff").click();
    await page.getByText("+def health(): pass").waitFor();
    await btn("Review PR").click();
    assert.equal(await btn("Approve and open PR").isEnabled(), false);
    assert.equal(approved, false);
    await page.locator("dialog input[type=checkbox]").check();
    await btn("Approve and open PR").click();
    await page.locator("dialog a").waitFor();
    await page.reload();
    assert.equal(
      await page
        .getByRole("link", { name: "View pull request" })
        .getAttribute("href"),
      url,
    );
    console.log(
      "PASS: repository, pinned task, spend guard, diff, approval, PR link after reload",
    );
  } finally {
    await b.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
