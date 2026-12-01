export function creationMetadata(value = {}) {
  const url = (input, required = false) => {
    if (!input && !required) return "";
    if (typeof input !== "string" || input.length > 2048)
      throw new Error("请提供有效的 HTTPS 元数据链接");
    const parsed = new URL(input);
    if (parsed.protocol !== "https:" || parsed.username || parsed.password)
      throw new Error("元数据链接必须使用 HTTPS，且不能含凭证");
    return input;
  };
  const desc = value.desc || "";
  if (typeof desc !== "string" || desc.length > 1024)
    throw new Error("描述最多 1024 字符");
  const tags = value.tags || [];
  if (
    !Array.isArray(tags) ||
    tags.length > 3 ||
    tags.some((tag) => typeof tag !== "string" || tag.length > 64)
  )
    throw new Error("标签最多 3 个，每个最多 64 字符");
  return {
    logoUrl: url(value.logoUrl, true),
    desc,
    tags,
    twitter: url(value.twitter),
    telegram: url(value.telegram),
    docs: url(value.docs),
  };
}

export class Publication {
  constructor(fetcher = fetch) {
    this.fetch = fetcher;
  }
  async publish(order) {
    const receipt = order.receipt,
      plan = order.plan;
    if (
      order.status !== "CONFIRMED" ||
      !order.metadata ||
      receipt?.status !== "CONFIRMED" ||
      receipt.version !== 18 ||
      receipt.token?.toLowerCase() !== plan.predictedToken?.toLowerCase() ||
      receipt.creator?.toLowerCase() !== order.from?.toLowerCase() ||
      receipt.tick !== plan.tick ||
      receipt.hash?.toLowerCase() !== order.txHash?.toLowerCase()
    )
      throw new Error("创建回执与已确认的发行计划不一致，未发布元数据");
    const response = await this.fetch(
      "https://bsc-api.tagai.fun/pump/v18/register",
      {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Chain-Id": "56" },
        signal: AbortSignal.timeout(20000),
        body: JSON.stringify({
          ...order.metadata,
          chainId: 56,
          version: 18,
          binanceWalletOnly: true,
          tick: receipt.tick,
          token: receipt.token,
          createHash: order.txHash,
        }),
      },
    );
    if (!response.ok)
      throw new Error(`元数据发布暂不可用 (${response.status})`);
    const result = await response.json();
    if (
      result.c !== 0 ||
      result.d?.version !== 18 ||
      result.d?.tick !== receipt.tick ||
      result.d?.token?.toLowerCase() !== receipt.token.toLowerCase()
    )
      throw new Error("元数据服务未确认发布；保留原交易哈希以便重试");
    return result.d;
  }
}
