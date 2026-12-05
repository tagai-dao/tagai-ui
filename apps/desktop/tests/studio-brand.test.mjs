import assert from "node:assert/strict";
import test from "node:test";
import adapter from "../ci/studio-brand.cjs";
const { brandRenderer } = adapter;

test("brand both languages without renaming translation keys, project formats or CLI identities", () => {
  const source = '({en:{about:"About OhMyGame",identifyAsOhMyGame:"Report OhMyGame as the client"},zh:{about:"关于 OhMyGame"},file:"ohmygame.json",ipc:"ohmygame:language"})';
  const out = brandRenderer("dist/renderer/assets/image-preview-CodnPY6n.js", Buffer.from(source));
  assert.match(out, /About TagClaw/);
  assert.match(out, /关于 TagClaw/);
  assert.match(out, /identifyAsOhMyGame:"Report the embedded editor/);
  assert.match(out, /file:"ohmygame.json",ipc:"ohmygame:language"/);
});
test("only product links change; keep original attribution, service URLs and unreviewed files", () => {
  const links = '["https://ohmygame.ai","https://account.ohmygame.ai/account/billing","https://github.com/WhiteTowerAI/ohmygame/releases","Changes in OhMyGame 1.0"]';
  const out = brandRenderer("settings-page-BBqZb3cI.js", Buffer.from(links));
  assert.deepEqual(JSON.parse(out), ["https://tagai.fun", ...JSON.parse(links).slice(1)]);
  const payload = Buffer.from("OhMyGame");
  assert.equal(brandRenderer("project.json", payload), payload);
});
