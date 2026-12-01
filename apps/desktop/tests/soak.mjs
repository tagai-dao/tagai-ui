import { createRequire } from "node:module";
import { mkdtempSync, appendFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
const require = createRequire(import.meta.url),
  { _electron } = require("playwright");
const directory = mkdtempSync(path.join(tmpdir(), "tagclaw-soak-")),
  seconds = Number(process.env.SOAK_SECONDS || 86400);
if (!Number.isFinite(seconds) || seconds < 1)
  throw new Error("Invalid SOAK_SECONDS");
const file = path.join(directory, "samples.jsonl"),
  start = Date.now();
const application = await _electron.launch({
  executablePath: process.env.TAGCLAW_EXECUTABLE || require("electron"),
  args: [".", `--user-data-dir=${directory}`],
  env: { ...process.env, ELECTRON_RUN_AS_NODE: "" },
});
let samples = 0,
  previous = start,
  maxMemory = 0,
  sleepGaps = 0;
let stopping = false;
process.on("SIGTERM", () => {
  stopping = true;
});
process.on("SIGINT", () => {
  stopping = true;
});
try {
  const page = await application.firstWindow();
  await page.waitForSelector("h1");
  await application.evaluate(({ powerSaveBlocker }) =>
    powerSaveBlocker.start("prevent-app-suspension"),
  );
  await page.evaluate(async () => {
    await window.tagclaw.invoke("task.create", {
      tick: "AIPRO",
      direction: "above",
      threshold: 1e30,
      minutes: 1,
      expiresHours: 48,
      mode: "notify",
    });
    await window.tagclaw.invoke("task.create", {
      tick: "AIPRO",
      direction: "above",
      threshold: 1e30,
      minutes: 1,
      expiresHours: 48,
      mode: "paper",
      paperUsd: 100,
    });
  });
  console.log(
    JSON.stringify({
      status: "running",
      seconds,
      directory,
      pid: application.process().pid,
    }),
  );
  do {
    const now = Date.now(),
      gap = now - previous;
    previous = now;
    if (gap > 120000) sleepGaps++;
    const metrics = await application.evaluate(({ app }) =>
      app
        .getAppMetrics()
        .map((row) => ({ type: row.type, memory: row.memory.workingSetSize })),
    );
    const memory = metrics.reduce((sum, row) => sum + row.memory, 0);
    maxMemory = Math.max(maxMemory, memory);
    const state = await page.evaluate(() => window.tagclaw.invoke("bootstrap"));
    const sample = {
      at: now,
      elapsed: now - start,
      gap,
      memoryKiB: memory,
      metrics,
      tasks: state.tasks.length,
    };
    appendFileSync(file, JSON.stringify(sample) + "\n");
    samples++;
    if (memory > 1024 * 1024) throw new Error("Memory exceeded 1 GiB");
    if (Date.now() - start >= seconds * 1000) break;
    await page.waitForTimeout(
      Math.min(60000, seconds * 1000 - (Date.now() - start)),
    );
  } while (!stopping && Date.now() - start < seconds * 1000);
  console.log(
    JSON.stringify({
      status: stopping ? "interrupted" : "completed",
      samples,
      maxMemoryKiB: maxMemory,
      sleepGaps,
      elapsed: Date.now() - start,
      file,
    }),
  );
} finally {
  await application.close();
}
