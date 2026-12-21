const { chromium } = require("playwright");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const http = require("node:http");
const path = require("node:path");

(async () => {
  const root = path.resolve(process.argv[2]);
  const files = fs
    .readdirSync(root, { recursive: true })
    .map((f) => f.replaceAll("\\", "/"));
  for (const f of files) {
    assert.match(
      f,
      /^(index\.html|\.nojekyll|THIRD_PARTY\.txt|assets(\/[A-Za-z0-9_.-]+\.(js|css|png|mp4|woff2?))?)$/,
    );
    if (/\.(js|css|html|txt)$/.test(f)) {
      const code = fs.readFileSync(path.join(root, f), "utf8");
      assert.ok(
        !/localhost|127\.0\.0\.1|\/v1\/|api\.github\.com|modal\.com|generativelanguage|gh[pousr]_[a-zA-Z0-9]{20}|github_pat_|AIza[a-zA-Z0-9_-]{35}|BEGIN (RSA )?PRIVATE KEY|sk-[a-zA-Z0-9]{24}|sourceMappingURL|\.env\b/i.test(
          code,
        ),
        f,
      );
    }
  }
  const server = http.createServer((req, res) => {
    const f = req.url.slice("/relay-portfolio/".length) || "index.html";
    if (!files.includes(f) || f === "assets") {
      res.writeHead(404).end();
      return;
    }
    res.setHeader(
      "Content-Type",
      {
        ".html": "text/html",
        ".mp4": "video/mp4",
        ".png": "image/png",
        ".js": "text/javascript",
        ".css": "text/css",
        ".woff2": "font/woff2",
      }[path.extname(f)] || "text/plain",
    );
    res.end(fs.readFileSync(path.join(root, f)));
  });
  if (!process.argv[3])
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const url =
    process.argv[3] ||
    "http://127.0.0.1:" + server.address().port + "/relay-portfolio/";
  const browser = await chromium.launch({
    executablePath: process.env.BROWSER_PATH,
    headless: true,
  });
  try {
    const p = await browser.newPage({ viewport: { width: 1320, height: 920 } });
    const bad = [],
      errors = [],
      types = new Set();
    p.setDefaultTimeout(9000);
    p.on("pageerror", (e) => errors.push(e.message));
    p.on("request", (r) => {
      types.add(r.resourceType());
      if (
        !r.url().startsWith(url) ||
        r.method() !== "GET" ||
        ![
          "document",
          "font",
          "stylesheet",
          "script",
          "image",
          "media",
        ].includes(r.resourceType())
      )
        bad.push(r.url());
    });
    await p.goto(url);
    const button = (name) => p.getByRole("button", { name, exact: true });
    const link = (name) => p.getByRole("link", { name, exact: true });
    const shot = async (name) => {
      await p.evaluate(() => document.fonts.ready);
      if (process.env.SHOTS)
        await p.screenshot({
          path: process.env.SHOTS + "/" + name + ".png",
          fullPage: true,
        });
    };
    await link("Explore a real run").waitFor();
    for (const width of [390, 1320]) {
      await p.setViewportSize({ width, height: 875 });
      await shot("home" + width);
    }
    await p.getByRole("button", { name: /Watch demo/ }).click();
    await p.waitForFunction(
      () => document.querySelector("video").currentTime > 0,
    );
    await button("Close video").click();
    await link("Explore a real run").click();
    await button("Play replay").click();
    await button("Pause").click();
    await button("Next step").click();
    await shot("log");
    await p.getByText(/2.53s/).waitFor();
    await button("Next step").click();
    await p.getByText(/Allowance exhausted/).waitFor();
    await button("Next step").click();
    await p.getByText(/3.92s/).waitFor();
    await button("Next step").click();
    await p.locator(".addition").first().waitFor();
    await shot("approval");
    await p.setViewportSize({ width: 390, height: 844 });
    await shot("smallApproval");
    await button("Next step").click();
    assert.match(
      await link("View on GitHub").getAttribute("href"),
      /pull\/1\/files/,
    );
    await link("Architecture").first().click();
    await p.locator(".flowgrid").waitFor();
    await shot("arch");
    await p.setViewportSize({ width: 1320, height: 920 });
    await link("Benchmarks").click();
    await link("Replay 100 jobs").waitFor();
    await shot("report");
    await link("Replay 100 jobs").click();
    await button("Replay 100 jobs").waitFor();
    assert.equal(await p.locator(".slots button").count(), 100);
    assert.ok(
      await p
        .locator('meta[http-equiv="Content-Security-Policy"]')
        .getAttribute("content")
        .then((s) => s.includes("connect-src 'none'")),
    );
    if (process.env.SHOTS)
      await p.screenshot({
        path: process.env.SHOTS + "/portfolio.png",
        fullPage: true,
      });
    await button("Replay 100 jobs").click();
    await button("Pause").click();
    await p.getByRole("slider").press("End");
    await p
      .getByText("Handle leap years in February", { exact: true })
      .first()
      .click();
    await button("Review patch").click();
    await p.getByText(/400 == 0/).waitFor();
    const [download] = await Promise.all([
      p.waitForEvent("download"),
      p.getByText("Download patch").click(),
    ]);
    assert.match(
      fs.readFileSync(await download.path(), "utf8"),
      /calendar_days/,
    );
    for (const width of [390, 820, 1280]) {
      await p.setViewportSize({ width, height: 860 });
      assert.ok(
        await p.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
        String(width),
      );
    }
    await link("Benchmarks").click();
    await p.getByText("3.17 s", { exact: true }).first().waitFor();
    await p.getByText("Concurrent Modal sandboxes", { exact: true }).waitFor();
    await p.getByText("Python bug repair").waitFor();
    await p.getByText("30/30 under 5s").waitFor();
    await button("No delay").click();
    await p.getByText("10.48 /s").waitFor();
    assert.deepEqual(bad, []);
    assert.deepEqual(errors, []);
    console.log(
      "PASS",
      url,
      "replay, patch download, viewport sizes, benchmarks, asset allowlist, CSP. Request types:",
      [...types],
    );
  } finally {
    await browser.close();
    server.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
