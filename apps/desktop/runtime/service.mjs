import { randomUUID } from "node:crypto";
import { accountAssets } from "./account-assets.mjs";
import {
  DesktopIdentity,
  request as desktopRequest,
} from "./desktop-identity.mjs";
import { Store } from "./store.mjs";
import { TagAI } from "./api.mjs";
import { Wallet, bscAddress, readForBscAddress } from "./wallet.mjs";
import { validateProxySettings } from "./wallet-runtime.mjs";
import { createProtocol } from "./protocol.mjs";
import { Orders } from "./orders.mjs";
import { Agent } from "./model.mjs";
import { Tasks } from "./tasks.mjs";
import { readFileSync } from "node:fs";
import { loadContent } from "./content.mjs";

export class Service {
  constructor(directory, emit = () => {}, dependencies = {}) {
    this.store = new Store(`${directory}/desktop.sqlite`);
    this.api = dependencies.api || new TagAI();
    this.wallet =
      dependencies.wallet ||
      new Wallet({
        getNetwork: async () => ({
          settings: this.store.get("settings", "main") || {},
        }),
      });
    this.wallet.disabled =
      this.store.get("settings", "main")?.walletPaused === true;
    this.walletIdentity = null;
    this.protocol =
      dependencies.protocol ||
      createProtocol({
        createWallet: () => this.wallet,
        getNetwork: () => this.wallet.getNetwork?.("protocol") || {},
      });
    this.key = "";
    this.emit = emit;
    this.orders = new Orders(this.store, this.wallet, this.protocol, emit);
    this.identity = new DesktopIdentity(this.wallet, () =>
      this.orders.invalidatePreviews("TagAI 账号或 Agent 交易授权已变化"),
    );
    this.orders.authorizeTrade = (address) =>
      this.identity.requireTrade(address);
    this.orders.checkTradeGrant = (address) =>
      this.identity.checkGrant(address);
    this.orders.recover();
    this.orders.invalidatePreviews("重启后需重新授权和预览");
    this.tasks = new Tasks(this.store, this.api, emit);
    this.agent = new Agent({
      codexEnabled: dependencies.codexEnabled === true,
      codex: dependencies.codex,
      store: this.store,
      emit,
      getKey: async () => this.key,
      invoke: this.tool.bind(this),
      fetcher: dependencies.modelFetch,
    });
    this.timer = setInterval(() => {
      void this.tasks.tick();
      void this.orders.pollReceipts();
    }, 15000);
  }
  async tool(name, input, signal, context = {}) {
    signal?.throwIfAborted();
    if (
      ["token_info", "token_price"].includes(name) &&
      !/^0x[0-9a-f]{40}$/i.test(input.token || "")
    )
      throw new Error("请先搜索候选并确认完整合约地址；同名代币不能自动选取");
    const read = (command, params) =>
      this.protocol(command, params, { signal });
    switch (name) {
      case "operation_history": {
        if (!context.conversationId)
          throw new Error("只能查询当前对话的操作记录");
        return {
          source: "local-order-ledger",
          orders: this.orders
            .list()
            .filter((row) => row.conversationId === context.conversationId)
            .slice(0, 10),
        };
      }
      case "check_operation": {
        const row = this.store.get("order", input.id);
        if (
          !context.conversationId ||
          row?.conversationId !== context.conversationId
        )
          throw new Error("操作不属于当前对话");
        return this.orders.reconcile(input.id);
      }
      case "protocol_help": {
        const file = {
          trade: "trading",
          create: "creation",
          ipshare: "ipshare",
          nutbox: "nutbox",
          nft: "broker-nft",
          index: "index",
        }[input.operation];
        if (!file) throw new Error("未知协议操作");
        return {
          version: "2.5.0",
          instructions: readFileSync(
            new URL(`../vendor/tagclaw/references/${file}.md`, import.meta.url),
            "utf8",
          ),
        };
      }
      case "search_tokens":
        return read("token-search", { query: input.query });
      case "token_info":
        return read("token-info", { token: input.token });
      case "token_price":
        return read("price", { token: input.token });
      case "public_data":
        return read("api", { ...input.input, resource: input.resource });
      case "tagai_content":
        return loadContent(
          { get: (resource, params) => this.api.get(resource, params, signal) },
          { ...input.input, module: input.module },
        );
      case "wallet_balance":
        return this.wallet.balance({ signal });
      case "prepare_operation":
        return this.orders.preview(
          {
            ...input,
            conversationId: context.conversationId,
          },
          { signal },
        );
      case "create_monitor":
        return this.invoke("task.create", input);
      default:
        throw new Error("模型请求了未允许的工具");
    }
  }
  async invoke(method, p = {}) {
    switch (method) {
      case "desktop.assets":
        return accountAssets(this.identity, fetch, (address) =>
          this.protocol("account-core-balances", { address }, { timeoutMs: 15000 }));
      case "desktop.confirmLoginInternal":
        return this.identity.confirm(p.id);
      case "desktop.cancelLoginInternal":
        this.identity.pendingLogin = null;
        return true;
      case "desktop.games":
        if (p.mine === true) {
          const s = await this.identity.verified();
          return desktopRequest("/games?mine=1", { token: s.token });
        }
        return desktopRequest("/games");
      case "desktop.gameReviewInternal": {
        if (!/^[a-f0-9]{64}$/.test(p.id)) throw new Error("无效的作品编号");
        return desktopRequest("/games/" + p.id);
      }
      case "desktop.unpublishInternal": {
        const s = await this.identity.verified();
        if (s.account.id !== p.authorId || !/^[a-f0-9]{64}$/.test(p.id) || !/^[a-f0-9]{64}$/.test(p.version))
          throw new Error("下架账号或作品已变更，请重新确认");
        return desktopRequest("/games/" + p.id, {
          method: "DELETE", token: s.token, headers: { "if-match": '"' + p.version + '"' },
        });
      }
      case "desktop.loginInternal":
        return this.identity.authenticate(
          p.kind,
          p.code,
          p.expectedWallet,
          p.verifier,
        );
      case "desktop.grantInternal":
        return this.identity.allowTrade(p.address, p.autonomous === true);
      case "desktop.revoke":
        this.identity.grant = null;
        this.identity.changed();
        return true;
      case "desktop.unlink": {
        const s = await this.identity.verified();
        return desktopRequest("/wallet", { method: "DELETE", token: s.token });
      }
      case "desktop.logout": {
        const token = this.identity.session?.token;
        this.identity.replace(null);
        if (token)
          await desktopRequest("/session", { method: "DELETE", token });
        return true;
      }
      case "desktop.publishInternal": {
        const s = await this.identity.verified();
        if (s.account.id !== p.authorId) throw new Error("发布账号已切换");
        return desktopRequest("/games/" + encodeURIComponent(p.projectId), {
          method: "POST",
          token: s.token,
          headers: {
            "content-type": "application/zip",
            "x-game-title": encodeURIComponent(p.title),
          },
          body: p.bytes,
        });
      }
      case "studio.findChatInternal":
        return this.store.list("conversation").find(row => row.studioRoute === p.route)?.id ?? null;
      case "studio.conversationInternal": {
        const row = this.store.get("conversation", p.id);
        if (!row) throw Error("找不到对话");
        if (p.route) return this.store.put("conversation", {...row, studioRoute:p.route, title:row.title === "新对话" ? p.text.slice(0,32) : row.title});
        return row;
      }
      case "studio.toolInternal": {
        const conversationId = "studio:" + p.scope;
        if (p.name === "execute_trade") {
          const row = this.store.get("order", p.input.id);
          if (!row || row.conversationId !== conversationId || row.intent.operation !== "trade")
            throw Error("只能执行本项目已预览的现货交易");
          const authorize = () => {
            if (!this.identity.autonomous || !this.identity.grant) throw Error("请在 Binance Agentic Wallet 开启本次会话自主交易，或手动确认订单");
            this.identity.checkGrant(row.from);
          };
          authorize();
          return this.orders.execute(row.id, p.input.fingerprint, authorize);
        }
        return this.tool(p.name,p.input,undefined,{conversationId});
      }
      case "settings.wallet": {
        if (!/^\d{1,30}$/.test(p.dailyWei || "")) throw Error("无效 BNB 预算");
        const old = this.store.get("settings","main") || {};
        const proxy = validateProxySettings(p);
        if (proxy.walletProxyMode !== old.walletProxyMode || proxy.walletProxyUrl !== old.walletProxyUrl)
          this.orders.invalidatePreviews("钱包网络设置已变更，请重新预览");
        return this.store.put("settings",{...old,id:"main",dailyWei:p.dailyWei,...proxy});
      }
      case "studio.account": {
        const settings = this.store.get("settings", "main") || {};
        if (settings.provider === "codex" && !this.agent.codexEnabled)
          throw new Error("此版本未启用本机 Codex");
        return {
          provider: settings.provider === "codex" ? "codex" : "api",
          model: settings.model || "gpt-4.1-mini",
          hasKey: !!this.key,
        };
      }
      case "studio.usesCodex":
        return (
          this.agent.codexEnabled &&
          this.store.get("settings", "main")?.provider === "codex"
        );
      case "bootstrap":
        this.orders.expirePreviews();
        return {
          orderEvents: this.store.list("order_event"),
          desktop: this.identity.state(),
          settings: this.store.get("settings", "main") || {
            model: "gpt-4.1-mini",
          },
          conversations: this.store.list("conversation"),
          tasks: this.store.list("task"),
          paper: this.store.list("paper"),
          orders: this.orders.list(),
          hasKey: !!this.key,
          codexEnabled: this.agent.codexEnabled,
          usage: this.store.list("usage").slice(0, 50),
        };
      case "settings.save": {
        if (typeof p.model !== "string" || !/^[\w.:-]{1,100}$/.test(p.model))
          throw new Error("请输入有效模型名称");
        if (!/^\d{1,30}$/.test(p.dailyWei || ""))
          throw new Error("每日 BNB 预算必须为原始整数 wei");
        const previous = this.store.get("settings", "main") || {};
        const provider = p.provider ?? previous.provider ?? "api";
        if (!["api", "codex"].includes(provider))
          throw new Error("未知模型提供商");
        if (provider === "codex") {
          if (!this.agent.codexEnabled)
            throw new Error("此版本未启用本机 Codex");
          await this.agent.codex({
            statusOnly: true,
            signal: AbortSignal.timeout(15000),
          });
        }
        const proxy = validateProxySettings({ ...previous, ...p });
        if (
          proxy.walletProxyMode !== previous.walletProxyMode ||
          proxy.walletProxyUrl !== previous.walletProxyUrl
        )
          this.orders.invalidatePreviews("钱包网络设置已变更，请重新预览");
        return this.store.put("settings", {
          ...previous,
          id: "main",
          model: p.model,
          provider,
          dailyWei: p.dailyWei,
          ...proxy,
        });
      }
      case "market":
        return this.api.get("catalog", {
          sort: ["new", "trending", "marketCap"].includes(p.sort)
            ? p.sort
            : "trending",
          source: p.source || "all",
          pages: Number(p.page) || 0,
          catalogId: p.catalogId,
        });
      case "content":
        return loadContent(this.api, p);
      case "feed":
        return this.api.get("feed", {
          limit: 30,
          type: "all",
          cursor: p.cursor,
        });
      case "search":
        return this.api.get("search", {
          tick: String(p.query || "").slice(0, 100),
        });
      case "detail":
        return this.api.get("detail", {
          tick: String(p.tick || "").slice(0, 100),
        });
      case "conversation.new":
        return this.store.put("conversation", {
          id: randomUUID(),
          title: "新对话",
          messages: [],
        });
      case "chat":
        return this.agent.chat(p.id, p.text);
      case "chat.cancel":
        this.agent.cancel(p.id);
        return true;
      case "wallet.status":
        return this.wallet.status();
      case "wallet.snapshot": {
        const status = await this.wallet.status();
        const address =
          status.status === "CONNECTED"
            ? bscAddress(await this.wallet.address())
            : "";
        const settings =
          status.status === "CONNECTED" ? await this.wallet.settings() : {};
        if (this.wallet.disabled) return { status: "PAUSED", address: "" };
        const identity = address.toLowerCase();
        if (this.identity.grant && this.identity.grant !== identity) {
          this.identity.grant = null;
          this.identity.changed();
        }
        if (this.walletIdentity !== null && this.walletIdentity !== identity)
          this.orders.invalidatePreviews(
            "钱包身份或连接状态已改变，请重新预览",
          );
        this.walletIdentity = identity;
        return {
          ...status,
          address,
          sessionExpireTime: settings.sessionExpireTime,
          devMode: settings.devMode,
        };
      }
      case "wallet.cancelLogin":
        this.wallet.cancelLogin();
        return true;
      case "wallet.pause": {
        if (typeof p.paused !== "boolean") throw new Error("无效钱包暂停状态");
        this.wallet.cancelLogin();
        this.wallet.disabled = p.paused;
        this.identity.grant = null;
        this.orders.invalidatePreviews(
          "Desktop 使用 Binance 钱包的状态已变更，请重新预览",
        );
        this.store.put("settings", {
          ...(this.store.get("settings", "main") || { model: "gpt-4.1-mini" }),
          id: "main",
          walletPaused: p.paused,
        });
        return true;
      }
      case "wallet.address":
        return this.wallet.address();
      case "wallet.balance":
        return readForBscAddress(this.wallet, p.address, () => this.wallet.balance());
      case "wallet.history":
        return readForBscAddress(this.wallet, p.address, () => this.wallet.history(p?.cursor));
      case "wallet.settings":
        return this.wallet.settings();
      case "wallet.signin":
        return this.wallet.signin();
      case "wallet.verify":
        return this.wallet.verify(p.qrCodeId);
      case "wallet.signout":
        this.identity.grant = null;
        this.orders.invalidatePreviews("钱包会话已退出，请重新预览");
        return this.wallet.signout();
      case "order.preview":
        return this.orders.preview(p);
      case "order.execute":
        return this.orders.execute(p.id, p.fingerprint);
      case "order.reconcile":
        return this.orders.reconcile(p.id);
      case "order.attachHash":
        return this.orders.attachHash(p.id, p.hash);
      case "order.publish":
        return this.orders.publishMetadata(p.id);
      case "task.create":
        this.tasks.stopped = false;
        return this.tasks.create(p);
      case "task.set":
        this.tasks.stopped = false;
        return this.tasks.set(p.id, p.status);
      case "pauseAll":
        if (this.identity.autonomous) { this.identity.grant = null; this.identity.changed(); }
        this.tasks.pauseAll();
        for (const id of this.agent.runs.keys()) this.agent.cancel(id);
        return true;
      case "skills":
        return this.protocol("capabilities");
      case "protocol.query": {
        if (
          ![
            "capabilities",
            "resolve-token",
            "token-info",
            "price",
            "creation-options",
            "ipshare-info",
            "ipshare-quote",
            "mining-pools",
            "pool-info",
            "nft-info",
            "nft-holdings",
            "index-info",
          ].includes(p.command)
        )
          throw new Error("未允许的查询命令");
        return this.protocol(p.command, p.input);
      }
      default:
        throw new Error("未允许的应用操作");
    }
  }
  close() {
    clearInterval(this.timer);
    this.tasks.pauseAll();
    for (const id of this.agent.runs.keys()) this.agent.cancel(id);
    this.store.close();
  }
}
