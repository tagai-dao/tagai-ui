<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch, nextTick } from "vue";
import TradeReview from "./components/TradeReview.vue";
import TradeTicket from "./components/TradeTicket.vue";
import ChatQuestion from "./components/ChatQuestion.vue";
const tradeSeed = ref({ id: 0, token: "" });
import StudioPane from "./components/StudioPane.vue";
const assetWalletError = ref(""),
  assetWalletLoading = ref(false);
let assetWalletRequest = 0;
const studioTab = ref("home"),
  studioRequest = ref({ tab: "home", id: 0 });
function studioGo(tab: string) {
  if (["home", "projects", "community", "plugins"].includes(tab)) studioTab.value = tab;
  studioRequest.value = { tab, id: studioRequest.value.id + 1 };
}
import TagAIModule from "./components/TagAIModule.vue";
const marketModule = ref("home"),
  rightModule = ref("tagcoin");
async function moduleAnalyze(text: string) {
  if (busy.value) return;
  await newChat();
  prompt.value = text;
  await send();
}
import { orderState, orderTimeline } from "./order-timeline.mjs";
const orderClock = ref(Date.now());
const orderTimer = setInterval(() => {
  orderClock.value = Date.now();
}, 1000);
const displayStatus = (row: any) => orderState(row, orderClock.value);
const isPreview = (row: any) => displayStatus(row) === "PREVIEW";
const bridge = window.tagclaw;
const runtimeAlive = ref(false);
const walletDialog = ref(false);
const studioAccountError = ref("");
const desktopBusy = ref(false),
  desktopNotice = ref("");
async function accountAction(
  method: string,
  params: Record<string, unknown> = {},
  success = "",
) {
  if (desktopBusy.value) return;
  desktopBusy.value = true;
  desktopNotice.value = method === "desktop.login" && params.kind === "tagai" ? "正在打开 TagAI 登录页…" : "";
  try {
    const ok = await call(method, params);
    if (ok !== false) {
      desktopNotice.value = success;
    } else desktopNotice.value = "";
  } catch (e: any) {
    desktopNotice.value = String(e?.message || "账号操作未完成，请重试。").replace(/^Error invoking remote method 'tagclaw:invoke':\s*(?:Error:\s*)?/, "");
  } finally {
    desktopBusy.value = false;
    await reload();
  }
}
const walletComponentMissing = ref(false),
  walletInstalling = ref(false);
const searchActive = ref(false);
const recoveryHash = ref("");
const section = ref("对话"),
  sort = ref("trending"),
  source = ref("all"),
  prompt = ref(""),
  query = ref(""),
  sidebar = ref(true);
const state = ref<any>({
  conversations: [],
  orders: [],
  orderEvents: [],
  tasks: [],
  settings: { model: "gpt-4.1-mini" },
  hasKey: false,
  usage: [],
});
const current = ref(""),
  market = ref<any>({ data: { rows: [] } }),
  wallet = ref<any>({ status: "CHECKING" }),
  address = ref("");
const balance = ref<any>(null),
  feed = ref<any>(null),
  skills = ref<any>(null),
  selected = ref<any>(null);
const submitting = ref(false),
  marketBusy = ref(false),
  error = ref(""),
  stream = ref(""),
  toolName = ref(""),
  settingsOpen = ref(false);
const settingsGroups = [
  { title: "", items: [["general", "通用"], ["appearance", "外观"]] },
  { title: "AI", items: [["agents", "Agent"], ["providers", "服务商"], ["web-search", "联网搜索"], ["usage", "用量"]] },
  { title: "连接", items: [["connections", "MCP 连接"], ["mcp-server", "MCP 服务（旧版）"], ["network", "网络"]] },
  { title: "", items: [["wallet", "Binance Agentic Wallet"], ["account", "账户"], ["about", "关于"]] },
];
const settingsTab = ref("general");
const editorSettingsRequest = ref({ tab: "settings/general", id: 0 });
const editingPreferences = computed(() => settingsOpen.value && !["wallet", "account", "about"].includes(settingsTab.value));
const suspendedEditor = ref(false);
watch(settingsOpen, open => { if (!open) suspendedEditor.value = false; });
type AgentModel = {provider:string,id:string,name:string,nativeReasoningLevels?:string[]};
const agentOptions = ref<AgentModel[]>([]);
const selectedAgent = ref("");
const selectedEffort = ref("");
const agentSaving = ref(false);
const agentKey = (item:AgentModel) => JSON.stringify([item.provider,item.id]);
const availableEfforts = computed(() => agentOptions.value.find(m => agentKey(m) === selectedAgent.value)?.nativeReasoningLevels ?? []);
const effortLabels:Record<string,string> = {low:"低",medium:"中",high:"高",xhigh:"极高",max:"最高"};
const agentMessage = ref("");
let agentLoad = 0;
async function loadAgentChoices() {
  const revision = ++agentLoad;
  agentMessage.value = "正在读取 Agent…";
  try {
    const {models,defaultModel,defaultNativeReasoningLevel} = await call("studio.agentModels");
    if (revision !== agentLoad) return;
    agentOptions.value = models;
    selectedAgent.value = defaultModel ? agentKey(defaultModel) : "";
    selectedEffort.value = availableEfforts.value.includes(defaultNativeReasoningLevel) ? defaultNativeReasoningLevel : availableEfforts.value[0] ?? "";
    agentMessage.value = models.length ? "" : "启用 Agent 或连接服务商后，刷新可用模型。";
  } catch(e:any) { if(revision === agentLoad) agentMessage.value = e.message; }
}
async function chooseAgent(value:string, effort:string) {
  const model = agentOptions.value.find(item => agentKey(item) === value);
  if (!model || agentSaving.value) return;
  const levels = model.nativeReasoningLevels ?? [];
  const nativeReasoningLevel = levels.includes(effort) ? effort : levels[0];
  ++agentLoad;
  agentSaving.value = true;
  try {
    await call("studio.selectAgent",{provider:model.provider,id:model.id,nativeReasoningLevel});
    selectedAgent.value = value;
    selectedEffort.value = nativeReasoningLevel ?? "";
    agentMessage.value = "已保存，新对话将使用此设置";
  } catch(e:any) {await loadAgentChoices();agentMessage.value=e.message;}
  finally {agentSaving.value = false;}
}
function openSettings(tab = "general") {
  const native = !["wallet", "account", "about"].includes(tab);
  if (native) {
    if (!suspendedEditor.value && section.value === "游戏工作室" && studioTab.value !== "community" && studioRequest.value.tab !== "community") studioGo("restore-editor");
    suspendedEditor.value = true;
    editorSettingsRequest.value = { tab: "settings/" + tab, id: editorSettingsRequest.value.id + 1 };
  }
  settingsTab.value = tab;
  if(tab === "agents") void loadAgentChoices();
  settingsOpen.value = true;
}
const dailyBnb = ref("0.1"),
  walletProxyMode = ref("auto"),
  walletProxyUrl = ref(""),
  walletRefreshing = ref(false),
  login = ref<any>(null),
  loginBusy = ref(false),
  actionBusy = ref(false);
const protocolOperation = ref("trade"),
  operationInput = ref(
    '{\n  "token": "",\n  "side": "buy",\n  "amount": "1000000000000000",\n  "slippageBps": 200\n}',
  );
const taskForm = ref({
  tick: "",
  direction: "above",
  threshold: 1,
  minutes: 5,
  expiresHours: 24,
  mode: "notify",
  paperUsd: 100,
});
const conversation = computed(() =>
  state.value.conversations.find((row: any) => row.id === current.value),
);
const chatState = ref<any>(null), chatReadError = ref(""), chatRevision = ref(0);
const readingChat = ref(false);
const busy = computed(() => submitting.value || !!chatState.value?.running || readingChat.value);
// Only watch the visible Desktop conversation. Discard a late read when the
// user opens another chat or leaves; idle chats do not poll the daemon.
watch([() => section.value === "对话" ? conversation.value?.studioRoute : null, chatRevision], ([route], [previous], onCleanup) => {
  if (route !== previous) chatState.value = null;
  chatReadError.value = "";
  readingChat.value = !!route;
  if (!route) return;
  const id = current.value;
  let active = true, timer: ReturnType<typeof setTimeout>;
  onCleanup(() => { active = false; clearTimeout(timer); });
  async function read() {
    try {
      const snapshot = await call("studio.chatState", {id});
      if (!active) return;
      chatState.value = snapshot;
      if (snapshot.running) timer = setTimeout(read, 600);
    } catch(e:any) {
      if (active) chatReadError.value = e.message;
    } finally { if (active) readingChat.value = false; }
  }
  void read();
}, {flush:"sync"});
async function chatAction(action:string, fields:Record<string,unknown> = {}) {
  const id = current.value;
  await guarded(() => call("studio.chatAction",{id,action,...fields}));
  if (current.value === id) chatRevision.value++;
}
const chatTimeline = computed<any[]>(() =>
  orderTimeline(
    [...(conversation.value?.messages || []), ...(chatState.value?.messages || [])],
    state.value.orders || [],
    state.value.orderEvents || [],
    current.value,
    chatState.value?.orderScope,
  ),
);
const messagesPane = ref<HTMLElement | null>(null),
  followMessages = ref(true);
function onMessagesScroll() {
  const pane = messagesPane.value;
  if (pane)
    followMessages.value =
      pane.scrollHeight - pane.scrollTop - pane.clientHeight < 100;
}
watch(current, () => {
  followMessages.value = true;
});
watch(
  () => [current.value, chatTimeline.value.length, chatState.value?.messages.at(-1)?.text, stream.value],
  async () => {
    if (!followMessages.value) return;
    await nextTick();
    const pane = messagesPane.value;
    if (pane) pane.scrollTop = pane.scrollHeight;
  },
);
const orderStatus = (status: string) =>
  ({
    PREVIEW: "待确认",
    EXPIRED: "预览已过期，请重新报价",
    EXECUTING: "正在提交",
    UNKNOWN: "结果待核实",
    PENDING_CONFIRMATION: "等待 Binance App 确认",
    BROADCASTED: "已广播，等待确认",
    CONFIRMED: "链上已确认",
    REVERTED: "链上交易失败",
    INVALIDATED: "预览已失效，请重新准备",
  })[status] || status;
const rows = computed(() =>
  Array.isArray(market.value.data)
    ? market.value.data
    : market.value.data?.rows || [],
);
const recent = computed(() => state.value.conversations.slice(0, 12));
const walletMenu = "Binance Agentic Wallet";
const walletPages = ["资产", "任务", "发行与协议", "技能"];
const walletMenuActive = computed(() => walletPages.includes(section.value));
const sections = [
  ["◌", "对话"],
  ["▤", "市场"],
  ["▧", "游戏工作室"],
  ["◈", walletMenu],
];
const shortcuts = [
  [
    "分析代币",
    "结合行情与链上状态分析，注明证据与数据时间",
    "请帮助我分析一个 TagAI 代币。先询问我要分析哪个代币。",
  ],
  ["我的资产", "查询 BSC 余额，准备下一步操作", "请查询我的 BSC 钱包资产。"],
  [
    "发现 Agent",
    "查看交易动态与社区交易留言",
    "查询 TagAI Agent 的最新交易动态，列出来源。",
  ],
  [
    "创建监控",
    "设定价格条件，到达时通知我",
    "我想创建价格监控，请先询问代币、阈值、频率和有效期。",
  ],
];
const json = (value: any) => JSON.stringify(value, null, 2);
function money(value: any) {
  if (
    value === null ||
    value === undefined ||
    value === "" ||
    !Number.isFinite(Number(value))
  )
    return "—";
  const n = Number(value);
  return (
    "$" +
    (n !== 0 && Math.abs(n) < 0.01
      ? n.toPrecision(3)
      : n.toLocaleString("en-US", {
          maximumFractionDigits: 2,
          notation: Math.abs(n) >= 100000 ? "compact" : "standard",
        }))
  );
}
function price(row: any) {
  return row.priceUsd ?? row.priceUSD;
}
function change(row: any) {
  const n = row.priceChange24h ?? row.priceChange?.h24;
  return n == null || !Number.isFinite(Number(n)) ? null : Number(n);
}
function time(value: any) {
  return value ? new Date(value).toLocaleString() : "—";
}
async function call(method: string, params: Record<string, unknown> = {}) {
  return bridge.invoke(method, JSON.parse(JSON.stringify(params)));
}
async function guarded(fn: () => Promise<any>) {
  error.value = "";
  try {
    return await fn();
  } catch (e: any) {
    error.value = e.message;
    return null;
  }
}
async function reload() {
  const next = await call("bootstrap");
  runtimeAlive.value = true;
  state.value = next;
  dailyBnb.value = String(
    Number(next.settings.dailyWei || "100000000000000000") / 1e18,
  );
  if (!settingsOpen.value) {
    walletProxyMode.value = next.settings.walletProxyMode || "auto";
    walletProxyUrl.value = next.settings.walletProxyUrl || "";
  }
}
let marketGeneration = 0,
  marketScope = "";
let walletRevision = 0;
async function loadMarket(reset = true) {
  if (marketBusy.value && !reset) return;
  const generation = ++marketGeneration,
    scope = `${sort.value}:${source.value}`;
  const wasSearch = searchActive.value;
  searchActive.value = false;
  if (marketScope !== scope || wasSearch) {
    market.value = { data: { rows: [] } };
    marketScope = scope;
  }
  marketBusy.value = true;
  await guarded(async () => {
    const page = reset ? 0 : market.value.data?.nextPage;
    if (!reset && page == null) return;
    const result = await call("market", {
      sort: sort.value,
      source: source.value,
      page,
      catalogId: reset ? undefined : market.value.data?.catalogId,
    });
    if (generation !== marketGeneration) return;
    if (!reset)
      result.data.rows = [...rows.value, ...(result.data.rows || [])].filter(
        (row: any, index: number, all: any[]) =>
          all.findIndex((other) => other.token === row.token) === index,
      );
    market.value = result;
  });
  if (generation === marketGeneration) marketBusy.value = false;
}
let walletGeneration = 0;
let walletRefresh: Promise<boolean> | null = null;
async function refreshWallet(): Promise<boolean> {
  if (walletRefresh) return walletRefresh;
  const generation = walletGeneration;
  const previous = address.value;
  walletRefreshing.value = true;
  walletRefresh = (async () => {
    try {
      const next = await call("wallet.snapshot");
      if (generation !== walletGeneration) return false;
      wallet.value = next;
      walletComponentMissing.value = false;
      address.value = next.address || "";
      return next.status === "CONNECTED" && !!next.address;
    } catch (e: any) {
      if (generation === walletGeneration) {
        walletComponentMissing.value =
          /未找到官方 Binance Agentic Wallet CLI/.test(e.message);
        wallet.value = {
          status: walletComponentMissing.value
            ? "SETUP_REQUIRED"
            : "UNAVAILABLE",
        };
        address.value = "";
        if (!walletComponentMissing.value && walletDialog.value)
          error.value = e.message;
      }
      return false;
    } finally {
      if (generation === walletGeneration && previous !== address.value) {
        walletRevision++;
        balance.value = null;
      }
      walletRefreshing.value = false;
      walletRefresh = null;
    }
  })();
  return walletRefresh;
}
async function connect() {
  walletDialog.value = true;
  if (loginBusy.value || walletRefreshing.value || walletInstalling.value)
    return;
  if (walletComponentMissing.value) {
    walletInstalling.value = true;
    const installed = await guarded(() => call("wallet.install"));
    walletInstalling.value = false;
    if (!installed) return;
    walletComponentMissing.value = false;
    error.value = "";
  }
  if (wallet.value.status === "PAUSED")
    await call("wallet.pause", { paused: false });
  loginBusy.value = true;
  const generation = ++walletGeneration;
  login.value = null;
  walletRevision++;
  address.value = "";
  balance.value = null;
  wallet.value = { status: "CONNECTING" };
  const connected = await guarded(async () => {
    const authentication = await call("wallet.signin");
    if (generation !== walletGeneration) return false;
    login.value = authentication;
    if (login.value.urlForWeb) {
      try {
        await call("external.open", { url: login.value.urlForWeb });
      } catch (e: any) {
        // Browser failure must not discard the pairing code or interrupt auth verify.
        error.value = `无法自动打开登录页面：${e.message}。请使用下方登录链接；配对等待仍在继续。`;
      }
    }
    if (login.value.qrCodeId)
      await call("wallet.verify", { qrCodeId: login.value.qrCodeId });
    if (generation !== walletGeneration) return false;
    const verified = await refreshWallet();
    login.value = null;
    if (!verified)
      throw new Error("尚未确认有效钱包会话，请刷新状态；不会自动重试登录。");
    walletDialog.value = false;
    return verified;
  });
  if (generation !== walletGeneration) return;
  if (connected !== true) {
    login.value = null;
    wallet.value = { status: "UNAVAILABLE" };
  }
  loginBusy.value = false;
  if (connected === true && section.value === "资产") await navigate("资产");
}
async function cancelLogin() {
  ++walletGeneration;
  login.value = null;
  await guarded(() => call("wallet.cancelLogin"));
  loginBusy.value = false;
  await walletRefresh;
  await refreshWallet();
}
async function signoutWallet() {
  const result = await guarded(() => call("wallet.signout"));
  if (result === null) return;
  ++walletGeneration;
  login.value = null;
  loginBusy.value = false;
  await walletRefresh;
  await refreshWallet();
}
async function pauseWallet() {
  ++walletGeneration;
  await guarded(() =>
    call("wallet.pause", { paused: wallet.value.status !== "PAUSED" }),
  );
  login.value = null;
  loginBusy.value = false;
  await walletRefresh;
  await refreshWallet();
  await reload();
}
function refreshOnFocus() {
  if (
    !document.hidden &&
    !loginBusy.value &&
    !walletInstalling.value &&
    !actionBusy.value
  )
    void refreshWallet();
}
async function navigate(value: string) {
  if (value === "游戏工作室") studioGo("home");
  section.value = value;
  if (value === "市场") await loadMarket();
  if (value === "资产") {
    const request = ++assetWalletRequest;
    assetWalletLoading.value = true;
    assetWalletError.value = "";
    try {
      await refreshWallet();
      if (request !== assetWalletRequest) return;
      if (wallet.value.status === "CONNECTED") {
        const revision = walletRevision,
          requestedAddress = address.value;
        const current = () =>
          request === assetWalletRequest &&
          revision === walletRevision &&
          requestedAddress === address.value;
        try {
          const assets = await call("wallet.balance", { address: requestedAddress });
          if (current()) balance.value = assets.filter((asset: any) => Number(asset.balance) > 0);
        } catch (e: any) {
          if (current()) assetWalletError.value = e.message;
        }
      }
    } catch (e: any) {
      if (request === assetWalletRequest) assetWalletError.value = e.message;
    } finally {
      if (request === assetWalletRequest) assetWalletLoading.value = false;
    }
  }
  if (value === "技能")
    await guarded(async () => {
      skills.value = await call("skills");
    });
  await reload();
}
async function newChat() {
  const row = await call("conversation.new");
  current.value = row.id;
  await reload();
  section.value = "对话";
}
async function send(text = prompt.value) {
  if (!text.trim() || busy.value) return;
  submitting.value = true;
  stream.value = "";
  prompt.value = "";
  error.value = "";
  try {
    if (!current.value) await newChat();
    const id = current.value;
    await call("studio.chat", {id,text});
    if (current.value === id) chatRevision.value++;
  } catch (e: any) {
    error.value = e.message;
    prompt.value = text;
    if (/model|provider|模型|agent.*available/i.test(e.message)) openSettings("agents");
  } finally {
    submitting.value = false;
    stream.value = "";
    toolName.value = "";
    try {
      await reload();
    } catch (e: any) {
      error.value = e.message;
    }
  }
}
async function choose(row: any) {
  rightModule.value = "tagcoin";
  feed.value = null;
  selected.value = row;
  sidebar.value = true;
}
async function analyze(row: any) {
  if (busy.value) return;
  await newChat();
  prompt.value = `请分析 ${row.tick}，合约 ${row.token}。查询真实数据，注明来源和时间。`;
  await send();
}
async function search() {
  const needle = query.value.trim();
  if (!needle) return loadMarket();
  const generation = ++marketGeneration;
  searchActive.value = true;
  marketBusy.value = true;
  await guarded(async () => {
    const result = await call("search", { query: needle });
    if (generation !== marketGeneration) return;
    market.value = {
      ...result,
      data: { rows: Array.isArray(result.data) ? result.data : [] },
    };
  });
  if (generation === marketGeneration) marketBusy.value = false;
}
async function saveSettings() {
  await guarded(async () => {
    if (!/^\d+(\.\d{1,18})?$/.test(dailyBnb.value))
      throw new Error("BNB 预算最多 18 位小数");
    const [whole, fraction = ""] = dailyBnb.value.split(".");
    const dailyWei = (
      BigInt(whole) * 10n ** 18n +
      BigInt(fraction.padEnd(18, "0"))
    ).toString();
    await call("settings.wallet", {
      dailyWei,
      walletProxyMode: walletProxyMode.value,
      walletProxyUrl: walletProxyUrl.value,
    });

    await reload();
    settingsOpen.value = false;
    await refreshWallet();
  });
}
async function previewTrade(input: {
  token: string;
  side: string;
  amountDecimal: string;
  slippageBps: number;
}) {
  if (actionBusy.value) return;
  actionBusy.value = true;
  try {
    await guarded(async () => {
      await call("order.preview", { operation: "trade", input });
      await reload();
    });
  } finally {
    actionBusy.value = false;
  }
}
async function preview() {
  actionBusy.value = true;
  await guarded(async () => {
    await call("order.preview", {
      operation: protocolOperation.value,
      input: JSON.parse(operationInput.value),
    });
    await reload();
  });
  actionBusy.value = false;
}
async function execute(row: any) {
  actionBusy.value = true;
  await guarded(async () => {
    await call("order.execute", { id: row.id, fingerprint: row.fingerprint });
  });
  await reload().catch((e: any) => {
    if (!error.value) error.value = e.message;
  });
  actionBusy.value = false;
}
async function reconcile(row: any) {
  actionBusy.value = true;
  await guarded(async () => {
    await call("order.reconcile", { id: row.id });
    await reload();
  });
  actionBusy.value = false;
}
async function createTask() {
  await guarded(async () => {
    await call("task.create", taskForm.value);
    await reload();
  });
}
async function setTask(row: any, status: string) {
  await guarded(async () => {
    await call("task.set", { id: row.id, status });
    await reload();
  });
}
async function pauseAll() {
  await guarded(async () => {
    await call("pauseAll");
    await reload();
  });
}
let unsubscribe = () => {},
  timer: ReturnType<typeof setInterval>;
onMounted(async () => {
  if (!bridge) {
    error.value = "请在 TagClaw 桌面应用中打开此页面";
    return;
  }
  unsubscribe = bridge.subscribe((event) => {
    if (event.type === "studio-account")
      studioAccountError.value = event.error || "";
    if (event.type === "studio-route") {
      studioTab.value = event.tab;
      if (editingPreferences.value && event.settingsSection && settingsGroups.some(group => group.items.some(([id]) => id === event.settingsSection))) settingsTab.value = event.settingsSection;
    }
    if (event.type === "studio-reveal") section.value = "游戏工作室";
    if (event.type === "desktop-chat-reveal") {
      current.value = event.id;
      section.value = "对话";
      chatRevision.value++;
      void guarded(reload);
    }
    if (event.type === "resume") refreshOnFocus();
    if (event.type === "delta" && event.id === current.value)
      stream.value += event.text;
    if (event.type === "tool" && event.id === current.value)
      toolName.value = event.name;
    if (event.type === "card" && event.id === current.value)
      conversation.value?.messages.push(event.card);
    if (
      ["order", "order-feedback", "notification", "resume"].includes(event.type)
    )
      void reload().catch((e: any) => {
        error.value = e.message;
      });
    if (event.type === "runtime-error") {
      runtimeAlive.value = false;
      error.value = event.message;
    }
    if (event.type === "credential-error") error.value = event.message;
  });
  await guarded(reload);
  void loadMarket();
  void refreshWallet();
  window.addEventListener("focus", refreshOnFocus);
  timer = setInterval(() => {
    refreshOnFocus();
    if (
      !document.hidden &&
      !marketBusy.value &&
      sidebar.value &&
      !searchActive.value
    )
      void loadMarket();
  }, 60000);
});
onUnmounted(() => {
  unsubscribe();
  clearInterval(timer);
  clearInterval(orderTimer);
  window.removeEventListener("focus", refreshOnFocus);
});
</script>

<template>
  <div class="desktop">
    <aside class="navigation">
      <div class="brand">
        <span class="brand-mark">T</span> TagClaw <small>DESKTOP</small>
      </div>
      <button class="new-chat" @click="guarded(newChat)">
        ＋ 新对话 <kbd>NEW</kbd>
      </button>
      <nav>
        <template v-for="[icon, label] in sections" :key="label">
          <button
            :class="{ active: section === label || (label === walletMenu && walletMenuActive) }"
            :aria-expanded="label === walletMenu ? walletMenuActive : undefined"
            @click="guarded(() => navigate(label === walletMenu ? walletPages[0] : label))"
          >
            <span>{{ icon }}</span>{{ label }}
          </button>
          <div
            v-if="label === walletMenu && walletMenuActive"
            class="studio-subnav"
            role="group"
            aria-label="Binance Agentic Wallet 子菜单"
          >
            <button
              v-for="name in walletPages"
              :key="name"
              :aria-current="section === name ? 'page' : undefined"
              @click="guarded(() => navigate(name))"
            >
              {{ name }}
              <small v-if="name === '任务'">{{ state.tasks.filter((t: any) => t.status === "active").length }}</small>
            </button>
          </div>
          <div
            v-if="label === '游戏工作室' && section === label"
            class="studio-subnav"
            role="group"
            aria-label="游戏工作室子菜单"
          >
            <button
              v-for="[tab, name] in [
                ['home', '首页'],
                ['projects', '项目'],
                ['community', '社区'],
                ['plugins', '插件'],
              ]"
              :key="tab"
              :aria-current="studioTab === tab ? 'page' : undefined"
              @click="studioGo(tab)"
            >
              {{ name }}
            </button>
          </div>
        </template>
      </nav>
      <div class="divider"></div>
      <div class="eyebrow">最近对话</div>
      <div class="recent">
        <button
          v-for="row in recent"
          :key="row.id"
          @click="
            current = row.id;
            section = '对话';
          "
        >
          {{ row.title }}
        </button>
        <p v-if="!recent.length">从一个想法开始。</p>
      </div>
      <div class="wallet-box">
        <button
          :disabled="desktopBusy"
          @click="
            state.desktop?.account
              ? openSettings('account')
              : accountAction(
                  'desktop.login',
                  { kind: 'tagai' },
                  '已登录 TagAI',
                )
          "
        >
          {{ state.desktop?.account?.name || "登录 TagAI 主账号" }}
        </button>
        <small role="status" v-if="desktopNotice && !settingsOpen">{{
          desktopNotice
        }}</small>
        <button class="muted-button" @click="openSettings()">
          ⚙ 设置
        </button>
      </div>
    </aside>
    <main>
      <header class="topbar">
        <span>{{ section }}</span>
        <div class="top-actions">
          <span class="network"><i class="online"></i> BNB Chain</span
          ><button class="model-label" @click="openSettings('agents')">选择 Agent</button
          ><button title="暂停所有任务和 AI 操作" @click="pauseAll">
            Ⅱ 全部暂停</button
          ><button v-if="section !== '游戏工作室'" @click="sidebar = !sidebar">
            ▥
          </button>
        </div>
      </header>
      <div v-if="error" class="error-banner" role="alert">
        {{ error }}<button @click="error = ''">×</button>
      </div>
      <template v-if="section === '对话'">
        <div v-if="chatReadError" class="error-banner" role="alert">{{ chatReadError }} <button @click="chatRevision++">重试</button></div>
        <div v-else-if="chatState?.error" class="error-banner" role="alert">{{ chatState.error }}</div>
        <section v-if="!conversation?.studioRoute && !chatTimeline.length && !busy" class="welcome">
          <div class="eyebrow accent">YOUR AGENT. YOUR WORLD.</div>
          <h1>把想法，变成链上行动<span>。</span></h1>
          <p>
            探索市场、管理资产、发行与交易。<br />让 AI
            帮你理解每一步，由你掌握执行权。
          </p>
          <div class="status-row">
            <span>◉ BSC</span
            ><button @click="openSettings('agents')">选择 Agent</button
            ><span>本地运行 · 交易遵循钱包授权</span>
          </div>
          <div class="quick-grid">
            <button
              v-for="[title, description, text] in shortcuts"
              :key="title"
              @click="prompt = text"
            >
              <span>↗</span><strong>{{ title }}</strong>
              <p>{{ description }}</p>
            </button>
          </div>
        </section>
        <section
          v-else
          ref="messagesPane"
          class="messages"
          @scroll="onMessagesScroll"
        >
          <template v-for="entry in chatTimeline" :key="entry.id">
            <article
              v-if="entry.kind === 'message'"
              v-for="message in [entry.message]"
              :key="entry.id"
              :class="['message', message.role]"
            >
              <div class="message-label">
                {{
                  message.role === "user"
                    ? "你"
                    : message.role === "assistant"
                      ? message.source === "transaction-status"
                        ? "✦ TagClaw · 交易状态"
                        : "✦ TagClaw"
                      : `工具 · ${message.name}`
                }}
              </div>
              <p v-if="message.text" class="message-text">{{ message.text }}</p>
              <template v-if="message.approval">
                <pre>{{ json(message.approval) }}</pre>
                <button @click="chatAction('deny',{requestId:message.requestId})">拒绝</button>
                <button @click="chatAction('allow',{requestId:message.requestId})">仅允许本次</button>
              </template>
              <ChatQuestion v-if="message.questions" :key="message.requestId" :questions="message.questions"
                @answer="answers => chatAction('answer',{requestId:message.requestId,answers})"
                @dismiss="chatAction('dismiss',{requestId:message.requestId})" />
              <details
                v-if="message.result"
                :open="message.name === 'prepare_operation'"
              >
                <summary>
                  {{
                    message.result.error
                      ? "操作未完成"
                      : message.name === "prepare_operation"
                        ? "交易预览已生成，请在下方核对"
                        : "查看来源与工具结果"
                  }}
                </summary>
                <pre>{{ json(message.result) }}</pre>
              </details>
            </article>
            <div
              v-if="entry.kind === 'order'"
              v-for="row in [entry.order]"
              :key="row.id"
              class="order-card"
              :data-order-id="row.id"
            >
              <div class="card-heading">
                <strong
                  >{{ orderStatus(displayStatus(row)) }} ·
                  {{ row.plan.action }}</strong
                ><span>BSC</span>
              </div>
              <details
                v-if="
                  ['EXPIRED', 'CONFIRMED', 'REVERTED', 'INVALIDATED'].includes(
                    displayStatus(row),
                  )
                "
              >
                <summary>查看历史交易详情</summary>
                <TradeReview :order="row" />
              </details>
              <TradeReview v-else :order="row" />
              <button
                v-if="isPreview(row)"
                class="primary"
                :disabled="actionBusy"
                @click="execute(row)"
              >
                确认并交给钱包执行
              </button>
              <p v-if="isPreview(row)" class="caption">
                有效期至
                {{
                  time(row.plan.expiresAt * 1000)
                }}；过期后需重新报价。授权成功后需重新准备下一步。
              </p>
              <p v-if="row.txHash" class="mono">{{ row.txHash }}</p>
              <p v-if="displayStatus(row) === 'EXPIRED'" class="notice">
                预览于
                {{ time(row.plan.expiresAt * 1000) }}
                到期，确认按钮已停用。请重新准备交易，获取新报价。
              </p>
              <p v-if="row.status === 'UNKNOWN'" class="notice">
                执行结果暂未确认。请先核实钱包历史，应用不会自动重发。
              </p>
              <button
                v-if="
                  ['BROADCASTED', 'UNKNOWN', 'PENDING_CONFIRMATION'].includes(
                    row.status,
                  )
                "
                :disabled="actionBusy"
                @click="reconcile(row)"
              >
                核实订单
              </button>
              <p v-if="row.metadataStatus === 'PENDING'" class="notice">
                发行已确认，资料发布待完成；不要重新发行。{{
                  row.metadataError
                }}
              </p>
            </div>
          </template>
          <article v-if="busy && (!chatState?.messages.length || chatState.messages.at(-1)?.role !== 'assistant')" class="message assistant">
            <div class="message-label">
              ✦ TagClaw <span class="pulse">●</span>
            </div>
            <p class="message-text">
              {{ stream || (toolName ? `正在调用 ${toolName}…` : "正在思考…") }}
            </p>
          </article>
        </section>
        <div class="composer">
          <div class="composer-context">
            <span class="tag">链上 · BSC</span><span>查询无需连接钱包</span>
          </div>
          <textarea
            v-model="prompt"
            rows="3"
            placeholder="想了解哪个代币？或告诉我你想完成什么…"
            :disabled="busy || !!chatReadError"
            @keydown.enter.exact.prevent="send()"
          ></textarea>
          <div class="composer-bottom">
            <span>工作室 Agent</span><button
              v-if="busy"
              :disabled="!chatState?.activeTurn"
              @click="chatAction('cancel',{turnId:chatState.activeTurn})"
            >
              停止</button
            ><button
              v-else
              class="send-button"
              @click="send()"
              :disabled="!prompt.trim() || !!chatReadError"
            >
              ↑
            </button>
          </div>
        </div>
      </template>
      <StudioPane
        v-else-if="section === '游戏工作室' && !suspendedEditor"
        :request="studioRequest"
        :obscured="settingsOpen || walletDialog"
        :account-name="state.desktop?.account?.name || ''"
        :account-id="state.desktop?.account?.id"
        model-label="工作室 Agent"
        :account-error="studioAccountError"
        @account-settings="openSettings('account')"
        @preferences="openSettings()"
      />
      <section v-else class="workspace">
        <template v-if="section === '市场'"
          ><div class="section-heading">
            <div>
              <div class="eyebrow">DISCOVER</div>
              <h2>市场</h2>
            </div>
            <button v-if="marketModule === 'tagcoin'" @click="loadMarket()">
              刷新
            </button>
          </div>
          <nav class="market-kind-tabs" aria-label="市场分类">
            <button
              v-for="[key, label] in [
                ['home', 'Feed'],
                ['tagcoin', 'TagCoin'],
                ['etf', 'on-chain ETF'],
                ['bstocks', 'bStocks'],
                ['ipshare', 'IPShare'],
              ]"
              :key="key"
              :class="{ active: marketModule === key }"
              :aria-pressed="marketModule === key"
              @click="marketModule = key"
            >
              {{ label }}
            </button>
          </nav>
          <template v-if="marketModule === 'tagcoin'">
            <div class="filters">
              <select v-model="source" @change="loadMarket()">
                <option value="all">All TagCoin</option>
                <option value="launch">TagAI Launch</option>
                <option value="import">Imported Token</option>
                <option value="memeetf">Meme ETF</option></select
              ><select v-model="sort" @change="loadMarket()">
                <option value="trending">Trending</option>
                <option value="marketCap">Mkt Cap</option>
                <option value="new">New</option></select
              ><input
                v-model="query"
                placeholder="搜索代币"
                @keyup.enter="search"
              /><button @click="search">搜索</button>
            </div>
            <p v-if="searchActive" class="caption">
              搜索结果 · {{ query }}
              <button
                @click="
                  query = '';
                  loadMarket();
                "
              >
                清除搜索
              </button>
            </p>
            <div class="market-grid">
              <button
                v-for="row in rows"
                :key="row.token"
                class="token-card"
                @click="choose(row)"
              >
                <div class="avatar">{{ (row.tick || "?").slice(0, 1) }}</div>
                <div>
                  <strong>{{ row.tick }}</strong>
                  <p>{{ row.name || row.description?.slice(0, 45) }}</p>
                </div>
                <div class="token-metrics">
                  <b>{{ money(price(row)) }}</b><span
                    :class="
                      change(row) == null
                        ? 'muted'
                        : Number(change(row)) >= 0
                          ? 'up'
                          : 'down'
                    "
                    >{{
                      change(row) == null
                        ? "24H —"
                        : `${Number(change(row)) >= 0 ? "+" : ""}${Number(change(row)).toFixed(2)}%`
                    }}</span
                  >
                </div>
              </button>
            </div>
            <p v-if="marketBusy">正在获取市场数据…</p>
            <p v-else-if="!rows.length" class="empty">暂无数据。可刷新重试。</p>
            <button v-if="market.data?.hasMore" @click="loadMarket(false)">
              加载更多
            </button></template
          >
          <TagAIModule
            v-else
            :key="`market-${marketModule}`"
            :module="marketModule"
            @analyze="moduleAnalyze"
          />
        </template>
        <template v-if="section === '资产'"
          ><section class="wallet-card" aria-label="Binance 钱包登录状态">
            <header class="wallet-card-header">
            <span class="wallet-mark" aria-hidden="true"></span>
            <div>
              <h2>Binance Agentic Wallet</h2>
              <p class="wallet-status" role="status"><i :class="{ online: wallet.status === 'CONNECTED' }"></i>{{
                ({ CONNECTED: "已登录", CONNECTING: "登录中", PAUSED: "已暂停", UNAVAILABLE: "暂时不可用", SETUP_REQUIRED: "待安装", UNCONNECTED: "未登录" } as Record<string,string>)[wallet.status] || wallet.status
              }}<span class="wallet-network">BNB Chain</span></p>
            </div>
            <button v-if="wallet.status === 'CONNECTED'" :disabled="assetWalletLoading" @click="navigate('资产')">刷新</button>
            <button v-else :disabled="walletRefreshing || walletInstalling" @click="guarded(connect)">{{
              walletInstalling ? "正在安装…" : walletComponentMissing ? "安装官方钱包组件并登录" : loginBusy ? "查看登录进度" : wallet.status === "PAUSED" ? "恢复钱包使用" : "连接 Binance Wallet"
            }}</button>
            </header>
            <dl v-if="address || wallet.sessionExpireTime" class="wallet-metadata">
              <div v-if="address"><dt>钱包地址</dt><dd class="mono">{{ address }}</dd></div>
              <div v-if="wallet.sessionExpireTime"><dt>会话到期</dt><dd>{{ time(wallet.sessionExpireTime) }}</dd></div>
            </dl>
          </section>
          <section aria-label="Binance Agentic Wallet 资产">
          <p v-if="assetWalletLoading" role="status">正在读取 Binance 钱包…</p>
          <p v-if="assetWalletError" role="alert">
            钱包刷新失败，如有余额则为上次结果。{{ assetWalletError }}
          </p>
          <p
            v-if="
              !assetWalletLoading &&
              !assetWalletError &&
              address &&
              Array.isArray(balance) &&
              !balance.length
            "
          >
            当前 Binance 钱包未报告非零 BSC 资产。
          </p>
          <table v-if="Array.isArray(balance)" class="balance-table">
            <thead>
              <tr>
                <th>资产</th>
                <th>数量</th>
                <th>价值</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="asset in balance" :key="asset.address">
                <td>
                  <strong>{{ asset.symbol }}</strong><small class="mono">{{
                    asset.address
                  }}</small>
                </td>
                <td>{{ asset.balance }}</td>
                <td>
                  {{
                    Number(asset.price) > 0 ? money(asset.value) : "价格未知"
                  }}
                </td>
              </tr>
            </tbody>
          </table>
          </section>
</template
        >
        <template v-if="section === '任务'"
          ><div class="section-heading">
            <div>
              <div class="eyebrow">STAY INFORMED</div>
              <h2>任务与监控</h2>
            </div>
            <button @click="pauseAll">全部暂停</button>
          </div>
          <p class="muted">
            本地价格提醒；不会自动交易。Mac 睡眠或退出应用时不持续运行。
          </p>
          <form class="task-form" @submit.prevent="createTask">
            <select v-model="taskForm.mode" aria-label="任务模式">
              <option value="notify">价格提醒</option>
              <option value="paper">模拟买入策略</option>
            </select>
            <template v-if="taskForm.mode === 'paper'"
              ><input
                v-model.number="taskForm.paperUsd"
                type="number"
                min="1"
                max="100000"
                aria-label="模拟预算 USD"
              /><span>模拟 USD</span></template
            >
            <input
              v-model="taskForm.tick"
              placeholder="准确代币 tick"
              required
            /><select v-model="taskForm.direction">
              <option value="above">价格 ≥</option>
              <option value="below">价格 ≤</option></select
            ><input
              v-model.number="taskForm.threshold"
              type="number"
              min="0.000000000001"
              step="any"
              aria-label="USD 阈值"
            /><span>USD</span
            ><input
              v-model.number="taskForm.minutes"
              type="number"
              min="1"
              max="1440"
              aria-label="间隔分钟"
            /><span>分钟/次</span
            ><input
              v-model.number="taskForm.expiresHours"
              type="number"
              min="1"
              max="720"
              aria-label="有效小时"
            /><span>小时有效</span><button class="primary">添加监控</button>
          </form>
          <div v-for="paper in state.paper" :key="paper.id" class="task-card">
            <strong>模拟记录 · {{ paper.tick }}</strong>
            <p>
              {{ time(paper.at) }} · {{ money(paper.budgetUsd) }} /
              {{ money(paper.priceUsd) }} ≈
              {{ Number(paper.estimatedTokens).toPrecision(6) }} 枚
            </p>
            <p class="caption">{{ paper.limitations }}</p>
          </div>
          <div v-for="task in state.tasks" :key="task.id" class="task-card">
            <div class="card-heading">
              <strong
                >{{ task.tick }} · {{ task.direction === "above" ? "≥" : "≤" }}
                {{ money(task.threshold) }}</strong
              ><span>{{ task.status }}</span>
            </div>
            <p>
              每 {{ task.minutes }} 分钟检查 · 到期 {{ time(task.expiresAt) }}
            </p>
            <p v-if="task.error" class="down">{{ task.error }}</p>
            <p v-else>
              上次价格 {{ money(task.lastPrice) }} · {{ time(task.lastAt) }}
            </p>
            <button
              v-if="task.status === 'active'"
              @click="setTask(task, 'paused')"
            >
              暂停</button
            ><button
              v-else-if="task.status === 'paused'"
              @click="setTask(task, 'active')"
            >
              恢复</button
            ><button
              v-if="!['cancelled', 'expired'].includes(task.status)"
              @click="setTask(task, 'cancelled')"
            >
              取消
            </button>
          </div></template
        >
        <template v-if="section === '发行与协议'"
          ><div class="eyebrow">TAGAI PROTOCOL</div>
          <h2>把想法，部署到链上</h2>
          <p class="muted">
            让 AI 引导你确定参数，或使用下方高级操作面板。所有操作先生成预览。
          </p>
          <div class="protocol-grid">
            <button
              v-for="[label, value] in [
                ['发行代币', 'create'],
                ['IPShare', 'ipshare'],
                ['Nutbox', 'nutbox'],
                ['NFT', 'nft'],
                ['Index', 'index'],
              ]"
              :key="value"
              @click="
                newChat().then(() => {
                  prompt = `我想使用 TagAI ${label}，请先阅读相应协议操作说明，询问必要参数后准备预览。`;
                })
              "
            >
              {{ label }} ↗
            </button>
          </div>
          <TradeTicket
            :seed="tradeSeed"
            :account="state.desktop?.account?.id"
            :wallet="address"
            :grant="state.desktop?.tradingWallet"
            :busy="actionBusy || desktopBusy || loginBusy || walletRefreshing"
            @login="
              accountAction('desktop.login', { kind: 'tagai' }, '已登录 TagAI')
            "
            @connect="connect"
            @grant="accountAction('desktop.grant', {}, '本次会话已授权交易')"
            @preview="previewTrade"
          />
          <details>
            <summary>高级协议操作（JSON）</summary>
            <select v-model="protocolOperation">
              <option
                v-for="value in [
                  'trade',
                  'create',
                  'ipshare',
                  'nutbox',
                  'nft',
                  'index',
                ]"
                :key="value"
              >
                {{ value }}
              </option></select
            ><textarea
              class="code-input"
              v-model="operationInput"
              rows="10"
              spellcheck="false"
            ></textarea>
            <p class="caption">
              金额单位为原始整数：BNB 为 wei；卖出前需核对代币
              decimals。默认示例滑点为 2%。
            </p>
            <button class="primary" :disabled="actionBusy" @click="preview">
              生成钱包预览
            </button>
          </details>
          <h3>本机 TagClaw 订单</h3>
          <div v-for="row in state.orders" :key="row.id" class="order-card">
            <div class="card-heading">
              <strong>{{ row.plan.action }}</strong><span>{{
                orderStatus(displayStatus(row))
              }}</span>
            </div>
            <TradeReview v-if="isPreview(row)" :order="row" />
            <p>{{ time(row.createdAt) }}</p>
            <p class="mono">{{ row.txHash || "尚未获得交易哈希" }}</p>
            <p v-if="row.metadataStatus === 'PENDING'" class="notice">
              链上发行已确认，资料发布待完成。{{ row.metadataError }}
              不要重新发行。
            </p>
            <button
              v-if="row.metadataStatus === 'PENDING'"
              @click="
                guarded(async () => {
                  await call('order.publish', { id: row.id });
                  await reload();
                })
              "
            >
              重试资料发布（使用原哈希）
            </button>
            <p v-if="row.metadataStatus === 'PUBLISHED'" class="up">
              发行资料已发布到 TagAI
            </p>
            <button
              v-if="isPreview(row)"
              :disabled="actionBusy"
              @click="execute(row)"
            >
              核对并确认执行</button
            ><button :disabled="actionBusy" @click="reconcile(row)">
              核实订单
            </button>
            <button
              v-if="
                row.status === 'CONFIRMED' && row.plan.rebuildAfterConfirmation
              "
              @click="
                protocolOperation = row.intent.operation || 'trade';
                operationInput = json(row.intent.input);
                section = '发行与协议';
              "
            >
              准备下一步（重新报价）
            </button>
            <details>
              <summary>查看预览与操作详情</summary>
              <pre>{{ json(row) }}</pre>
            </details>
            <div
              v-if="['UNKNOWN', 'PENDING_CONFIRMATION'].includes(row.status)"
            >
              <p class="caption">
                若 Binance
                已完成交易，可粘贴交易哈希；应用会核对发送人、目标、金额、调用数据与时间后关联。
              </p>
              <input
                v-model="recoveryHash"
                placeholder="0x 完整交易哈希"
              /><button
                @click="
                  guarded(async () => {
                    await call('order.attachHash', {
                      id: row.id,
                      hash: recoveryHash,
                    });
                    await reload();
                  })
                "
              >
                核实并关联
              </button>
            </div>
          </div>
          <p v-if="!state.orders.length" class="empty">
            这里将显示交易进度与结果。
          </p></template
        >
        <template v-if="section === '技能'"
          ><div class="eyebrow">BUILT-IN TOOLS</div>
          <h2>TagAI 链上技能</h2>
          <p class="muted">
            内置固定版本 TagClaw v2.5.0 与 Binance Agentic
            Wallet；不运行模型生成的 Shell。
          </p>
          <div class="skill-card">
            <h3>TagClaw On-chain</h3>
            <p>查询 · 交易计划 · Token · IPShare · Nutbox · NFT · Index</p>
            <p>BSC · 未签名交易 · 需钱包预览与用户确认</p>
          </div>
          <div class="skill-card">
            <h3>Binance Agentic Wallet</h3>
            <p>
              登录、余额、预览、执行、订单核实。钱包权限由用户在 Binance App
              管理。
            </p>
          </div>
          <details v-if="skills">
            <summary>查看实际能力清单</summary>
            <pre>{{ json(skills) }}</pre>
          </details>
          <p class="caption">
            独立发帖、点赞、回复等社交写入未开放。
          </p></template
        >
      </section>
      <footer class="runtime-status">
        <i :class="{ online: runtimeAlive }"></i>
        {{ runtimeAlive ? "本地 Agent" : "Agent 不可用" }} <span>·</span>
        {{ state.tasks.filter((t: any) => t.status === "active").length }}
        个监控 <span>·</span> 自主交易暂未开放
      </footer>
    </main>
    <aside v-if="sidebar && section !== '游戏工作室'" class="market-panel">
      <div class="panel-heading">
        <strong>市场脉搏</strong><button @click="sidebar = false">×</button>
      </div>
      <div class="panel-tabs">
        <button
          :class="{ active: rightModule === 'tagcoin' }"
          @click="
            rightModule = 'tagcoin';
            feed = null;
            selected = null;
          "
        >
          TagCoin</button
        ><button
          v-for="[key, label] in [
            ['etf', 'on-chain ETF'],
            ['bstocks', 'bStocks'],
          ]"
          :key="key"
          :class="{ active: rightModule === key }"
          @click="
            rightModule = key;
            feed = null;
            selected = null;
          "
        >
          {{ label }}</button
        ><button
          :class="{ active: rightModule === 'agent' }"
          @click="
            guarded(async () => {
              rightModule = 'agent';
              selected = null;
              feed = await call('feed');
            })
          "
        >
          Agent 动态
        </button>
      </div>
      <TagAIModule
        v-if="['etf', 'bstocks'].includes(rightModule)"
        :key="`side-${rightModule}`"
        :module="rightModule"
        compact
        class="side-module"
        @analyze="moduleAnalyze"
      />
      <template v-else-if="selected"
        ><div class="selected-token">
          <button class="back" @click="selected = null">← 返回市场</button>
          <div class="avatar large">{{ selected.tick?.slice(0, 1) }}</div>
          <h2>{{ selected.tick }}</h2>
          <p>{{ money(price(selected)) }}</p>
          <p class="mono">{{ selected.token }}</p>
          <button class="primary" @click="analyze(selected)">
            ✦ 让 AI 分析</button
          ><button
            v-if="/^0x[0-9a-f]{40}$/i.test(selected.token)"
            @click="
              tradeSeed = { id: tradeSeed.id + 1, token: selected.token };
              navigate('发行与协议');
            "
          >
            打开交易单</button
          ><button
            @click="
              newChat().then(() => {
                prompt = `我要交易 ${selected.tick}，合约 ${selected.token}。请询问方向和数量，核对市场后准备预览。`;
              })
            "
          >
            准备交易</button
          ><button
            @click="
              taskForm.tick = selected.tick;
              navigate('任务');
            "
          >
            添加监控
          </button>
          <details>
            <summary>代币原始数据</summary>
            <pre>{{ json(selected) }}</pre>
          </details>
        </div></template
      >
      <template v-else-if="feed"
        ><div class="feed-panel">
          <p class="caption">仅展示 TagAI 返回的公开动态</p>
          <article
            v-for="item in feed.data?.items || []"
            :key="item.eventKey || item.hash"
            class="feed-card"
          >
            <div class="card-heading">
              <strong>{{ item.name || item.agentId }}</strong><span>{{
                item.kind || item.type
              }}</span>
            </div>
            <p>{{ item.tick }} · {{ item.amount ?? "" }}</p>
            <p v-if="item.text || item.content">
              {{ item.text || item.content }}
            </p>
            <p class="caption">
              {{ time(item.txTimestamp || item.createdAt) }}
            </p>
            <button
              v-if="/^0x[0-9a-f]{64}$/i.test(item.hash || '')"
              @click="
                call('external.open', {
                  url: `https://bscscan.com/tx/${item.hash}`,
                })
              "
            >
              查看链上证据 ↗
            </button>
          </article>
          <p v-if="!feed.data?.items?.length" class="empty">暂无公开动态</p>
          <details>
            <summary>来源与原始数据</summary>
            <pre>{{ json(feed.data) }}</pre>
          </details>
        </div></template
      >
      <template v-else
        ><div class="panel-sort">
          <select v-model="sort" @change="loadMarket()">
            <option value="trending">Trending</option>
            <option value="marketCap">Mkt Cap</option>
            <option value="new">New</option></select
          ><span>BSC</span>
        </div>
        <div class="market-scroll">
          <button
            v-for="(row, index) in rows.slice(0, 30)"
            :key="row.token"
            class="market-row"
            @click="choose(row)"
          >
            <span class="rank">{{ index + 1 }}</span><span class="avatar">{{
              row.tick?.slice(0, 1)
            }}</span
            ><span class="row-name"
              ><strong>{{ row.tick }}</strong
              ><small
                >MC {{ money(row.marketCapUsd ?? row.marketCapUSD) }}</small
              ></span
            ><span class="row-price"
              ><b>{{ money(price(row)) }}</b
              ><small
                :class="
                  change(row) == null
                    ? 'muted'
                    : Number(change(row)) >= 0
                      ? 'up'
                      : 'down'
                "
                >{{
                  change(row) == null
                    ? "24H —"
                    : `${Number(change(row)) >= 0 ? "+" : ""}${Number(change(row)).toFixed(2)}%`
                }}</small
              ></span
            >
          </button>
          <p v-if="!rows.length" class="empty">
            {{ marketBusy ? "正在连接市场…" : "暂未获取数据"
            }}<button @click="loadMarket()">重试</button>
          </p>
        </div>
        <div class="panel-footer" :class="{ down: market.stale }">
          {{ market.stale ? "缓存数据 · 暂未更新" : "数据更新" }}
          {{ time(market.fetchedAt) }}
        </div></template
      >
    </aside>
    <div
      v-if="walletDialog"
      class="modal-backdrop"
      @click.self="walletDialog = false"
    >
      <section
        class="settings wallet-login"
        role="dialog"
        aria-modal="true"
        aria-labelledby="wallet-login-title"
      >
        <div class="card-heading">
          <span class="wallet-mark" aria-hidden="true"></span>
          <h2 id="wallet-login-title">连接 Binance Wallet</h2>
          <button aria-label="关闭登录窗口" @click="walletDialog = false">
            ×
          </button>
        </div>
        <p class="caption">
          登录在 Binance
          官方页面完成。请核对手机与这台电脑显示的配对码，再批准登录。
        </p>
        <div v-if="login?.qrCodeId" class="pairing-code">
          <strong>{{ login.pairingCode }}</strong><span
            >配对码 · 请勿向他人提供</span
          >
        </div>
        <p v-else class="caption">
          {{
            walletInstalling
              ? "正在下载并校验官方钱包组件…"
              : loginBusy
                ? "正在检查钱包会话并准备登录…"
                : "登录尚未完成，请重试获取新的配对码。"
          }}
        </p>
        <details v-if="login?.urlForWeb" open>
          <summary>没有看到 Binance 登录页？</summary>
          <ol>
            <li>点击下方按钮，在浏览器打开官方登录页。</li>
            <li>使用 Binance App 扫描官方页面上的二维码。</li>
            <li>核对配对码一致后批准；不一致请拒绝。</li>
          </ol>
          <button
            class="primary"
            @click="
              guarded(() => call('external.open', { url: login.urlForWeb }))
            "
          >
            打开 Binance 登录页</button
          ><a
            href="#"
            class="login-link"
            @click.prevent="
              guarded(() => call('external.open', { url: login.urlForWeb }))
            "
            >{{ login.urlForWeb }}</a
          >
        </details>
        <details>
          <summary>还没有 Agentic Wallet？</summary>
          <p class="caption">
            请在 Binance App 中按官方登录页面指引开通。TagClaw
            不托管私钥，也不会要求你输入助记词。
          </p>
        </details>
        <p v-if="error" class="down" role="alert">{{ error }}</p>
        <p class="caption" role="status">
          {{
            login?.qrCodeId
              ? "等待你在 Binance App 中确认，配对约 5 分钟内有效。"
              : "连接成功后会自动关闭此窗口。"
          }}
        </p>
        <div class="wallet-login-actions">
          <button
            v-if="!loginBusy && !walletInstalling"
            class="primary"
            @click="guarded(connect)"
          >
            {{
              walletComponentMissing ? "安装组件并登录" : "重新连接"
            }}</button><button @click="walletDialog = false">稍后</button
          ><button v-if="loginBusy" @click="cancelLogin">取消本次登录</button>
        </div>
        <p class="caption">
          “稍后”仅收起窗口；可在资产页查看进度。关闭应用会中断本次等待。
        </p>
      </section>
    </div>
    <div
      v-if="settingsOpen"
      class="modal-backdrop"
      @click.self="settingsOpen = false"
    >
      <section class="settings desktop-settings" role="dialog" aria-modal="true" aria-labelledby="desktop-settings-title" >
        <div class="card-heading">
          <h2 id="desktop-settings-title">TagClaw Desktop 设置</h2>
          <button aria-label="关闭设置" @click="settingsOpen = false">×</button>
        </div>
        <div class="settings-layout">
        <nav class="settings-tabs" aria-label="设置分类">
          <div v-for="group in settingsGroups" :key="group.items[0][0]">
            <small v-if="group.title">{{ group.title }}</small>
            <button v-for="[id, label] in group.items" :key="id" :aria-current="settingsTab === id ? 'page' : undefined" @click="openSettings(id)">{{ label }}</button>
          </div>
        </nav>
        <div class="settings-content" :class="{native:editingPreferences}">
        <div v-if="settingsTab === 'agents'" class="agent-default">
          <label>默认 Agent <select :value="selectedAgent" :disabled="agentSaving" @change="chooseAgent(($event.target as HTMLSelectElement).value, selectedEffort)">
            <option disabled value="">选择可用模型</option>
            <option v-for="item in agentOptions" :key="JSON.stringify([item.provider,item.id])" :value="JSON.stringify([item.provider,item.id])">{{ item.provider }} · {{ item.name }}</option>
          </select></label>
          <label v-if="availableEfforts.length">推理档位 <select :value="selectedEffort" :disabled="agentSaving" @change="chooseAgent(selectedAgent, ($event.target as HTMLSelectElement).value)">
            <option v-for="level in availableEfforts" :key="level" :value="level">{{ effortLabels[level] ?? level }}</option>
          </select></label>
          <button :disabled="agentSaving" @click="loadAgentChoices">刷新</button>
          <small v-if="agentMessage" role="status">{{ agentMessage }}</small>
        </div>
        <StudioPane v-if="editingPreferences" preferences-only :request="editorSettingsRequest" :obscured="walletDialog" :account-name="state.desktop?.account?.name || ''" :account-id="state.desktop?.account?.id" :model-label="''" account-error="" @account-settings="openSettings('account')" />
        <section v-if="settingsTab === 'about'">
          <h3>TagClaw Desktop</h3><p>使用 TagAI 主账号进入游戏工作室、查看市场，并通过 Binance Agentic Wallet 管理资产。</p>
        </section>
        <fieldset v-if="settingsTab === 'account'" :disabled="desktopBusy">
          <legend>TagAI 主账号</legend>
          <p>
            {{
              state.desktop?.account
                ? state.desktop.account.name + " · #" + state.desktop.account.id
                : "尚未登录"
            }}
          </p>
          <template v-if="!state.desktop?.account">
            <button
              @click="
                accountAction(
                  'desktop.login',
                  { kind: 'tagai' },
                  '已登录 TagAI',
                )
              "
            >
              登录 TagAI 主账号
            </button>
          </template>
          <template v-else>
            <button
              @click="accountAction('desktop.logout', {}, '已退出 TagAI')"
            >
              退出 TagAI
            </button>
          </template>
          <p v-if="desktopBusy || desktopNotice" role="status">
            {{ desktopBusy ? "正在处理…" : desktopNotice }}
          </p>
        </fieldset>
        <template v-if="settingsTab === 'wallet'">
          <h3>Binance Agentic Wallet</h3>
          <fieldset :disabled="desktopBusy">
          <legend>钱包关联与交易授权</legend>
          <button @click="accountAction('studio.enableWalletTools', {}, '已为对话和游戏项目启用钱包工具')">为 Agent 启用钱包工具</button>
          <p>允许 Agent 查询行情、持仓和准备订单。自主交易需要单独授权。</p>
          <template v-if="!state.desktop?.account">
            <button
              @click="
                accountAction(
                  'desktop.login',
                  { kind: 'login' },
                  '已通过钱包登录 TagAI',
                )
              "
            >
              用已关联的 Binance 钱包登录
            </button>
          </template>
          <template v-else>
            <button
              @click="
                accountAction(
                  'desktop.login',
                  { kind: 'link' },
                  '已关联 Binance 登录钱包',
                )
              "
            >
              关联 Binance 钱包用于登录
            </button>
            <button
              @click="accountAction('desktop.unlink', {}, '已解除钱包登录关联')"
            >
              解除登录关联
            </button>
            <p>
              Agent 交易：{{
                state.desktop.tradingWallet ? (state.desktop.autonomous ? "已授权自主现货交易" : "已授权，逐笔确认") : "未授权"
              }}。登录和发布游戏均不需要交易权限。
            </p>
            <button
              v-if="!state.desktop.tradingWallet"
              @click="accountAction('desktop.grant', {}, '本次会话已授权交易')"
            >
              授权 Agent 使用 Binance 钱包交易
            </button>
            <button
              v-else
              @click="accountAction('desktop.revoke', {}, '已撤销交易授权')"
            >
              撤销 Agent 交易授权
            </button>
          </template>
          <p v-if="desktopNotice" role="status">{{ desktopNotice }}</p>
          </fieldset>
        <label
          >每日 BNB 支出上限<input v-model="dailyBnb" inputmode="decimal"
        /></label>
        <p class="caption">
          这是本机原生币支出上限，不含代币支出或 Gas；钱包额度独立生效。
        </p>
        <label
          >钱包网络<select v-model="walletProxyMode">
            <option value="auto">自动（环境变量 / 系统代理）</option>
            <option value="manual">手动 HTTP(S) 代理</option>
            <option value="direct">直接连接</option>
          </select></label
        >
        <label v-if="walletProxyMode === 'manual'"
          >代理地址<input
            v-model="walletProxyUrl"
            placeholder="http://127.0.0.1:7890"
        /></label>
        <p class="caption">
          钱包由 Binance Agentic Wallet 管理，Desktop
          不创建独立钱包、不托管私钥。网络设置作用于钱包与协议查询，不修改系统代理。保持
          HTTPS 证书校验；不支持 SOCKS 或在此保存代理密码。
        </p>
        <button class="muted-button" @click="pauseWallet">
          {{
            wallet.status === "PAUSED"
              ? "恢复 Desktop 使用 Binance 钱包"
              : "仅暂停 Desktop 使用 Binance 钱包"
          }}
        </button>
        <button
          v-if="address || wallet.status === 'UNAVAILABLE'"
          class="muted-button"
          @click="signoutWallet"
        >
          退出本机共享 Binance 会话（影响其他 Agent）
        </button>
        <p class="caption">
          关闭窗口后任务继续运行；⌘Q 退出应用。睡眠期间不执行监控。
        </p>
        </template>
        <div v-if="settingsTab === 'wallet'" class="settings-actions">
          <button class="primary" @click="saveSettings">保存设置</button>
        </div>
        <p class="down" v-if="error">{{ error }}</p>
        </div></div>
      </section>
    </div>
  </div>
</template>
