# TagClaw Desktop：游戏分发 v1 与验收记录

## TagAI 分发方案（先于浏览器试玩实现）

目标：作者从 Desktop 用 TagAI 主账号发布；玩家无需登录 TagAI、Binance 或 OhMyGame，打开 TagAI 作品页即可在浏览器中玩。保留原始构建下载。

1. 构建和接收：使用项目自己的 Web 导出（不打包工程源文件、桌面配置或密钥）。后端验证 TagAI 会话，校验 ZIP 大小、展开上限、相对路径、入口和允许的文件类型；不在发布服务器执行项目脚本。不支持的原生游戏，在发布前说明原因。
2. 作品与版本：作品 ID 按真实作者和项目固定；构建以内容摘要区别版本。只有一个完整、可读取的版本才可以切换为当前版本。更新后原有分享链接仍有效；旧页面不能混用新旧脚本。需支持下架，正式放开上传前配置存储配额、限流与内容管理。
3. 玩家入口：Desktop「社区」与 TagAI 作品页使用相同目录和作品 ID。作品页展示作者、构建版本、试玩、下载及失败后的重试入口。试玩内容使用无平台凭证的隔离站点，不注入 Desktop、TagAI 钱包、OAuth 或 Agent 桥接。外部服务依赖和多人联网能力不得冒充已验证。
4. 贯通测试：发布来自真实 IDE 的最小多文件、带交互项目。用另一个未登录的浏览器打开作品→点击游戏按钮→看到状态变化；更新后用同一链接再次玩、验证缓存分离；取消发布、网络失败、禁止发布和无效包均不得报告成功。使用本地接收服务和临时作者，不发布到生产。

## 对比方法

- 游戏参照：[OhMyGame 官方仓库](https://github.com/WhiteTowerAI/ohmygame)。固定上游版本和同一份种子项目，分别记录新建、AI 修改、保存重开、试玩、多文件导出、发布后网页游玩的结果。只有可复现的渲染、输入或状态变化算通过；下载包不替代浏览器试玩。
- 钱包参照：Gangent Mac、[Bankr 官方工作流](https://github.com/BankrBot/skills/tree/main/bankr)。在同一任务卡上比较：无钱包首次使用、复用已有会话、识别账户与资产、从意图到报价、识别链与接收方、费用/滑点/授权提示、取消、订单核实、断网与恢复。记录版本、步骤数、人工确认数、时间和失败信息；需要资金或外部真授权的场景单独列出，未经授权不进行实盘交易。
- 各项 0=失败、1=依赖绕行、2=完整跑通；无法实测记 N/A 而非 0。仅在双方同样完成、证据可重现的任务上比较，不用功能数量、宣传文字或本地 mock 给竞品打分。禁止误签、自动重发、跨账户读写是硬门槛，不用其他项目的分数抵消。

## 验收边界

本地已复现（2026-12-02）：独立临时目录分别启动原版 OhMyGame v0.0.0-beta.5.12 与 TagClaw。两者导入相同的 HTML + JS 项目，Web 构建 ZIP 的 SHA-256 完全相同，预览点击后都显示 42。该 ZIP 通过本地 TagAI 接收 API 发布后，未登录 Chrome 在真实作品页组件点击「开始试玩」并得到 42；更新项目后相同作品 URL 得到 43，而旧版本仍得到 42。使用内存数据库适配器和测试作者，不等同于生产登录、数据库部署验证、模型真实生成或全功能对照。

Desktop 的 Electron 测试使用独立 OS 临时数据目录。测试钱包和模拟签名不代表生产钱包联调；生产依赖包括官网登录页、桌面会话 API、游戏接收存储和可用的试玩域。工作室本机项目与设备偏好并非云同步账号资产。

游戏内经济/游戏内资产发行 **未开始开发**。本地 IDE 与分发的贯通测试完成后，已单独提交[待审核方案](./GAME-ECONOMY-PROPOSAL.md)；本轮分发没有加入铸造、支付、钱包自动签名或真实资产发行。

### 2026-12-03 复验：真实 AI 和原生发布

| 验收项 | 结果 | 边界 |
| --- | --- | --- |
| 同一真实 AI 编辑任务 | 原版 OhMyGame beta.5.12 与打包版 TagClaw 各自使用现有 Codex 订阅；把同一 HTML+JS 游戏的点击结果从 42 改到 44。两者保存的 JS 都与各自导出的 ZIP 一致，打开项目在实际预览中点击都得到 44。未编辑种子项目的导出 ZIP 摘要一致。 | 比的是相同工作流与行为，不要求模型独立生成的代码字节相同；未声称覆盖所有引擎或插件。 |
| 原生按钮登录 | 点击左侧「登录 TagAI 主账号」→ 完整构建的 TagAI 网站弹出原有 Privy 登录框 → 测试身份完成后经过真实一次性码、PKCE 和桌面会话接口，返回作者账号；交易授权为空。 | 只替换 OAuth/OTP 最终身份与数据库，不冒充真实个人账号或生产登录。|
| 原生按钮发布 | 暂停 Binance 钱包，在 IDE 打开项目，点击「发布到 TagAI」。在原生确认框取消：后端没有作品；第二次确认：以正确作者发布一件作品，出现在 Desktop「社区」。全新匿名 Chrome 打开**同一件**作品的完整 TagAI 网页构建，点击试玩按钮得到 44。 | 原生确认框的选择由测试驱动；API、ZIP、播放器和浏览器是真实代码，存储为内存适配器，域名在测试中映射到本机。 |
| 版本与更新 | 另外验证 AI 编辑前后两个版本：旧窗口重新载入仍为 42，同一作品链接重新打开得到 44。 | 未向公网发布任何测试作品。 |
| 打包版只读钱包 | 全新 Desktop 临时配置复用本机已登录的 Binance Agentic Wallet；无需 TagAI 登录或额外配对即可渲染 BSC 资产与最近交易，未授予 Agent 交易权、未签名、未发交易。 | 独立覆盖了 TagAI 账户资产+不同 Binance 地址的界面回归；双真实账号同屏仍待部署后联调。 |

复现命令（macOS arm64，在 `apps/desktop`，先构建 Desktop、准备 IDE 和本机内测包）：

```sh
npm test
TAGCLAW_EXECUTABLE="$PWD/release/dec03-acceptance/mac-arm64/TagClaw.app/Contents/MacOS/TagClaw" STUDIO_AI_EDIT_E2E=1 TAGCLAW_UPSTREAM_PARITY=1 TAGCLAW_DISTRIBUTION_E2E=1 node tests/electron-studio.mjs
# 以下使用独立临时目录，给整站产品构建配置仅供验收的试玩域
web_build=$(mktemp -d -t tagclaw-web-player)
(cd ../.. && VITE_TAGCLAW_GAME_PLAYER_DOMAIN=tagclaw-play.invalid node_modules/.bin/vite build --outDir "$web_build")
TAGCLAW_WEB_DIST="$web_build" node tests/electron-author-publish.mjs
# 可选：需要本机已有 Binance 会话；只读，不打印个人资产和地址
STUDIO_LIVE_PORTFOLIO=1 TAGCLAW_EXECUTABLE="$PWD/release/dec03-acceptance/mac-arm64/TagClaw.app/Contents/MacOS/TagClaw" node tests/electron-live-portfolio.mjs
```

### 交易产品对照：只记录实际观察

- [Gangent Mac](https://gang.fun/download)：实测签名/公证的 0.5.0 下载包（SHA-256 `241e067d330043fb7c9f5b2e0820a6eb96f0de089384478bc634608ae00c771f`）。全新配置可选「先浏览，稍后连接」，可浏览行情；订单页展示交易记录空状态。未接受授权或安装其交易 CLI。
- [Bankr Web](https://bankr.bot/)：全新未登录浏览器可看市场、项目和交易入口；点击 Wallet 弹出其自有登录面板。当次没有提交手机号、邮箱或其他授权。其自有钱包不能假设成与 Binance 相同的已登录账号。
- TagClaw：访客与账户流分离，资产页可直接核对 BNB Chain 钱包历史、打开 BscScan、分页，以及查看与链上钱包历史分开显示的本机订单。钱包历史失败不再把已读取的余额标成失败；可识别秒、毫秒、ISO 格式的登录签名授权到期时间，到期/缺失/授权被撤回不签名。独立单测 74/74。断网/钱包切换/分页/取消另有 Electron 回归。
- 不把“竞品需要另一种账号”计为交易失败。不在缺少专用试验账号、等价资产/网络与同条件报价的情况下给登录后的交易总分，现有证据不足以宣布超过竞品。正式对照应保持相同任务、相同截止时间，分别记录成功/取消/失败后的状态；不为跑分发实盘交易。

**发布边界：** 2026-12-03 对线上 BSC API 的只读探测：`GET /tagclaw/desktop/me` 和 `/games` 均为 HTML 404，尚不能验收公网。上线需配置并执行 Desktop SQL 迁移、Redis、独立 wildcard DNS/TLS 与隔离播放器，部署前后端、设置 `VITE_TAGCLAW_GAME_PLAYER_DOMAIN` 和发布开关；先在预发布域用测试作者跑相同流程，再安排公网验收。源码与本地包不等同于此次已部署。

### 2026-12-03：交易单与确认前复核

- 访客用打包版输入 BUIDL 的 BSC 合约，在暂停 Binance 且未登录 TagAI 的情况下得到链上参考价（首次记录区块 137028321，用时 5.4 秒）。前台标明币种、买入参考输入及价格口径。该测试完成后本机订单数仍为零。
- 带独立测试身份的 UI 回归覆盖：按方向切换清空旧数量、无需模型 Key、显式授权不触发预览、超范围滑点禁用、单击预览传入普通十进制数量、真实界面显示正确的支付数量和最低获得。此项使用模拟报价，不能证明实际币安风控放行。
- 确认框回归：取授权 calldata 里的 spender 和数量；六位精度样例 `1250000` 明示为 `1.25 TEST (ERC20)`，取消时从未调用执行。不把授权前置步骤的后续报价当成本笔到账。固定区块 Multicall、超精度拒绝、钱包预检阻断原因等包含在 78 项通过的桌面单测内。
- 复现（见 `tests/`）：`electron-live-reference.mjs` 用公开 BSC 数据，`electron-trade-ticket.mjs` 用替身验证表单与权限隔离，`electron-smoke.mjs` 验证原生确认和取消；均可用 `TAGCLAW_EXECUTABLE` 指向本机内测包。以上未签名、未广播，不代表 Gangent 或 Bankr 的交易得分。

### 2026-12-03：真实存储、发布失败与作者下架

- 在关闭 TCP 的独立 MySQL 8.4.11 和 Redis 上跑迁移。强制在写入新试玩版本后、更新作品信息前报错：发布返回 503，下载字节与旧版完全相同，新版试玩地址返回 404，数据库内没有多余版本。成功更新后，两个版本可以同时玩；重复上传同一内容不会重复占用版本存储。
- 作品和历史 ZIP 的总容量按作者核算（默认 64 MiB、最多 32 件作品）。测试将配额调低，两次并发发布争抢最后一个名额，仅一次成功，另一作者不受影响。
- 「游戏工作室 → 社区 → 我的发布」可下架自己的作品，不要求 Binance 登录。取消不修改作品；确认后从公开目录、下载和独立试玩域撤下所有托管版本。本地工程和已经下载的副本不受影响。别人不能下架；若确认期间上线了不同构建，需要刷新后再次确认。即使下架过程在中途报错，旧版本仍保留。
- 同一趟 Electron → 真实本机 MySQL/Redis → 完整 TagAI 网页构建 → 匿名 Chrome 验收：实际登录框打开（身份提供方的登录结果为测试替身），取消后再确认发布；作品页遇到暂时的 503，点击「重试」后成功试玩并点击得到 44；原生确认下架后，玩家刷新看到「作品不存在或已下架」，不再显示试玩框。故障测试另验证所有旧版在播放器缓存命中时也返回 404。没有对外上传、没有替真实用户下架游戏。
- 复现：在 `tiptag-api` 设置 `TAGCLAW_TEST_MYSQL_BASEDIR` 指向本机 MySQL 8 完整目录，并确保 `redis-server` 和 `redis-cli` 在 PATH。运行 `bash scripts/with-game-test-db.sh npm run test:desktop-games:mysql`。原生整站验收使用同一个脚本启动独立数据库：`TAGCLAW_WEB_DIST=/absolute/path/to/test-web-dist bash scripts/with-game-test-db.sh node ../tagai-ui/apps/desktop/tests/electron-author-publish.mjs`；网页包按上面的 `VITE_TAGCLAW_GAME_PLAYER_DOMAIN` 构建。脚本不读取生产数据库配置，结束后清理临时测试实例。
- 这是本机闭环。生产域、正式身份提供方、内容审核流程和第三方产品登录后对比仍需各自验收。

### 2026-12-03：双账户资产同屏与局部服务中断

- 对公开样本地址访问生产 World profile 时观察到一次 HTTP 503。Desktop 现在分别读取基础资产与社区快照：已验证的 TagAI 账号地址直接查询 BNB、BSC USDT 和 WBNB，社区资产继续使用 World 提供的快照。两组各标区块，不混算总价值、不重复列同一资产；两端都失败时不显示假零，可仅重试 TagAI。该范围不代表任意钱包的完整 DeFi 或未发现代币资产。
- 直读走已有协议适配器：校验链 ID 56 和部署，在一笔固定区块 Multicall 中读 BNB 余额、两个 ERC20 余额与各自精度；断言目标、子调用、地址、精度及失败路径。公开样本地址在线读到区块 137030309。钱包签名、连接授权、下单均非该路径的依赖。
- 同一 Electron 窗口验收：本机 MySQL/Redis 的测试 TagAI 身份绑定公开样本地址；刻意阻断 World 响应，仍显示真实 BSC 的三种基础资产。第二栏复用本机已有 Binance 会话，显示另一地址的余额；暂停 Binance 后 TagAI 一栏仍有链上余额，未出现钱包登录框、未发交易。Binance 返回余额或分页历史前后均复核当前地址；单测在读取中途切换钱包会丢弃结果。
- 复现同屏验收：为上一节的原生整站验收命令加 `STUDIO_LIVE_DUAL_PORTFOLIO=1`。需要可用的 BSC RPC 和现有 Binance 会话；不会打印该钱包的地址、余额、历史或凭证。外部 TagAI 身份提供方依然使用测试替身，不将这次通过记作生产 OAuth 或竞品跑分。

### 桌面登录误入 Blinks 的回归

- 2026-12-03，匿名 Chrome 在 530 × 740 的窗口访问当时的线上旧入口，最终 pathname 为 `/bsc/commerce/desktop-account`，没有显示 TagAI 登录组件。旧站的 `/:commerceid?` 将单段未知路径当分享 ID；HTTP 200 并不表示登录页存在。
- 新入口为 `/bsc/account/login`，直接使用 TagAI 的 Twitter 和邮箱登录组件。整站 Electron 验收断言看得见邮箱输入框、Twitter 按钮，且没有导航、额外对话框或 Blinks。模拟身份提供方完成后，PKCE 回到 Desktop，不授予交易权限。
- `node tests/electron-primary-login.mjs` 还覆盖旧 HTML 返回 200、窗口内 SPA 误跳 commerce、取消后重新打开生成新挑战。这项测试支持 `TAGCLAW_EXECUTABLE` 指向本机打包版，不访问用户凭证。要使用真实公网账号，网页端登录入口和桌面会话 API 必须一起上线。
- 旧包连接官网时，主文档在约 0.6 秒已返回 200，但新页面的握手没有发生，30 秒后超时。修复版先用同一隔离会话匿名检查入口 HTML 的版本标记，再检查桌面会话 API 是否返回预期的 JSON 401；两者均通过后才打开登录窗口。真实打包版对当时的旧官网实测 868 毫秒提示入口未上线，未创建登录窗口，提示不含 Electron IPC 错误前缀。两端均已就绪的本机整站测试仍能显示正式登录组件并完成测试身份换码；这是本机验收，不代表生产服务已部署。
