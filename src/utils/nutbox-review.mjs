import { address, transaction, simulate } from "./nutbox-protocol.mjs";
export function parseReview(encoded) {
  if (!/^[a-zA-Z0-9_-]{1,60000}$/.test(encoded)) throw Error();
  const draft = JSON.parse(
    new TextDecoder("utf-8", { fatal: true }).decode(
      Uint8Array.from(
        atob(encoded.replace(/-/g, "+").replace(/_/g, "/")),
        (c) => c.charCodeAt(0),
      ),
    ),
  );
  const { v, chainId, accountId, from, owner, bridge, expires, pools } = draft;
  if (
    v !== 1 ||
    chainId !== 56 ||
    typeof accountId !== "string" ||
    !/^\d+$/.test(accountId) ||
    from !== address(owner) ||
    !Number.isSafeInteger(expires) ||
    expires < Date.now() ||
    expires > Date.now() + 610000 ||
    !Number.isInteger(bridge.port) ||
    bridge.port < 1024 ||
    bridge.port > 65535 ||
    !/^\w{64}$/.test(bridge.nonce) ||
    !Array.isArray(pools) ||
    pools.length > 255
  )
    throw Error();
  address(draft.community);
  address(draft.token);
  transaction(draft, draft.operation, draft.ratios, draft.identity);
  return draft;
}
export async function signReview({
  draft,
  client,
  authorize,
  notify,
  send,
  record,
}) {
  await authorize();
  const { tx } = await simulate(client, draft);
  await authorize();
  if (Date.now() >= draft.expires) throw Error("方案已过期");
  await notify("reserve");
  let called = false;
  try {
    await authorize();
    if (Date.now() >= draft.expires) throw Error("方案已过期");
    called = true;
    const { hash } = await send(
      { ...tx, from: draft.from },
      {
        address: draft.from,
        sponsor: false,
        uiOptions: {
          showWalletUIs: true,
          description: "Nutbox · BSC",
          buttonText: "确认矿池配置",
        },
      },
    );
    record(hash);
    await notify("submitted", hash);
    await client.waitForTransactionReceipt({
      hash,
      confirmations: 3,
      timeout: 90000,
    });
    await notify("complete", hash);
  } catch (e) {
    if (!called || (e?.code === 4001 && !e?.transactionHash))
      await notify("rejected");
    throw e;
  }
}
