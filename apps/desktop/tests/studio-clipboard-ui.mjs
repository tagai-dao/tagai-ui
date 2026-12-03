// Opt-in macOS test: uses the system pasteboard and a disposable Studio project.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

export async function checkStudioClipboard({ app, editor, fixture }) {
  // Don't overwrite a developer's live clipboard when this test is enabled.
  execFileSync("/usr/bin/swift", [
    "-e",
    `import AppKit
    if NSPasteboard.general.types?.isEmpty == false {
      FileHandle.standardError.write(Data("Use an empty pasteboard for this opt-in test.".utf8))
      exit(1)
    }`,
  ]);
  const prompt = editor.locator(".prompt-box [contenteditable=true]").first();
  const text = "TagClaw clipboard smoke · 中文";
  const copied = text + " copied";
  const folder = path.join(fixture, "clipboard-smoke-folder");
  try {
    await app.evaluate(
      async ({ clipboard }, text) => clipboard.writeText(text),
      text,
    );
    await prompt.click();
    await prompt.press("Meta+v");
    await editor.waitForFunction(
      (text) =>
        document.querySelector(".prompt-box [contenteditable=true]")
          ?.textContent === text,
      text,
    );
    await prompt.press("End");
    await editor.keyboard.insertText(" copied");
    await prompt.press("Meta+a");
    await prompt.press("Meta+c");
    assert.equal(
      await app.evaluate(({ clipboard }) => clipboard.readText()),
      copied,
    );
    // Use the same native pasteboard representation as a folder copied in Finder.
    await mkdir(folder);
    await writeFile(path.join(folder, "note.txt"), "attachment fixture");
    execFileSync("/usr/bin/swift", [
      "-e",
      `
    import AppKit
    let url = NSURL(fileURLWithPath: CommandLine.arguments[1], isDirectory: true)
    let pb = NSPasteboard.general
    pb.clearContents()
    guard pb.writeObjects([url]) else { exit(1) }
  `,
      folder,
    ]);
    const files = await editor.evaluate(async () =>
      (await window.ohMyGameDesktop.clipboard.files()).map(
        (f) => f.relativePath,
      ),
    );
    assert.deepEqual(files, ["clipboard-smoke-folder/note.txt"]);
    await prompt.press("ArrowRight");
    await prompt.press("Meta+v");
    await editor
      .locator('.composer-attachment[title*="clipboard-smoke-folder/note.txt"]')
      .waitFor({ timeout: 10000 });
    assert.ok(
      !(await editor.locator("body").innerText()).includes(
        "clipboard.availableFormats",
      ),
    );
  } finally {
    execFileSync("/usr/bin/swift", [
      "-e",
      `import AppKit
      let board = NSPasteboard.general
      let file = board.string(forType: .fileURL).flatMap { URL(string: $0)?.path }
      if file == CommandLine.arguments[1] || [CommandLine.arguments[2], CommandLine.arguments[3]].contains(board.string(forType: .string) ?? "") { board.clearContents() }`,
      folder,
      text,
      copied,
    ]);
  }
}
