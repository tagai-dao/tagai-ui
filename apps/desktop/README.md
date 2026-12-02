# TagClaw Desktop · v0.1

独立的 macOS / BSC 桌面客户端。首页为侧栏、AI 工作区、可收起市场栏；公开市场无需模型或钱包登录。主站不加载本目录，不改变主站构建。

## 本地开发

需要 macOS、普通 Node >=22.13、npm，以及网络访问 npm / Electron 下载站。钱包优先复用可用的官方 CLI / 会话；缺少 CLI 时，点击“安装官方钱包组件并登录”，应用从官方 npm registry 下载固定的 `@binance/agentic-wallet@1.12.1` 到用户数据目录 `wallet-component`，然后继续官方配对登录。不会全局安装或后台自动升级；安装失败可以重试。进入本目录运行，不能在主站目录安装这些依赖。

```sh
npm ci
npm run build
npm start
```

开发时一个终端 `npm run dev` 持续构建，另一个终端 `npm start`。窗口刷新读取本地构建，不加载远程网页。`npm run test:electron` 启动隔离用户目录进行真实 Electron 测试；不会登录钱包、保存真实 API Key 或发交易。

```sh
npm test
npm run test:electron
npm run test:wallet-ui
npm run package:dir
npm run package:mac
```

产物为 `release/mac-arm64/TagClaw.app` 和 `release/` 下的 DMG / ZIP。首版构建 Apple Silicon。Intel 需在相应环境单独构建和验证，不能据此声称已支持。

## 使用

本机非商业内测可用 `npm run package:local-codex` 生成独立的 `release/local-codex/mac-arm64/TagClaw.app`。在“模型与设置 → 提供商”选择“本机 Codex · ChatGPT 订阅”，保存后发消息。自动发现 PATH 中的 CLI 及 ChatGPT / Codex Desktop 自带的运行程序，通过官方接口检查现有 ChatGPT 登录。TagClaw 不读取登录文件，不共享 Codex 对话历史，不自动登录、注销、安装或更新，也不在额度耗尽时切换到付费 API。API Key 模式保持独立。

订阅模式启用 Codex 动态工具所需的 `code_mode_host`，工具即时加载；Shell、外部 MCP、插件和交易执行工具仍禁用。关闭宿主会出现“能聊天但不能调用钱包”的情况。2026-12-01 已实测真实订阅模型 → `wallet_balance` → 官方钱包 CLI 查询闭环，返回 6 项持仓，无工具错误；此验证不代表实盘交易验收。

钱包连接使用独立配对弹窗展示配对码、官方链接和操作步骤；“稍后”收起弹窗但保留等待，可从侧栏重新打开。聊天中用户消息靠右，AI 和工具结果靠左。

此适配器使用本机 stdio app-server、临时会话和应用自己的工具列表；禁止 shell、外部 MCP、插件和环境访问。钱包交易执行不作为模型工具。默认发行包不启用本机订阅；不能将其部署为商业或托管服务。独立的“使用 ChatGPT 登录”需按发行方式另行接入，不是本机 CLI 会话复用。参考：[官方 App Server 认证边界](https://learn.chatgpt.com/docs/app-server#auth-endpoints)、[官方订阅授权流程](https://developers.openai.com/siwc/token-sharing-open-source)。

验证打包后的实联：设置 `TAGCLAW_EXECUTABLE` 为上述包的 `Contents/MacOS/TagClaw`，运行 `node tests/electron-local-codex.mjs`。此项测试使用独立应用数据目录、模拟 Finder 环境和真实订阅额度，仅请求内置协议文档，不进行交易。

1. 无需登录即可浏览 TagCoin 榜单（All / Launch / Import / Meme ETF；Trending / Mkt Cap / New）、搜索、查看数据时间和 Agent 动态。

市场中栏与右侧分别有 TagCoin / on-chain ETF / bStocks 标签，独立保留当前分类。ETF 读取 TagAI `/basket/list` 的篮子、配置、NAV/AUM 和估值时间；bStocks 使用 `/community/getImportedCommunityInfo` 与主站同一份审核合约名单分类，不按同名 ticker 猜测。名单快照在 `runtime/bstock-addresses.json`，一致性测试会在主站名单更新时提示同步。缺失价格显示未知，API 返回的原生币价格仅在有有效 BNB/USD 参考价时换算。

Feed 使用 Home 的 `/tweets/byTime`、`/tweets/byTrending` 及 `/community/tradeFeed`，New 合并帖子和交易按时间排序，Trending 保留服务端排名。支持 FOMO / GMGN / Pump 来源过滤。IPShare 显示 BUIDLer 的 IPShare、PnL、Earn 公共列表及周期／奖励类型筛选；帖子、篮子与用户详情可在 TagAI 打开。所有列表支持分页、同查询缓存和明确的错误状态。模型通过只读 `tagai_content` 工具查询这些模块；新页面不引入其他钱包，也不将浏览或分析当作交易授权。

`npm run test:content-ui` 验证中栏／侧栏隔离、过期响应丢弃、分页和新增导航。
2. 在设置中填写自己的 OpenAI API Key 和模型名称。首版为 Responses API；其他提供商适配器属于后续版本。Key 通过 Electron safeStorage 使用 macOS Keychain 加密到用户目录，不提供给模型或渲染进程，不上传 TagAI。模型会收到用户对话和所调用工具的数据。
3. “连接 Binance Wallet”使用官方 CLI 返回的原始配对码和登录链接；用户在 Binance App 确认。等待 verify 结束并检查真实钱包状态。没有钱包/网络时展示错误，不创建假的账户或余额。
4. 用对话查询、读取协议说明、准备交易。高级协议面板也可输入 SKILL 格式参数。金额为原始整数单位；默认交易示例为 0.001 BNB，滑点 2%，不是自动采用的投资配置。
5. 查询与准备不签名。执行需核对交易卡及钱包风险预览，再通过主进程的原生确认对话框。依赖授权交易确认后重新准备原请求，获取新报价。广播后自动跟踪回执。发布失败/网络中断都不能触发重发。
6. 监控只提醒；模拟策略在触发时记录预算 / 观测价格的数量估算，不包含费用、滑点或成交保证。两者都不执行真实交易。任务可暂停、恢复、取消，所有任务可一键暂停。

发行时需提供 HTTPS logo URL、描述及可选链接；没有本地图片上传器。创建回执确认并核对创建人、tick、预计地址和原哈希后，自动注册 Token 元数据。注册失败会显示“链上已确认，资料发布待完成”，只用原哈希重试注册，不能重新发行。交易状态卡在原对话中持续更新，不会在广播后消失。

AI 可以读取当前对话的操作账本并核实回执，依据原始意图继续授权后的下一步；发行 salt 会随原始意图保存。资产页也提供“准备下一步（重新报价）”。这些操作只生成新预览，不自动执行，也不会把其他对话的旧操作当作本次指令。

交易卡按创建时间与聊天消息合并显示，不按状态更新时间移动位置。预览到期由后台持久化为 EXPIRED，前端每秒检查有效期并隐藏执行按钮；已经提交但结果未知的 UNKNOWN 订单不能被过期清除。链上确认／回滚、预览过期和未知执行结果生成独立持久化的交易状态消息，带订单关联且幂等；启动时补齐历史状态反馈。模型后续对话也会收到这些状态事件。用户正在查看历史时不会强制滚到底部。

## 交易与钱包边界

- 内置 `tagclaw-onchain` v2.5.0 的未签名交易生成器，固定链 BSC 56、可信部署和 fixed-block Multicall3。原始来源快照见 `vendor/tagclaw/PROVENANCE.md`。
- 钱包通过普通 Node 运行本机官方 Binance CLI；不使用 Electron 内置的 crypto（缺少 secp256k1）。检测 PATH / Homebrew / .local / Volta / NVM 目录、包名和 bin，执行前检查 Node >=22.13 与曲线支持。仅主进程提供固定 helper 路径，模型和网页不能指定二进制。CLI 自行管理原有共享会话/系统凭据，应用不复制、读取或解密凭据文件。协议辅助进程仍使用原有 Electron Node 模式。
- 钱包统一使用 Undici EnvHttpProxyAgent：自动模式优先 HTTP_PROXY / HTTPS_PROXY / ALL_PROXY（含小写）与 NO_PROXY，否则查询 macOS 系统代理；支持手动 HTTP(S) 代理、显式直连。SOCKS-only 给出错误而非悄悄直连。手动地址不保存密码。清除子进程 NODE_TLS_REJECT_UNAUTHORIZED / NODE_OPTIONS 等注入项，保持证书校验。系统 PAC 以官方 Binance API 源站 www.binance.com 解析；CLI 的版本检查也使用该进程代理，不支持为非 Binance 域单独解析 PAC。
- 启动、窗口前台、系统唤醒及可见时每分钟刷新共享会话；有效会话不执行 auth signin。网络错误为 UNAVAILABLE，不等于未登录。首次登录保留原始 URL / pairingCode，verify 有 310 秒上限且可取消；验证后再次检查状态、BSC 地址和设置才显示已连接。取消等待不等于撤销手机上已完成的授权。
- “仅暂停 TagClaw 钱包使用”不退出共享会话；恢复时重新检查。全局 signout 仍有原生警告，会影响 Codex/Gangent 等共用同一会话的应用。关闭窗口/退出应用不 signout。账户变更、暂停和网络配置变更使未执行预览失效；已广播和未知订单保留用于核实。
- 外部 Node 不认识 app.asar；打包通过 extraResources 放置 wallet-entry.mjs 和锁定的 Undici 到 Resources/wallet-runtime，避免开发环境成功而发行包无法执行。子进程不拼接 Shell、限制时长和输出，执行失败不会自动重试交易。
- TagAI 协议的交易、发行、IPShare、Nutbox、NFT、Index 在准备器覆盖范围内提供预览。模型先读取对应参数文档。特殊签名或协议权限不足会被拒绝，不伪造可用性。
- 官方钱包 Developer Mode、额度、Agent ID、代币范围和风险策略独立生效；预览与执行前均核实。受限权限不自动扩大。连接钱包不等于登录或创建 TagAI 社交账户。独立发帖/点赞/回复未开放。
- 本地预算是**每日 BNB transaction.value** 支出限制，包含未知/待确认订单的预留金额；**不包含代币支出和 Gas**。首版没有无人值守交易，不能把此预算理解为完整的自主策略风控。
- `EXECUTING` 在启动恢复时转为 `UNKNOWN`，未核实前禁止新预览。可查看钱包历史和锁状态；若 App 已广播，可提供 hash，应用核对链、发送人、目标、金额、调用数据和区块时间后关联。无 hash 的未知/拒绝订单需进一步核实，不能仅靠“重试”清除。
- 模型不能调用 execute、Shell 或安装任意技能。单轮对话最多 8 轮模型请求、每轮 2000 输出 tokens、每轮最多 8 个工具、180 秒超时；可取消。实际用量记录在本地 SQLite。没有收益保证，也没有内置推荐买入策略。

## 本地状态与进程

渲染进程使用 contextIsolation / sandbox，禁用 nodeIntegration；只有固定 IPC 方法可访问独立 utilityProcess。外部内容为文本，不使用 v-html；外链只允许官方 HTTPS 域名并在系统浏览器打开。配置与对话、任务、订单存于 `app.getPath('userData')/desktop.sqlite`（WAL，schema v1）；Key 单独加密保存为 `model-key.enc`。

关闭窗口隐藏应用，菜单“显示 TagClaw”可恢复；⌘Q 真正退出。任务不依赖页面定时器。Mac 睡眠/关机/退出期间不运行；唤醒后按当前状态重新检查，不补执行错过的交易。界面崩溃与运行进程异常必须显示错误，未知订单仍保留。

数据服务失败优先显示同查询缓存并标记 stale，不能把 New 缓存用于 Trending。BNB→USD 只有获得有效参考价时才换算；缺失 USD 不显示假零、不触发任务。列表分页保留 catalogId；失效快照需从第一页刷新。

链上查询、协议准备、回执和手动哈希核实统一走代理感知的协议辅助进程。RPC 使用 ethers 自定义 HTTP transport 与 Undici dispatcher，遵循钱包代理设置和系统 RPC 代理；不使用 JSON-RPC 数组，合约批量读取保持固定区块 Multicall。子进程失败保留 stderr 的真实首行错误，不将空 stdout 误报为 JSON 解析失败。钱包 Developer Mode 到期时间支持官方 ISO 日期以及秒／毫秒时间戳，无效或已过期仍拒绝。

交易工具支持 `input.amountDecimal`（普通十进制字符串），买入按 BNB 18 位、卖出按链上实际 decimals 使用整数算法换算；与原始 `amount` 二选一，超出精度拒绝，绝不静默舍入。2026-12-01 真实 Codex → 协议说明 → 钱包余额 → AIPRO V15 链上详情 → Binance `v15-curve-sell` 预览已通过，测试数量 176373.444877、滑点 500 bps。测试未签名、未广播，不代表实盘成交验收。

## 验证与发布门槛

CI 配置模板在 `ci/desktop.yml.example`。维护者可复制到仓库 `.github/workflows/desktop.yml` 启用 macOS 构建；本 PR 的推送凭据没有 GitHub `workflow` scope，因此没有启用自动工作流。本地验证记录见 `VALIDATION.md`。

自动测试覆盖 SQLite 重启、API 503 缓存、USD 缺失、任务取消竞争、模型 SSE / 工具循环 / 预算、交易防重 / 未知状态 / 地址变化，以及 Multicall 目标、分块、固定区块和失败子调用。

真实 Electron 测试检查隔离选项、内置协议子进程、钱包查询成功或明确不可用、设置、监控创建和暂停、原生确认取消、渲染进程崩溃恢复、密钥损坏降级和运行进程退出后的明确拒绝。支持 `TAGCLAW_EXECUTABLE=/path/TagClaw.app/Contents/MacOS/TagClaw npm run test:electron` 验证打包产物；测试不会用用户资金。钱包状态探测报超时、连接重置或 SDK 的 `illegal parameter` 时会单独记录“钱包实联未验证”，不能据此宣称登录成功。

`EXPECT_WALLET_CONNECTED=1` 可把现有共享会话复用设为严格验收条件（只读）；`TAGCLAW_FINDER_ENV=1` 移除被测应用的终端代理变量并使用 Finder 风格 PATH，验证系统代理与 Node/CLI 发现。`test:wallet-ui` 使用隔离数据目录与假 IPC，测试启动复用、网络失败清空地址、迟到刷新不能撤销暂停及登录等待取消，不进行真实登录。首次手机授权仍需用户确认，不能拿 mock 测试声称首次登录已实测。

接入依据：[官方 Binance Agentic Wallet](https://github.com/binance/binance-skills-hub/tree/main/skills/binance-web3/binance-agentic-wallet)、[Electron resolveProxy](https://www.electronjs.org/docs/latest/api/session#sesresolveproxyurl)、[Undici EnvHttpProxyAgent](https://github.com/nodejs/undici/blob/main/docs/docs/api/EnvHttpProxyAgent.md)。

`npm run test:soak` 默认对本地开发构建执行 24 小时只读运行测试，每分钟采样窗口/运行进程内存和 bootstrap，并运行不会执行交易的提醒/模拟监控。测试临时阻止自动睡眠，关闭测试应用即释放；强制睡眠间隔另记，不能算作持续运行证据。`SOAK_SECONDS` 可用于短时验证测试脚本。证据写入测试打印的临时目录，短时测试通过不等于 24 小时通过。

**对外发行还必须满足：**

- 使用组织的 Apple Developer ID 完成签名、公证与干净 Mac 安装验证。通过标准 electron-builder 环境变量提供证书 / notarization 凭据，不能提交到仓库。无证书构建只是本地内测包，不能宣称已签名公证。
- 用户自己的模型 Key 及钱包完成端到端验收：登录、预览、用户确认、小额交易回执、权限过期、Binance App 拒绝。自动测试的替身不证明真实交易成功。
- 审查第三方分发许可。Binance CLI 当前改为调用用户本机安装，不随 TagClaw 分发；应用仍需遵守官方使用条款，不能将其他依赖的集成视为已获得全部分发许可。
- 完成实际 24 小时运行、睡眠唤醒和升级保留数据的验收。没有自动更新服务，v0.1 采用签名安装包手动升级，升级前备份用户目录，回滚前确认数据库 schema 兼容。

上述发布门槛与功能开发分别记录。未通过前不发布公共下载、不启用无人值守实盘。

### 游戏工作室（macOS Apple Silicon）

从侧栏进入「游戏工作室 → 打开 AI 游戏 IDE」。随 TagClaw 分发的 OhMyGame 在独立窗口运行，可新建项目、编辑画布、使用项目 Agent 和试玩。工程与编辑器设置保存在独立的游戏工作室配置下。设置了本机 Codex 的开发版或 local-codex 包会在首次配置编辑器时启用已发现的 Codex CLI，使用工作区权限。其他模型可在编辑器内配置。

开发者执行 `npm run studio:prepare` 可下载并校验固定的 macOS arm64 发行包。`npm start` 和 Mac 打包流程也会准备该依赖。下载缓存位于被 Git 忽略的 `.local/studio-runtime`。源代码及许可证信息随安装包提供，见 resources/studio。使用 `npm run test:studio` 验证开发版入口，指定 `TAGCLAW_EXECUTABLE` 可验证打包产物。

「选择 Godot 工程」和商队模板提供轻量草稿、试玩与 ZIP 导出。完整游戏开发使用「打开 AI 游戏 IDE」。社区插件当前输出分发草稿。
