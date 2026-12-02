import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { tmpdir } from "node:os";
import { exportStudioProject } from "../runtime/studio.mjs";
import { activate } from "../runtime/studio-plugin/native/index.mjs";

test("Godot import archive carries the matching OhMyGame project plugin and excludes local state", async (t) => {
  const tmp = await mkdtemp(path.join(tmpdir(), "studio-export-"));
  t.after(() => rm(tmp, { recursive: true, force: true }));
  const project = path.join(tmp, "源工程");
  await mkdir(path.join(project, ".godot"), { recursive: true });
  await writeFile(
    path.join(project, "project.godot"),
    'config_version=5\nconfig/name="Pilot"',
  );
  await writeFile(path.join(project, ".env"), "omit");
  await symlink(tmp, path.join(project, "outside"));
  const output = path.join(tmp, "pilot.zip");
  const info = await exportStudioProject(project, output);
  assert.equal(info.name, "Pilot");
  const entries = execFileSync("unzip", ["-Z1", output], {
    encoding: "utf8",
  }).split("\n");
  assert(entries.includes("project.godot"));
  assert(
    entries.includes(
      ".ohmygame/plugins/tagclaw/community/.ohmygame-plugin/plugin.json",
    ),
  );
  assert(
    !entries.some(
      (e) =>
        e.startsWith(".godot") ||
        e.startsWith("outside") ||
        e.startsWith(".env"),
    ),
  );
  await assert.rejects(
    exportStudioProject(project, path.join(project, "again.zip")),
    /工程目录以外/,
  );
});
test("community tool returns an unpublished draft", async () => {
  let tool;
  activate({
    registerTool(name, fn) {
      assert.equal(name, "community_card");
      tool = fn;
    },
  });
  const card = JSON.parse(
    (await tool({ title: "商队", community: "AIPRO", description: "试玩" }))
      .text,
  );
  assert.equal(card.status, "draft");
  assert.equal(card.community, "AIPRO");
});

test("model drafts reject invalid quotes and retain externally modified dialogue", async (t) => {
  const { applyStudioEdit, validateValue } =
    await import("../runtime/studio-edit.mjs");
  assert.deepEqual(validateValue("rates", [3, 8, 12, 15]), [3, 8, 12, 15]);
  assert.throws(() => validateValue("rates", []));
  assert.throws(() => validateValue("rates", [3, 8, -1]));
  assert.throws(() => validateValue("rates", [3, 8, 1.5]));
  const tmp = await mkdtemp(path.join(tmpdir(), "oak-edit-"));
  t.after(() => rm(tmp, { recursive: true, force: true }));
  const dir = path.join(tmp, "data/i18n");
  await mkdir(dir, { recursive: true });
  const key = "Hey! Wait!\nDon't go out!",
    file = path.join(dir, "zh_CN.json");
  await writeFile(file, JSON.stringify({ [key]: "新的原稿", other: "保留" }));
  await assert.rejects(
    applyStudioEdit(tmp, { kind: "oak", original: "旧稿", value: "修改" }),
    /来源已变更/,
  );
  await applyStudioEdit(tmp, {
    kind: "oak",
    original: "新的原稿",
    value: "修改",
  });
  const { readFile } = await import("node:fs/promises");
  assert.deepEqual(JSON.parse(await readFile(file, "utf8")), {
    [key]: "修改",
    other: "保留",
  });
});
