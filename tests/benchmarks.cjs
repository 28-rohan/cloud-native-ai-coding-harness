// Read-only dashboard test. Run with Playwright and a running Relay server.
const { chromium } = require("playwright");
const assert = require("node:assert/strict");
const fs = require("node:fs");
(async () => {
  const b = await chromium.launch({
    executablePath: process.env.BROWSER_PATH,
    headless: true,
  });
  try {
    const p = await b.newPage({ viewport: { width: 1360, height: 940 } });
    p.setDefaultTimeout(7000);
    const errors = [];
    p.on("pageerror", (e) => errors.push(e.message));
    await p.goto(
      (process.env.RELAY_TEST_URL || "http://127.0.0.1:8787/") + "#benchmarks",
    );
    const text = (s) => p.getByText(s, { exact: true }).first().waitFor();
    for (const s of [
      "100 / 100",
      "11.18 /s",
      "3.17 s",
      "3.41 s",
      "Concurrent Modal sandboxes",
      "6.11 s",
      "30/30 under 5s",
      "Peak 100 jobs · 6 test processes",
    ])
      await text(s);
    if (process.env.CHART_SHOTS)
      await p.screenshot({
        path: process.env.CHART_SHOTS + "/charts.png",
        fullPage: true,
      });
    await p.getByRole("button", { name: "No delay" }).click();
    await text("Peak 87 jobs · 6 test processes");
    await text("10.48 /s");
    await text("9.30 s");
    const slider = p.getByRole("slider");
    await slider.press("Home");
    await text("0.00 s · 0 jobs · 0 test processes");
    await p.getByText("Startup breakdown").click();
    await text("Creation");
    const [download] = await Promise.all([
      p.waitForEvent("download"),
      p.getByText("Export JSON").click(),
    ]);
    const report = JSON.parse(fs.readFileSync(await download.path(), "utf8"));
    assert.equal(report.standard.runs.length, 100);
    assert.equal(report.noDelay.peak_worker_overlap, 87);
    assert.equal(report.modal.median_cached_s, 3.1696);
    assert.equal(report.ramp.batches.at(-1).peak_ready, 100);
    assert.equal(report.evaluation.runs.length, 20);
    assert.equal(report.modal.p95_cached_s, 3.4136);
    for (const width of [1100, 820, 390, 360]) {
      await p.setViewportSize({ width, height: 830 });
      assert.ok(
        await p.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
        String(width),
      );
      if (width === 390 && process.env.CHART_SHOTS)
        await p.screenshot({
          path: process.env.CHART_SHOTS + "/charts-mobile.png",
          fullPage: true,
        });
    }
    await p.getByRole("button", { name: "Runs", exact: true }).click();
    await text("Agent runs");
    await p.goBack();
    await p.getByRole("heading", { name: /Recorded trials/ }).waitFor();
    assert.deepEqual(errors, []);
    console.log(
      "Passed: recorded metrics, interactive charts, breakdown, export, responsive layout and history.",
    );
  } finally {
    await b.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
