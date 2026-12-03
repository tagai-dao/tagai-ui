// Shared between the Vue preview and the native confirmation. Pure display:
// never change a plan, wallet request or its calldata based on this summary.
const addr = /^0x[0-9a-f]{40}$/i;
const integer = /^\d{1,78}$/;
const native = { decimals: 18, symbol: "BNB" };
export function humanUnits(raw, asset) {
  if (typeof raw !== "string" || !integer.test(raw)) return "未提供";
  if (!asset) return raw + "（原始单位）";
  const n = asset.decimals;
  if (!Number.isInteger(n) || n < 0 || n > 255) return raw + "（原始单位）";
  const digits = BigInt(raw)
    .toString()
    .padStart(n + 1, "0");
  const frac = n ? digits.slice(-n).replace(/0+$/, "") : "";
  return (
    (n ? digits.slice(0, -n) : digits) +
    (frac ? "." + frac : "") +
    " " +
    asset.symbol
  );
}
const erc20Steps = new Set([
  "approve-agent-wrapper",
  "reset-agent-wrapper-allowance",
  "approve-pool",
  "reset-pool-allowance",
  "approve-index-router",
  "reset-index-allowance",
]);
export function transactionReview(order) {
  const plan = order.plan ?? {},
    payload = order.payload ?? {},
    tx = payload.transaction ?? {},
    q = payload.review?.quote;
  const token = plan.tradeUnits?.token,
    side = plan.tradeUnits?.side;
  const valid =
    addr.test(plan.token) &&
    token?.address?.toLowerCase() === plan.token.toLowerCase() &&
    ["buy", "sell"].includes(side);
  const asset = valid
    ? {
        decimals: token.decimals,
        symbol: /^[a-z0-9._-]{1,24}$/i.test(token.symbol ?? "")
          ? token.symbol + " (ERC20)"
          : "ERC20",
      }
    : null;
  const fields = [["网络", "BNB Chain · 56"]];
  if (addr.test(plan.token)) fields.push(["资产合约", plan.token]);
  const approval =
    erc20Steps.has(plan.action) || plan.action === "approve-erc1155-pool";
  const dependency = approval || payload.rebuildAfterConfirmation === true;
  if (dependency) {
    fields.push(["本笔效果", "仅完成前置步骤，不会执行后续交易"]);
    const encoded =
      /^0x(095ea7b3|a22cb465)0{24}([0-9a-f]{40})([0-9a-f]{64})$/i.exec(
        tx.data ?? "",
      );
    if (encoded && approval) {
      const [selector, spender, word] = encoded.slice(1);
      const qty = BigInt("0x" + word);
      if (
        erc20Steps.has(plan.action) &&
        selector.toLowerCase() === "095ea7b3"
      ) {
        fields.push(
          ["被授权地址", "0x" + spender],
          [
            "授权额度",
            qty === 0n
              ? "0（撤销额度）"
              : qty === (1n << 256n) - 1n
                ? "无限额度"
                : humanUnits(
                    qty.toString(),
                    valid && tx.to?.toLowerCase() === plan.token.toLowerCase()
                      ? asset
                      : null,
                  ),
          ],
        );
      } else if (
        plan.action === "approve-erc1155-pool" &&
        selector.toLowerCase() === "a22cb465" &&
        qty <= 1n
      )
        fields.push(
          ["被授权地址", "0x" + spender],
          ["权限范围", qty === 1n ? "该系列的所有代币 ID" : "撤销整个系列授权"],
        );
    }
  } else if (q) {
    const a = valid && side === "buy" ? native : asset,
      b = valid && side === "sell" ? native : asset;
    if (q.amountIn != null)
      fields.push(["支付数量", humanUnits(q.amountIn, a)]);
    if (q.expectedOut != null)
      fields.push(["预计获得", humanUnits(q.expectedOut, b)]);
    if (q.minimumOut != null)
      fields.push(["最低获得", humanUnits(q.minimumOut, b)]);
    if (Number.isInteger(q.slippageBps))
      fields.push(["滑点上限", q.slippageBps / 100 + "%"]);
    if (q.transferTaxesIncluded === false)
      fields.push(["报价范围", "报价未计转账税，请核对钱包模拟"]);
  }
  fields.push(["链上附带金额", humanUnits(tx.value, native)]);
  if (addr.test(order.from)) fields.push(["发送钱包", order.from]);
  if (addr.test(tx.to)) fields.push(["目标合约", tx.to]);
  if (Number.isSafeInteger(plan.blockNumber))
    fields.push(["报价区块", String(plan.blockNumber)]);
  if (Number.isSafeInteger(plan.expiresAt))
    fields.push([
      "报价有效期",
      new Date(plan.expiresAt * 1000).toLocaleString(),
    ]);
  return fields;
}
