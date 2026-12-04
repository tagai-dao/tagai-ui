import { randomUUID, createHash } from "node:crypto";
import { walletPayload } from "../vendor/tagclaw/scripts/lib/wallet-payload.mjs";
import { bscAddress } from "./wallet.mjs";
import { creationMetadata, Publication } from "./publication.mjs";

const unresolved = new Set([
  "EXECUTING",
  "UNKNOWN",
  "PENDING_CONFIRMATION",
  "BROADCASTED",
]);
function requireWalletReady(check) {
  if (check?.canPreview === true) return;
  const remedy = {
    WALLET_NOT_CONNECTED: "请先连接 Binance Agentic Wallet。",
    SENDER_MISMATCH: "当前钱包地址与交易发送人不一致；请核对后重新预览。",
    SESSION_EXPIRED_OR_UNKNOWN:
      "钱包会话已过期或有效期未知，请在 Binance App 核对。",
    DEVELOPER_MODE_DISABLED:
      "Developer Mode 未启用，请到 Binance App 查看签名设置。",
    DEVELOPER_MODE_EXPIRED_OR_UNKNOWN:
      "Developer Mode 有效期已过或未知，请在 Binance App 核对。",
    DEVELOPER_QUOTA_UNAVAILABLE: "钱包美元额度不足或无法读取；请检查剩余额度。",
    DEVELOPER_BALANCE_CAP_EXCEEDED:
      "已超过 Binance Developer Mode 的余额上限。",
    WALLET_LOCKED_OR_UNKNOWN:
      "钱包有待核实的操作；请先查看交易记录或 Binance App 的确认请求。",
    AGENT_ID_REQUIRED: "此交易需要已领取的 Binance Agent ID。",
    AGENT_ID_UNKNOWN: "暂时无法确认 Agent ID 状态，请稍后重试，不要重复申请。",
    BAW_UPDATE_REQUIRED: "请更新官方 Binance Agentic Wallet CLI。",
  };
  const reasons = [
    ...new Set(
      (Array.isArray(check?.issues) ? check.issues : [])
        .map((x) => x?.code)
        .filter((c) => typeof c === "string" && /^[A-Z_]{1,64}$/.test(c)),
    ),
  ];
  throw Error(
    "钱包尚未就绪：" +
      (reasons
        .map(
          (c) =>
            (remedy[c] || "无法完成此项检查，请稍后重试。") + " [" + c + "]",
        )
        .join(" ") || "未获得有效的预检结果。"),
  );
}
export class Orders {
  constructor(
    store,
    wallet,
    prepare,
    emit = () => {},
    publication = new Publication(),
  ) {
    Object.assign(this, { store, wallet, prepare, emit });
    this.busy = false;
    this.publication = publication;
    this.publishing = new Map();
    this.previewRevision = 0;
  }
  async identity(options) {
    const status = await this.wallet.status(options);
    if (status.status !== "CONNECTED")
      throw new Error("请先连接 Binance Agentic Wallet");
    const address = bscAddress(await this.wallet.address(options));
    await this.authorizeTrade?.(address);
    return address;
  }
  invalidatePreviews(reason) {
    this.previewRevision++;
    for (const row of this.store.list("order")) {
      if (row.status !== "PREVIEW") continue;
      this.store.put("order", { ...row, status: "INVALIDATED", error: reason });
    }
    this.emit({ type: "order" });
  }
  async preview(intent, options = {}) {
    this.expirePreviews();
    if (this.busy) throw new Error("已有钱包操作正在进行");
    this.busy = true;
    const revision = this.previewRevision;
    try {
      if (
        (intent.operation || "trade") === "trade" &&
        !/^0x[0-9a-f]{40}$/i.test(intent.input?.token || "")
      )
        throw new Error("交易前必须确认完整代币合约地址，不能仅凭名称下单");
      const metadata =
        intent.operation === "create"
          ? creationMetadata(intent.metadata || intent.input)
          : undefined;
      if (
        intent.operation === "create" &&
        (!Object.hasOwn(intent.input || {}, "initialBuy") ||
          !Object.hasOwn(intent.input || {}, "tradeRewardRatio"))
      )
        throw new Error(
          '发行前请明确 initialBuy（无首购填 "0"）及 tradeRewardRatio（不启用填 0）',
        );
      if (this.store.list("order").some((row) => unresolved.has(row.status)))
        throw new Error("请先核实待处理订单，避免重复交易");
      options.signal?.throwIfAborted();
      const from = await this.identity(options);
      const check = await this.prepare(
        "wallet-check",
        {
          from,
          operation: intent.operation || "trade",
        },
        options,
      );
      // wallet-check owns current CLI/session/Developer Mode/Agent ID checks.
      requireWalletReady(check);
      const command = {
        trade: "prepare-trade",
        create: "prepare-create",
        ipshare: "prepare-ipshare",
        nutbox: "prepare-pool",
        nft: "prepare-nft",
        index: "prepare-index",
      }[intent.operation || "trade"];
      if (!command) throw new Error("未支持的协议操作");
      const plan = await this.prepare(
        command,
        { ...intent.input, from },
        options,
      );
      const payload = walletPayload(plan);
      if (payload.transaction.from.toLowerCase() !== from.toLowerCase())
        throw new Error("钱包地址不一致");
      this.checkBudget(payload.transaction.value);
      options.signal?.throwIfAborted();
      const preview = await this.wallet.preview(payload.transaction, {
        ...options,
        beforeRun: () => {
          if (revision !== this.previewRevision)
            throw new Error("钱包授权已变化");
          this.checkTradeGrant?.(from);
        },
      });
      options.signal?.throwIfAborted();
      if (!preview.requestId) throw new Error("钱包未返回可执行预览");
      if (revision !== this.previewRevision)
        throw new Error("钱包状态已改变，请重新预览");
      const row = this.save({
        id: randomUUID(),
        conversationId: intent.conversationId,
        intent:
          intent.operation === "create"
            ? { ...intent, input: { ...intent.input, salt: plan.salt } }
            : intent,
        from,
        plan,
        payload,
        preview,
        metadata,
        status: "PREVIEW",
        createdAt: Date.now(),
        fingerprint: createHash("sha256")
          .update(JSON.stringify(payload.transaction))
          .digest("hex"),
      });
      return this.public(row);
    } finally {
      this.busy = false;
    }
  }
  checkBudget(value) {
    const settings = this.store.get("settings", "main") || {};
    const limit = BigInt(settings.dailyWei || "100000000000000000");
    const start = new Date();
    start.setHours(0, 0, 0, 0);
    const used = this.store
      .list("order")
      .filter(
        (row) =>
          (row.executedAt || row.createdAt) >= +start &&
          [
            "EXECUTING",
            "UNKNOWN",
            "PENDING_CONFIRMATION",
            "BROADCASTED",
            "CONFIRMED",
          ].includes(row.status),
      )
      .reduce((sum, row) => sum + BigInt(row.payload.transaction.value), 0n);
    if (BigInt(value) + used > limit)
      throw new Error(
        "超过本地每日 BNB 支出上限；该限制不包含代币支出或 Gas，请同时查看钱包预览",
      );
  }
  async execute(id, fingerprint, authorizeExecution) {
    this.expirePreviews();
    if (this.busy) throw new Error("已有钱包操作正在进行");
    this.busy = true;
    let row;
    try {
      row = this.store.get("order", id);
      if (!row || row.status !== "PREVIEW" || row.fingerprint !== fingerprint)
        throw new Error("预览无效或已执行");
      walletPayload(row.plan);
      if ((await this.identity()).toLowerCase() !== row.from.toLowerCase())
        throw new Error("钱包已变化，请重新预览");
      const preflight = await this.prepare("wallet-check", {
        from: row.from,
        operation: row.intent.operation || "trade",
      });
      requireWalletReady(preflight);
      // Readiness checks can be slow; revalidate the deadline immediately before
      // recording execution so an expired quote never reaches the wallet.
      walletPayload(row.plan);
      this.checkBudget(row.payload.transaction.value);
      if (
        this.store
          .list("order")
          .some((other) => other.id !== id && unresolved.has(other.status))
      )
        throw new Error("请先核实其他待处理订单");
      // Persist before execute. A crash/timeout must never become permission to retry.
      if (this.store.get("order", id)?.status !== "PREVIEW")
        throw new Error("钱包状态已改变，预览已失效");
      row = this.save({ ...row, status: "EXECUTING", executedAt: Date.now() });
      const revision = this.previewRevision;
      const result = await this.wallet.execute(row.preview.requestId, {
        beforeRun: () => {
          if (revision !== this.previewRevision)
            throw new Error("钱包授权已变化");
          this.checkTradeGrant?.(row.from);
          authorizeExecution?.();
        },
      });
      row = this.save({
        ...row,
        result,
        txHash: result.txHash || result.hash,
        status:
          result.txHash || result.hash
            ? "BROADCASTED"
            : result.status === "PENDING_CONFIRMATION" || result.orderId
              ? "PENDING_CONFIRMATION"
              : "UNKNOWN",
      });
      return this.public(row);
    } catch (error) {
      if (row?.status === "EXECUTING")
        this.save({ ...row, status: "UNKNOWN", error: error.message });
      throw error;
    } finally {
      this.busy = false;
    }
  }
  async reconcile(id) {
    const row = this.store.get("order", id);
    if (!row) throw new Error("订单不存在");
    if (row.txHash) {
      const receipt = await this.prepare("receipt", { hash: row.txHash });
      if (["CONFIRMED", "REVERTED"].includes(receipt.status))
        return this.public(await this.acceptReceipt(row, receipt));
    }
    // Show authoritative wallet history instead of inventing an order status.
    return {
      ...this.public(row),
      history: await this.wallet.history(),
      lock: await this.wallet.lock(),
    };
  }
  async pollReceipts() {
    this.expirePreviews();
    // Receipt polling never retries signing or broadcasting.
    if (this.polling) return;
    this.polling = true;
    try {
      for (const row of this.store.list("order"))
        if (row.status === "BROADCASTED" && row.txHash) {
          try {
            const receipt = await this.prepare("receipt", { hash: row.txHash });
            if (["CONFIRMED", "REVERTED"].includes(receipt.status))
              await this.acceptReceipt(row, receipt);
          } catch {
            /* Keep the hash and pending state on RPC failure. */
          }
        } else if (
          row.status === "CONFIRMED" &&
          row.metadataStatus === "PENDING" &&
          (row.metadataRetryAt || 0) <= Date.now()
        )
          await this.publishMetadata(row.id);
    } finally {
      this.polling = false;
    }
  }
  async acceptReceipt(row, receipt) {
    const current = this.store.get("order", row.id) || row;
    const next = this.save({
      ...current,
      status: receipt.status,
      receipt,
      confirmedAt: Date.now(),
      ...(current.metadata &&
      receipt.status === "CONFIRMED" &&
      current.metadataStatus !== "PUBLISHED"
        ? { metadataStatus: "PENDING" }
        : {}),
    });
    if (next.metadataStatus === "PENDING") await this.publishMetadata(next.id);
    return this.store.get("order", next.id);
  }
  async publishMetadata(id) {
    if (this.publishing.has(id)) return this.publishing.get(id);
    const promise = this.publishMetadataOnce(id);
    this.publishing.set(id, promise);
    try {
      return await promise;
    } finally {
      this.publishing.delete(id);
    }
  }
  async publishMetadataOnce(id) {
    const row = this.store.get("order", id);
    if (!row || row.status !== "CONFIRMED" || !row.metadata)
      throw new Error("仅能发布已确认发行交易的元数据");
    if (row.metadataStatus === "PUBLISHED") return this.public(row);
    try {
      const registration = await this.publication.publish(row);
      return this.public(
        this.save({
          ...row,
          metadataStatus: "PUBLISHED",
          registration,
          metadataError: null,
        }),
      );
    } catch (error) {
      return this.public(
        this.save({
          ...row,
          metadataStatus: "PENDING",
          metadataError: error.message,
          metadataRetryAt: Date.now() + 60000,
        }),
      );
    }
  }
  async attachHash(id, hash, provider) {
    if (!/^0x[0-9a-f]{64}$/i.test(hash || ""))
      throw new Error("请输入完整交易哈希");
    const row = this.store.get("order", id);
    if (!row || !unresolved.has(row.status))
      throw new Error("只能核实未决订单");
    let rpc = provider;
    if (!rpc) {
      const details = await this.prepare("transaction-details", { hash });
      rpc = {
        getNetwork: async () => ({ chainId: BigInt(details.chainId) }),
        getTransaction: async () =>
          details.transaction
            ? {
                ...details.transaction,
                value: BigInt(details.transaction.value),
              }
            : null,
        getBlock: async () => details.block,
        destroy() {},
      };
    }
    try {
      if ((await rpc.getNetwork()).chainId !== 56n) throw new Error("错误网络");
      const tx = await rpc.getTransaction(hash),
        expected = row.payload.transaction;
      if (
        !tx ||
        tx.from.toLowerCase() !== expected.from.toLowerCase() ||
        tx.to?.toLowerCase() !== expected.to.toLowerCase() ||
        tx.data.toLowerCase() !== expected.data.toLowerCase() ||
        tx.value !== BigInt(expected.value)
      )
        throw new Error("链上交易与预览不一致，未关联");
      if (
        this.store
          .list("order")
          .some(
            (other) =>
              other.id !== id &&
              other.txHash?.toLowerCase() === hash.toLowerCase(),
          )
      )
        throw new Error("该交易已关联其他订单");
      if (tx.blockNumber == null) throw new Error("交易尚未上链，请稍后核实");
      const block = await rpc.getBlock(tx.blockNumber);
      if (!block || block.timestamp < Math.floor(row.createdAt / 1000) - 120)
        throw new Error("交易时间早于此订单，未关联");
      return this.public(
        this.save({ ...row, txHash: hash, status: "BROADCASTED" }),
      );
    } finally {
      if (!provider) rpc.destroy();
    }
  }
  recover() {
    this.expirePreviews();
    for (const row of this.store.list("order"))
      if (row.status === "EXECUTING")
        this.save({
          ...row,
          status: "UNKNOWN",
          error: "应用曾中断，请核实钱包订单后继续。",
        });
      else this.recordFeedback(row);
  }
  expirePreviews(now = Date.now()) {
    for (const row of this.store.list("order"))
      if (
        row.status === "PREVIEW" &&
        Number.isFinite(row.plan?.expiresAt) &&
        row.plan.expiresAt * 1000 <= now
      )
        this.save({
          ...row,
          status: "EXPIRED",
          error: "预览已过期，未提交交易。请重新准备并获取新报价。",
        });
  }
  recordFeedback(row) {
    if (!row.conversationId) return;
    const text = {
      CONFIRMED: `交易成功，已获得 BSC 链上确认。${row.plan?.action || ""}。${row.txHash ? `交易哈希：${row.txHash}。` : ""}${row.receipt?.blockNumber ? `确认区块：${row.receipt.blockNumber}。` : ""}${row.payload?.rebuildAfterConfirmation ? "这是授权或依赖步骤，请按原始意图重新准备下一步，获取新报价。" : ""}`,
      REVERTED: `交易已上链但执行失败（回滚）。${row.txHash ? `交易哈希：${row.txHash}。` : ""}不会自动重发。`,
      EXPIRED:
        "此前的交易预览已过期，未通过该预览提交交易。确认按钮已停用，请重新准备交易以获取新报价。",
      UNKNOWN:
        "钱包执行请求超时或中断，结果尚待核实，不能据此认定交易失败。请先核实订单或交易哈希，不会自动重发。",
    }[row.status];
    if (!text) return;
    const id = `${row.id}:${row.status}`;
    if (this.store.get("order_event", id)) return;
    this.store.put("order_event", {
      id,
      orderId: row.id,
      conversationId: row.conversationId,
      role: "assistant",
      source: "transaction-status",
      text,
      at:
        row.status === "EXPIRED"
          ? row.plan.expiresAt * 1000
          : row.confirmedAt || Date.now(),
    });
    this.emit({
      type: "order-feedback",
      orderId: row.id,
      conversationId: row.conversationId,
    });
  }
  save(row) {
    const result = this.store.put("order", row);
    this.recordFeedback(result);
    this.emit({ type: "order", order: this.public(result) });
    return result;
  }
  public(row) {
    const { preview, ...safe } = row;
    return {
      ...safe,
      preview: preview ? { ...preview, requestId: undefined } : undefined,
    };
  }
  list() {
    return this.store.list("order").map((row) => this.public(row));
  }
}
