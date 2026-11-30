import { test } from "node:test";
import assert from "node:assert/strict";
import { Publication, creationMetadata } from "../runtime/publication.mjs";
import { Store } from "../runtime/store.mjs";
import { Orders } from "../runtime/orders.mjs";
const from = "0x" + "11".repeat(20),
  token = "0x" + "22".repeat(20),
  hash = "0x" + "aa".repeat(32);
const fixture = () => ({
  id: "create",
  status: "BROADCASTED",
  from,
  txHash: hash,
  intent: { operation: "create" },
  plan: { predictedToken: token, tick: "MYTOKEN" },
  metadata: creationMetadata({
    logoUrl: "https://example.com/logo.png",
    desc: "My token",
  }),
});
const receipt = () => ({
  status: "CONFIRMED",
  version: 18,
  token,
  creator: from,
  tick: "MYTOKEN",
  hash,
});
test("confirmed creation publishes only the verified token and original transaction hash", async () => {
  let sent;
  const publication = new Publication(async (url, options) => {
    sent = { url, options, body: JSON.parse(options.body) };
    return {
      ok: true,
      json: async () => ({ c: 0, d: { token, version: 18, tick: "MYTOKEN" } }),
    };
  });
  const row = { ...fixture(), status: "CONFIRMED", receipt: receipt() };
  await publication.publish(row);
  assert.equal(sent.url, "https://bsc-api.tagai.fun/pump/v18/register");
  assert.equal(sent.body.token, token);
  assert.equal(sent.body.createHash, hash);
  assert.equal(sent.body.logoUrl, row.metadata.logoUrl);
  await assert.rejects(
    publication.publish({ ...row, receipt: { ...receipt(), creator: token } }),
    /不一致/,
  );
});
test("metadata outage preserves confirmed deployment and retries publication without signing again", async () => {
  const store = new Store(":memory:");
  store.put("order", fixture());
  let calls = 0,
    available = false;
  const publication = new Publication(async () => {
    calls++;
    return {
      ok: available,
      status: 503,
      json: async () => ({ c: 0, d: { token, version: 18, tick: "MYTOKEN" } }),
    };
  });
  const orders = new Orders(
    store,
    { execute: () => assert.fail("do not redeploy") },
    async (command) => {
      assert.equal(command, "receipt");
      return receipt();
    },
    () => {},
    publication,
  );
  await orders.pollReceipts();
  let row = store.get("order", "create");
  assert.equal(row.status, "CONFIRMED");
  assert.equal(row.metadataStatus, "PENDING");
  assert.equal(row.txHash, hash);
  available = true;
  await orders.publishMetadata("create");
  row = store.get("order", "create");
  assert.equal(row.metadataStatus, "PUBLISHED");
  assert.equal(calls, 2);
  await orders.reconcile("create");
  assert.equal(calls, 2);
  store.close();
});
test("concurrent publication requests share one operation and cannot duplicate writes", async () => {
  const store = new Store(":memory:");
  store.put("order", {
    ...fixture(),
    status: "CONFIRMED",
    receipt: receipt(),
    metadataStatus: "PENDING",
  });
  let calls = 0,
    resolve;
  const orders = new Orders(
    store,
    {},
    () => {},
    () => {},
    {
      publish: () => {
        calls++;
        return new Promise((r) => (resolve = r));
      },
    },
  );
  const first = orders.publishMetadata("create"),
    second = orders.publishMetadata("create");
  resolve({ token });
  await Promise.all([first, second]);
  assert.equal(calls, 1);
  store.close();
});
test("incomplete creation metadata is rejected before opening the wallet", async () => {
  const store = new Store(":memory:"),
    orders = new Orders(
      store,
      { status: () => assert.fail("metadata must be checked first") },
      () => assert.fail(),
    );
  await assert.rejects(
    orders.preview({ operation: "create", input: {} }),
    /HTTPS/,
  );
  assert.throws(
    () => creationMetadata({ logoUrl: "file:///private/path" }),
    /HTTPS/,
  );
  store.close();
});
