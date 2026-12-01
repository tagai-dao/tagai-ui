export class Tasks {
  constructor(store, api, emit = () => {}) {
    Object.assign(this, { store, api, emit });
    this.running = false;
    this.stopped = false;
  }
  create(input) {
    if (!/^[\p{L}\p{N}_. -]{1,64}$/u.test(input.tick || ""))
      throw new Error("请输入准确代币 tick");
    if (
      !["above", "below"].includes(input.direction) ||
      !Number.isFinite(input.threshold) ||
      input.threshold <= 0
    )
      throw new Error("请输入有效的价格条件");
    const minutes = Number(input.minutes),
      hours = Number(input.expiresHours);
    const mode = input.mode || "notify";
    if (!["notify", "paper"].includes(mode))
      throw new Error("仅支持提醒或模拟策略");
    if (
      mode === "paper" &&
      (!Number.isFinite(input.paperUsd) ||
        input.paperUsd <= 0 ||
        input.paperUsd > 100000)
    )
      throw new Error("模拟预算为 0–100000 USD");
    if (
      !Number.isFinite(minutes) ||
      minutes < 1 ||
      minutes > 1440 ||
      !Number.isFinite(hours) ||
      hours <= 0 ||
      hours > 720
    )
      throw new Error("频率为 1–1440 分钟，有效期为 0–720 小时");
    return this.store.put("task", {
      tick: input.tick,
      direction: input.direction,
      threshold: input.threshold,
      minutes,
      paperUsd: mode === "paper" ? input.paperUsd : undefined,
      status: "active",
      nextAt: Date.now(),
      expiresAt: Date.now() + hours * 3600000,
      mode,
      lastPrice: null,
      revision: 0,
    });
  }
  set(id, status) {
    if (!["active", "paused", "cancelled"].includes(status))
      throw new Error("无效任务状态");
    const row = this.store.get("task", id);
    if (!row || row.status === "cancelled")
      throw new Error("任务不存在或已取消");
    return this.store.put("task", {
      ...row,
      status,
      revision: (row.revision || 0) + 1,
      nextAt: Date.now(),
    });
  }
  pauseAll() {
    this.stopped = true;
    for (const row of this.store.list("task"))
      if (row.status === "active") this.set(row.id, "paused");
  }
  async tick() {
    if (this.running || this.stopped) return;
    this.running = true;
    try {
      for (const row of this.store.list("task")) {
        if (row.status !== "active" || row.nextAt > Date.now()) continue;
        if (row.expiresAt <= Date.now()) {
          this.store.put("task", { ...row, status: "expired" });
          continue;
        }
        try {
          const result = await this.api.get("detail", { tick: row.tick });
          // Use an explicit USD field; never infer USD from a native-coin quote.
          const price = Number(result.data?.priceUsd ?? result.data?.priceUSD);
          const current = this.store.get("task", row.id);
          if (
            current.status !== "active" ||
            this.stopped ||
            (current.revision || 0) !== (row.revision || 0)
          )
            continue;
          if (current.expiresAt <= Date.now()) {
            this.store.put("task", { ...current, status: "expired" });
            continue;
          }
          if (result.stale || !Number.isFinite(price) || price <= 0)
            throw new Error("缺少可用 USD 价格，未评估触发条件");
          const triggered =
            row.direction === "above"
              ? price >= row.threshold
              : price <= row.threshold;
          const next = this.store.put("task", {
            ...current,
            status: triggered ? "triggered" : "active",
            lastPrice: price,
            lastAt: Date.now(),
            error: null,
            nextAt: Date.now() + row.minutes * 60000,
          });
          if (triggered) {
            if (row.mode === "paper")
              this.store.put("paper", {
                taskId: row.id,
                tick: row.tick,
                priceUsd: price,
                budgetUsd: row.paperUsd,
                estimatedTokens: row.paperUsd / price,
                at: Date.now(),
                source: result.source,
                status: "SIMULATED",
                limitations:
                  "仅按观测价格估算，不含手续费、Gas、滑点或成交保证；未执行真实交易。",
              });
            this.emit({
              type: "notification",
              title: `${row.tick} ${row.mode === "paper" ? "模拟策略" : "价格提醒"}`,
              body: `$${price}，已满足设定条件；未执行交易。`,
              task: next,
            });
          }
        } catch (error) {
          const current = this.store.get("task", row.id);
          if (
            current.status === "active" &&
            (current.revision || 0) === (row.revision || 0)
          )
            this.store.put("task", {
              ...current,
              error: error.message,
              nextAt: Date.now() + row.minutes * 60000,
            });
        }
      }
    } finally {
      this.running = false;
    }
  }
}
