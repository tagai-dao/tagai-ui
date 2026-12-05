// Presentation-only adapter for the checksum-pinned renderer. Never run a
// replacement over the DOM, user content, daemon, preload or plugin manifests.
const ts = require("typescript");
const { readFileSync } = require("node:fs");
const path = require("node:path");
const icon = "data:image/svg+xml;base64," + readFileSync(path.join(__dirname, "../resources/icon.svg")).toString("base64");
const chunks = {
  locales: "image-preview-CodnPY6n.js", sidebar: "app-sidebar-Crqx8YxI.js",
  menu: "command-menu-BnWWO-FF.js", settings: "settings-page-BBqZb3cI.js",
  main: "main-2cP2KjMx.js", games: "games-lEqAoTg5.js", alerts: "agent-notifications-DyPzvdNu.js",
};
const productLinks = new Map([
  ["https://ohmygame.ai", "https://tagai.fun"],
  ["https://github.com/WhiteTowerAI/ohmygame", "https://github.com/tagai-dao/tagai-ui"],
  ["https://github.com/WhiteTowerAI/ohmygame/issues", "https://github.com/tagai-dao/tagai-ui/issues"],
  ["ohmygame.ai", "tagai.fun"], [" · ohmygame.ai", " · tagai.fun"],
]);

function localized(key, text) {
  const zh = /[\u3400-\u9fff]/u.test(text);
  // These features still use the original provider/protocol. Don't attribute
  // a billing plan, third-party plugin or wire-level client ID to TagClaw.
  if (key === "identifyAsOhMyGame") return zh ? "报告内置编辑器的客户端标识" : "Report the embedded editor’s client ID";
  if (key === "identifyAsOhMyGameHint") return zh ? "使用内置编辑器的兼容标识；已打开的对话从下一条消息起生效。" : "Use the embedded editor’s compatibility ID. Open conversations pick it up from the next message.";
  if (key === "ohMyGameAccount") return zh ? "服务商账户" : "Provider account";
  if (key === "signedOutHint") return zh ? "登录 TagAI 主账号后即可发布游戏。" : "Sign in to TagAI to publish games.";
  if (text.includes("OhMyGame Cloud")) return zh ? "在服务商网站管理云服务套餐、用量和付款信息。" : "Manage your cloud plan, usage and billing on the provider’s website.";
  if (key === "publishToCommunity") return zh ? "发布到 TagAI 社区" : "Publish to the TagAI community";
  if (key === "mainHint") return zh ? "默认使用内置的插件索引。" : "Uses the bundled plugin index by default.";
  if (key === "mirror") return zh ? "内置镜像" : "Bundled mirror";
  if (key === "officialPublisher") return text.replace("OhMyGame 的官方插件", "内置编辑器的官方插件").replace("OhMyGame's own plugins", "the embedded editor's official plugins");
  return text.replaceAll("OhMyGame", "TagClaw");
}

function brandRenderer(entry, bytes) {
  const name = path.basename(entry);
  if (!Object.values(chunks).includes(name)) return bytes;
  const source = bytes.toString();
  const tree = ts.createSourceFile(name, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
  const edits = [];
  function replace(node, code) { edits.push([node.getStart(tree), node.end, code]); }
  function visit(node) {
    if (name === chunks.sidebar && ts.isFunctionDeclaration(node) && node.name?.text === "Ft" &&
        node.body?.getText(tree).includes("M94.436 59C")) {
      // The same self-contained SVG is used in settings and exported usage cards.
      replace(node.body, '{return (0,M.jsx)("image",{width:280,height:280,href:' + JSON.stringify(icon) + '})}');
      return;
    }
    if (ts.isStringLiteralLike(node)) {
      const text = node.text;
      let next;
      if (name === chunks.locales && ts.isPropertyAssignment(node.parent) && node.parent.initializer === node && text.includes("OhMyGame"))
        next = localized(node.parent.name.getText(tree), text);
      else if (text === "OhMyGame") next = "TagClaw";
      else if ((name === chunks.main || name === chunks.menu) && text.startsWith("data:image/svg+xml,") && text.includes("ohmygame-mark-cutouts")) next = icon;
      else if (name === chunks.games && text.startsWith("M94.436 59C") && text.endsWith("59H94.436Z"))
        next = "M54 62H211V99H153V216H112V99H54Z M204 194a11 11 0 1 0 0.1 0Z";
      else if (name === chunks.settings) {
        // Only product links. Leave licence credits, release history and real
        // network/provider URLs untouched.
        next = productLinks.get(text);
      }
      if (next !== undefined) replace(node, JSON.stringify(next));
    } else if (name === chunks.settings && ts.isTemplateHead(node) && ["OhMyGame ", "ohmygame-usage-"].includes(node.text)) {
      replace(node, node.getText(tree).replace("OhMyGame ", "TagClaw ").replace("ohmygame-usage-", "tagclaw-usage-"));
    }
    ts.forEachChild(node, visit);
  }
  visit(tree);
  if (!edits.length) throw Error("Review TagClaw branding for embedded chunk: " + name);
  let result = source;
  for (const [start, end, value] of edits.reverse()) result = result.slice(0,start) + value + result.slice(end);
  return result;
}
module.exports = { brandRenderer };
