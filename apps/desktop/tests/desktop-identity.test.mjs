import test from "node:test";
import assert from "node:assert/strict";
import { Wallet } from "ethers";
import {
  DesktopIdentity,
  domain,
  types,
} from "../runtime/desktop-identity.mjs";
const w = Wallet.createRandom(),
  address = w.address.toLowerCase();
const session = {
  account: { id: "12", name: "pilot" },
  token: "e".repeat(64),
  expiresAt: Date.now() + 360000,
};
function fixture() {
  let signature,
    signed = 0;
  const wallet = {
    settings: async () => ({
      devMode: { enabled: true, expiresAt: Date.now() + 3600000 },
    }),
    status: async () => ({ status: "CONNECTED" }),
    address: async () => [{ binanceChainId: 56, address }],
    async call(args) {
      assert.equal(args[0], "sign-message");
      if (args[1] === "preview") {
        const msg = JSON.parse(args[args.indexOf("--message") + 1]);
        const t = JSON.parse(msg.params[1]);
        assert.deepEqual(t.domain, domain);
        signature = await w.signTypedData(domain, types, t.message);
        return {
          requestId: "only-login",
          parsedMessage: { messageType: "SignTypedData" },
        };
      }
      assert.equal(args[3], "only-login");
      signed++;
      return {
        signature: signature.slice(2, -2),
        signatureRecovery: signature.endsWith("1b") ? "00" : "01",
      };
    },
  };
  const send = async (path, options) => {
    if (path === "/me") return session.account;
    if (path === "/wallet/challenge")
      return {
        purpose: options.json.purpose,
        account: "",
        wallet: address,
        nonce: "0x" + "b".repeat(64),
        expires: Math.floor(Date.now() / 1000) + 120,
      };
    if (path === "/wallet/verify") {
      assert.match(options.json.signature, /^0x[0-9a-f]{130}$/);
      return session;
    }
    throw Error("unexpected endpoint");
  };
  return {
    identity: new DesktopIdentity(wallet, () => {}, send),
    signed: () => signed,
  };
}
test("wallet login uses an identity-only signature, never grants trading; grant tied to account and wallet", async () => {
  const { identity: i, signed } = fixture();
  await assert.rejects(i.requireTrade(address), /登录/);
  const { previewId } = await i.authenticate("login", null, address);
  assert.equal(signed(), 0);
  await i.confirm(previewId);
  assert.equal(signed(), 1);
  assert.deepEqual(i.state(), {
    account: session.account,
    tradingWallet: null,
  });
  await assert.rejects(i.requireTrade(address), /单独授权/);
  await i.allowTrade(address);
  await i.requireTrade(address);
  await assert.rejects(
    i.requireTrade(Wallet.createRandom().address),
    /单独授权/,
  );
  i.replace({ ...session, account: { id: "15" } });
  assert.equal(i.state().tradingWallet, null);
  i.replace(null);
  await assert.rejects(i.requireTrade(address), /登录/);
});
test("a different wallet than the confirmed signer is rejected before preview", async () => {
  const { identity: i, signed } = fixture();
  await assert.rejects(
    i.authenticate("login", null, Wallet.createRandom().address.toLowerCase()),
    /切换/,
  );
  assert.equal(signed(), 0);
});
test("login recognizes valid wallet expiry formats and rejects expired or ambiguous signing settings", async () => {
  const { identity, signed } = fixture();
  const seconds = Math.floor(Date.now() / 1000) + 600;
  for (const expiresAt of [
    seconds,
    String(seconds),
    seconds * 1000,
    new Date(seconds * 1000).toISOString(),
  ]) {
    identity.wallet.settings = async () => ({
      devMode: { enabled: true, expiresAt },
    });
    const { previewId } = await identity.authenticate("login", null, address);
    identity.wallet.settings = async () => ({
      devMode: { enabled: false, expiresAt },
    });
    await assert.rejects(identity.confirm(previewId), /Developer Mode/);
  }
  for (const expiresAt of [
    undefined,
    null,
    "",
    0,
    true,
    "invalid",
    new Date(Date.now() - 5000).toISOString(),
  ]) {
    identity.wallet.settings = async () => ({
      devMode: { enabled: true, expiresAt },
    });
    await assert.rejects(
      identity.authenticate("login", null, address),
      /Developer Mode/,
    );
  }
  assert.equal(signed(), 0);
});
