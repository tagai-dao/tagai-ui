import { BrowserWindow, dialog, app } from "electron";
import { promisify } from "node:util";
import { execFile } from "node:child_process";
import {
  cp,
  mkdtemp,
  rm,
  writeFile,
  access,
  lstat,
  readFile,
} from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import os from "node:os";
import { caravanFolder } from "../runtime/studio.mjs";
import { applyStudioEdit, studioField } from "../runtime/studio-edit.mjs";

const exec = promisify(execFile);
async function godotBinary(parent) {
  for (const file of [
    "/Applications/Godot.app/Contents/MacOS/Godot",
    path.join(
      app.getPath("home"),
      ".cache/aipro-godot471/Godot.app/Contents/MacOS/Godot",
    ),
  ]) {
    try {
      await access(file, 1);
      return file;
    } catch {}
  }
  const choice = await dialog.showOpenDialog(parent, {
    title: "选择 Godot 4 编辑器",
    properties: ["openFile"],
    filters: [{ name: "Godot", extensions: ["app"] }],
  });
  if (choice.canceled) throw new Error("已取消试玩");
  return path.join(choice.filePaths[0], "Contents/MacOS/Godot");
}
export async function playtest(parent, folder, edit) {
  const field = await studioField(folder);
  const expected = edit?.value ?? field.value;
  let binary;
  if (field.kind === "oak") {
    const choice = await dialog.showMessageBox(parent, {
      type: "question",
      message: "使用本机 Godot 在临时副本中运行此工程的脚本？",
      detail: folder,
      buttons: ["取消", "运行可信工程"],
      defaultId: 0,
      cancelId: 0,
    });
    if (choice.response !== 1) throw new Error("已取消试玩");
    binary = await godotBinary(parent);
  }
  const temp = await mkdtemp(path.join(os.tmpdir(), "tagclaw-playtest-"));
  try {
    const workspace = path.join(temp, "game");
    await cp(folder, workspace, {
      recursive: true,
      filter: async (file) =>
        !(await lstat(file)).isSymbolicLink() &&
        ![".git", ".ohmygame", ".DS_Store"].includes(path.basename(file)),
    });
    if (edit) await applyStudioEdit(workspace, edit);
    if (folder === caravanFolder) {
      const preview = new BrowserWindow({
        width: 740,
        height: 680,
        title: "商队集市 · 试玩",
        webPreferences: {
          sandbox: true,
          nodeIntegration: false,
          contextIsolation: true,
          partition: "studio-" + Date.now(),
        },
      });
      try {
        await preview.loadFile(path.join(workspace, "index.html"));
        const actual = await preview.webContents.executeJavaScript(`(() => {
          const quotes=[];
          for(let i=0;i<${expected.length};i++){quotes.push(Number(document.querySelector("#quote").textContent.match(/\\d+/)[0]));document.querySelector("#next").click();}
          if(document.querySelector("#town").textContent!=="旅途结束") throw Error("未成功结算");
          document.querySelector("#next").click();return quotes;
        })()`);
        if (JSON.stringify(actual) !== JSON.stringify(expected))
          throw new Error("各站报价校验失败");
        return expected.length + " 站实测报价 " + actual.join(" / ") + "；结算与重新开局通过。";
      } catch (e) {
        preview.destroy();
        throw e;
      }
    }
    const check = path.join(temp, "dialogue.gd");
    await cp(
      fileURLToPath(new URL("./studio-oak-playtest.gd", import.meta.url)),
      check,
    );
    const options = {
      timeout: 180000,
      maxBuffer: 16 * 1024 * 1024,
      env: {
        HOME: os.homedir(),
        PATH: process.env.PATH,
        LANG: process.env.LANG,
        XDG_DATA_HOME: path.join(temp, "saves"),
      },
    };
    // Use a unique Godot user directory even on platforms which ignore XDG_DATA_HOME.

    const cfg = path.join(workspace, "project.godot");
    await writeFile(
      cfg,
      (await readFile(cfg, "utf8")).replace(
        /^config\/custom_user_dir_name=.*$/m,
        'config/custom_user_dir_name="' + path.basename(temp) + '"',
      ),
    );
    await exec(
      binary,
      ["--headless", "--path", workspace, "--import"],
      options,
    );
    const { stdout } = await exec(
      binary,
      [
        "--headless",
        "--fixed-fps",
        "60",
        "--path",
        workspace,
        "--script",
        check,
      ],
      options,
    );
    const match = stdout.match(/^TAGCLAW_DIALOGUE=(.*)$/m);
    if (!match || JSON.parse(match[1]) !== expected)
      throw new Error("Godot 对白与草稿不匹配");
    return "Godot 已实测角色走入拦路区域，画面对话框显示：" + expected;
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
}
