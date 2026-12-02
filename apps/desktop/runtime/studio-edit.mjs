import { readFile, realpath, writeFile } from "node:fs/promises";
import path from "node:path";
import { caravanFolder } from "./studio.mjs";

const oakKey = "Hey! Wait!\nDon't go out!";
async function target(folder, asset) {
  const root = await realpath(folder);
  const file = await realpath(path.join(root, asset));
  if (file !== path.join(root, asset))
    throw new Error("工程文件不可为符号链接");
  return file;
}
export async function studioField(folder) {
  if (folder === caravanFolder) {
    const text = await readFile(await target(folder, "game.js"), "utf8");
    const match = text.match(/^const rates = (\[[\d, ]+\]);$/m);
    if (!match) throw new Error("缺少商队报价");
    return {
      kind: "rates",
      label: "商队各站基础报价",
      value: JSON.parse(match[1]),
    };
  }
  const dict = JSON.parse(
    await readFile(await target(folder, "data/i18n/zh_CN.json"), "utf8"),
  );
  if (typeof dict[oakKey] !== "string")
    throw new Error("当前工程未包含大木博士开场对话");
  return {
    kind: "oak",
    label: "大木博士拦路时的第一句中文对白",
    value: dict[oakKey],
  };
}
export function validateValue(kind, value) {
  if (
    kind === "rates" &&
    Array.isArray(value) &&
    value.length > 0 &&
    value.every((v) => Number.isSafeInteger(v) && v >= 1 && v <= 1000)
  )
    return value;
  if (
    kind === "oak" &&
    typeof value === "string" &&
    value.trim() &&
    value.length <= 240 &&
    !/[\u0000-\u0009\u000b-\u001f]/.test(value)
  )
    return value;
  throw new Error("模型返回的游戏参数无效");
}
export async function applyStudioEdit(workspace, edit) {
  const rates = edit.kind === "rates";
  const file = await target(
    workspace,
    rates ? "game.js" : "data/i18n/zh_CN.json",
  );
  const text = await readFile(file, "utf8");
  const value = validateValue(edit.kind, edit.value);
  let updated;
  if (rates) {
    const before = "const rates = [" + edit.original.join(", ") + "];";
    if (!text.includes(before))
      throw new Error("报价来源已变更，请重新选择工程");
    updated = text.replace(before, "const rates = [" + value.join(", ") + "];");
  } else {
    const dict = JSON.parse(text);
    if (dict[oakKey] !== edit.original)
      throw new Error("对白来源已变更，请重新选择工程");
    dict[oakKey] = value;
    updated = JSON.stringify(dict, null, 2) + "\n";
  }
  await writeFile(file, updated);
}
