# TagClaw Desktop · v0.1

独立的 macOS / BSC 桌面客户端。首页为侧栏、AI 工作区、可收起市场栏；公开市场无需模型或钱包登录。主站不加载本目录，不改变主站构建。

## 本地开发

需要 macOS、Node >=22.13、npm，以及网络访问 npm / Electron 下载站。进入本目录运行，不能在主站目录安装这些依赖。

```sh
npm ci
npm run build
npm start
```

开发时一个终端 `npm run dev` 持续构建，另一个终端 `npm start`。窗口刷新读取本地构建，不加载远程网页。`npm run test:electron` 启动隔离用户目录进行真实 Electron 测试；不会登录钱包、保存真实 API Key 或发交易。

```sh
npm test
npm run test:electron
npm run package:dir
npm run package:mac
```

产物为 `release/mac-arm64/TagClaw.app` 和 `release/` 下的 DMG / ZIP。首版构建 Apple Silicon。Intel 需在相应环境单独构建和验证，不能据此声称已支持。

## 使用

1. 无需登录即可浏览 TagCoin 榜单（All / Launch / Import / Meme ETF；Trending / Mkt Cap / New）、搜索、查看数据时间和 Agent 动态。
2. 在设置中填写自己的 OpenAI API Key 和模型名称。首版为 Responses API；其他提供商适配器属于后续版本。Key 通过 Electron safeStorage 使用 macOS Keychain 加密到用户目录，不提供给模型或渲染进程，不上传 TagAI。模型会收到用户对话和所调用工具的数据。
3. “连接 Binance Wallet”使用官方 CLI 返回的原始配对码和登录链接；用户在 Binance App 确认。等待 verify 结束并检查真实钱包状态。没有钱包/网络时展示错误，不创建假的账户或余额。
4. 用对话查询、读取协议说明、准备交易。高级协议面板也可输入 SKILL 格式参数。金额为原始整数单位；默认交易示例为 0.001 BNB，滑点 2%，不是自动采用的投资配置。
5. 查询与准备不签名。执行需核对交易卡及钱包风险预览，再通过主进程的原生确认对话框。依赖授权交易确认后重新准备原请求，获取新报价。广播后自动跟踪回执。发布失败/网络中断都不能触发重发。
6. 监控只提醒；模拟策略在触发时记录预算 / 观测价格的数量估算，不包含费用、滑点或成交保证。两者都不执行真实交易。任务可暂停、恢复、取消，所有任务可一键暂停。

发行时需提供 HTTPS logo URL、描述及可选链接；没有本地图片上传器。创建回执确认并核对创建人、tick、预计地址和原哈希后，自动注册 Token 元数据。注册失败会显示“链上已确认，资料发布待完成”，只用原哈希重试注册，不能重新发行。交易状态卡在原对话中持续更新，不会在广播后消失。

AI 可以读取当前对话的操作账本并核实回执，依据原始意图继续授权后的下一步；发行 salt 会随原始意图保存。资产页也提供“准备下一步（重新报价）”。这些操作只生成新预览，不自动执行，也不会把其他对话的旧操作当作本次指令。

## 交易与钱包边界

- 内置 `tagclaw-onchain` v2.5.0 的未签名交易生成器，固定链 BSC 56、可信部署和 fixed-block Multicall3。原始来源快照见 `vendor/tagclaw/PROVENANCE.md`。
- Binance CLI 固定 npm 版本 1.12.1。子进程无 Shell 字符串拼接、限制时长和输出，协议输入经 stdin JSON 传递。CLI 自行管理钱包会话/系统凭据；应用不导入私钥。
- TagAI 协议的交易、发行、IPShare、Nutbox、NFT、Index 在准备器覆盖范围内提供预览。模型先读取对应参数文档。特殊签名或协议权限不足会被拒绝，不伪造可用性。
- 官方钱包 Developer Mode、额度、Agent ID、代币范围和风险策略独立生效；预览与执行前均核实。受限权限不自动扩大。连接钱包不等于登录或创建 TagAI 社交账户。独立发帖/点赞/回复未开放。
- 本地预算是**每日 BNB transaction.value** 支出限制，包含未知/待确认订单的预留金额；**不包含代币支出和 Gas**。首版没有无人值守交易，不能把此预算理解为完整的自主策略风控。
- `EXECUTING` 在启动恢复时转为 `UNKNOWN`，未核实前禁止新预览。可查看钱包历史和锁状态；若 App 已广播，可提供 hash，应用核对链、发送人、目标、金额、调用数据和区块时间后关联。无 hash 的未知/拒绝订单需进一步核实，不能仅靠“重试”清除。
- 模型不能调用 execute、Shell 或安装任意技能。单轮对话最多 8 轮模型请求、每轮 2000 输出 tokens、每轮最多 8 个工具、180 秒超时；可取消。实际用量记录在本地 SQLite。没有收益保证，也没有内置推荐买入策略。

## 本地状态与进程

渲染进程使用 contextIsolation / sandbox，禁用 nodeIntegration；只有固定 IPC 方法可访问独立 utilityProcess。外部内容为文本，不使用 v-html；外链只允许官方 HTTPS 域名并在系统浏览器打开。配置与对话、任务、订单存于 `app.getPath('userData')/desktop.sqlite`（WAL，schema v1）；Key 单独加密保存为 `model-key.enc`。

关闭窗口隐藏应用，菜单“显示 TagClaw”可恢复；⌘Q 真正退出。任务不依赖页面定时器。Mac 睡眠/关机/退出期间不运行；唤醒后按当前状态重新检查，不补执行错过的交易。界面崩溃与运行进程异常必须显示错误，未知订单仍保留。

数据服务失败优先显示同查询缓存并标记 stale，不能把 New 缓存用于 Trending。BNB→USD 只有获得有效参考价时才换算；缺失 USD 不显示假零、不触发任务。列表分页保留 catalogId；失效快照需从第一页刷新。

## 验证与发布门槛

CI 配置模板在 `ci/desktop.yml.example`。维护者可复制到仓库 `.github/workflows/desktop.yml` 启用 macOS 构建；本 PR 的推送凭据没有 GitHub `workflow` scope，因此没有启用自动工作流。本地验证记录见 `VALIDATION.md`。

自动测试覆盖 SQLite 重启、API 503 缓存、USD 缺失、任务取消竞争、模型 SSE / 工具循环 / 预算、交易防重 / 未知状态 / 地址变化，以及 Multicall 目标、分块、固定区块和失败子调用。

真实 Electron 测试检查隔离选项、内置协议子进程、钱包查询成功或明确不可用、设置、监控创建和暂停、原生确认取消、渲染进程崩溃恢复、密钥损坏降级和运行进程退出后的明确拒绝。支持 `TAGCLAW_EXECUTABLE=/path/TagClaw.app/Contents/MacOS/TagClaw npm run test:electron` 验证打包产物；测试不会用用户资金。钱包状态探测报超时、连接重置或 SDK 的 `illegal parameter` 时会单独记录“钱包实联未验证”，不能据此宣称登录成功。

`npm run test:soak` 默认对本地开发构建执行 24 小时只读运行测试，每分钟采样窗口/运行进程内存和 bootstrap，并运行不会执行交易的提醒/模拟监控。测试临时阻止自动睡眠，关闭测试应用即释放；强制睡眠间隔另记，不能算作持续运行证据。`SOAK_SECONDS` 可用于短时验证测试脚本。证据写入测试打印的临时目录，短时测试通过不等于 24 小时通过。

**对外发行还必须满足：**

- 使用组织的 Apple Developer ID 完成签名、公证与干净 Mac 安装验证。通过标准 electron-builder 环境变量提供证书 / notarization 凭据，不能提交到仓库。无证书构建只是本地内测包，不能宣称已签名公证。
- 用户自己的模型 Key 及钱包完成端到端验收：登录、预览、用户确认、小额交易回执、权限过期、Binance App 拒绝。自动测试的替身不证明真实交易成功。
- 审查 Binance npm 包与其他第三方的分发许可；该包当前声明 `UNLICENSED`，开发依赖集成不表示获得公开再分发授权。
- 完成实际 24 小时运行、睡眠唤醒和升级保留数据的验收。没有自动更新服务，v0.1 采用签名安装包手动升级，升级前备份用户目录，回滚前确认数据库 schema 兼容。

上述发布门槛与功能开发分别记录。未通过前不发布公共下载、不启用无人值守实盘。
