import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { walletInstaller, walletPackage } from "../runtime/wallet-install.mjs";

test("wallet setup installs only the pinned official component in the app directory; concurrent clicks share one install and failures can retry", async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "tagclaw-install-"));
  try {
    const node = path.join(root, "bin/node"),
      npm = path.join(root, "lib/node_modules/npm");
    fs.mkdirSync(path.join(npm, "bin"), { recursive: true });
    fs.writeFileSync(
      path.join(npm, "package.json"),
      JSON.stringify({ name: "npm" }),
    );
    fs.writeFileSync(path.join(npm, "bin/npm-cli.js"), "");
    const directory = path.join(root, "app-wallet");
    let calls = 0,
      fail = true;
    const install = walletInstaller(directory, {
      discover: async ({ nodeOnly }) => {
        assert.equal(nodeOnly, true);
        return { executable: node };
      },
      env: { NODE_OPTIONS: "untrusted", PATH: "" },
      run: async (file, args, options) => {
        calls++;
        assert.equal(file, node);
        assert.equal(args.includes("-g"), false);
        assert.equal(args[args.indexOf("--prefix") + 1], directory);
        assert.equal(args.at(-1), walletPackage);
        assert.ok(args.includes("--ignore-scripts"));
        assert.ok(args.includes("--registry=https://registry.npmjs.org"));
        assert.equal(options.env.NODE_OPTIONS, undefined);
        await new Promise((resolve) => setTimeout(resolve, 5));
        if (fail) throw new Error("offline");
        const pkg = path.join(
          directory,
          "node_modules/@binance/agentic-wallet",
        );
        fs.mkdirSync(pkg, { recursive: true });
        fs.mkdirSync(path.join(directory, "node_modules/.bin"), {
          recursive: true,
        });
        fs.writeFileSync(
          path.join(pkg, "package.json"),
          JSON.stringify({
            name: "@binance/agentic-wallet",
            version: "1.12.1",
            bin: { baw: "cli.js" },
          }),
        );
        fs.writeFileSync(path.join(pkg, "cli.js"), "");
        fs.symlinkSync(
          path.join(pkg, "cli.js"),
          path.join(directory, "node_modules/.bin/baw"),
        );
        return {};
      },
    });
    const first = install();
    assert.equal(first, install());
    await assert.rejects(first, /offline/);
    fail = false;
    assert.deepEqual(await install(), { installed: true, version: "1.12.1" });
    assert.equal(calls, 2);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
