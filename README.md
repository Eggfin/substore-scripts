# substore-scripts

个人使用的 Sub-Store 脚本，生成 Clash Verge（Mihomo）和 Stash iOS 3.6+ 可共用的订阅配置。

> 这是公开仓库。**不要提交节点地址、密码、UUID、令牌或订阅链接。** 节点信息由脚本运行时从 Sub-Store 读取，不写在这里。

## 文件

| 文件 | 说明 |
|---|---|
| `substore.js` | Sub-Store 脚本：生成代理组、规则集和分流规则 |
| [test/substore.test.cjs](test/substore.test.cjs) | Node.js 离线回归测试 |
| [CHANGELOG.md](CHANGELOG.md) | 更新记录 |
| [mac/README.md](mac/README.md) | Mac 粘性故障转移的可选扩展与本地监控安装 |
| [windows/README.md](windows/README.md) | Windows 粘性故障转移：PowerShell 安装/卸载与任务计划程序 |

## 在 Sub-Store 中使用

1. 打开目标文件，进入「操作」→「脚本操作」。
2. 类型选「远程链接」，填入：

   ```text
   https://raw.githubusercontent.com/Eggfin/substore-scripts/main/substore.js
   ```

3. 打开「关闭缓存」，然后保存文件。
4. 预览输出，确认分组和规则符合预期。
5. 在 Clash Verge 和 Stash 中更新同一个 Sub-Store 文件订阅。确认新配置有 `dns.nameserver-policy` 后，关闭 Clash Verge 的本机 DNS 覆写，并在 Stash 中关闭单独的「国内外 DNS 分流」覆写。
6. 连接并使用规则模式，在 `🚀 节点选择`、`🟢 OpenAI` 和 `🤖 AI服务` 中手动选中 `🇺🇸 美国故障转移`（旧选择可能被客户端保存）。用 DNS 测试页验证国外域名的解析出口，再打开一个国内站点检查连接。

订阅配置让 `.cn`、国区 iCloud 相关后缀（`icloud.com`、`icloud-content.com`、`apple-cloudkit.com`、`apple-livephotoskit.com`）、App Store 安装包下载主机（`iosapps.itunes.apple.com`、`osxapps.itunes.apple.com`）、规则集 `CN` 和 `AppleCN` 的域名使用直连阿里 DoH，其他常规查询使用经主代理组转发的 Cloudflare DoH。`AppleCN` 只用于 DNS。国区 iCloud、系统固件更新、连网检测与 App Store 安装包/静态资源固定直连；Apple TV+ 由独立的「🎬 Apple TV+」组决定；其余外区 App Store API 与苹果流量由「🍎 苹果服务」决定（默认跟随主代理组，保留 `DIRECT` 手动切换）。代理节点域名使用独立的阿里 DoH 解析。

运行 Sub-Store 的服务器需要能访问 `raw.githubusercontent.com`。

## 代理组

脚本生成 11 个业务组、1 个美国故障转移组和 1 个 GLOBAL 组。业务组仍支持手动选择。GLOBAL 在脚本中只列出实际节点，客户端可能另行展示内置选项。

| 分组 | 用途 | 默认或首选项（无已保存选择时） |
|---|---|---|
| 🇺🇸 美国故障转移 | 仅指定美国节点，按固定优先顺序选择可用节点 | 优先 `Dedione-V-La`；无白名单节点则 REJECT |
| 🚀 节点选择 | 通用代理流量；保留全部现有节点及 DIRECT | 🇺🇸 美国故障转移 |
| 💱 交易所 | 加密货币交易所 | DIRECT |
| 🤖 AI服务 | Gemini、Copilot、Muse / Meta AI 等 | 🇺🇸 美国故障转移 |
| 🟢 OpenAI | ChatGPT / OpenAI | 🇺🇸 美国故障转移 |
| Claude | `anthropic.com` 和 Claude 自有域名及其子域名 | 依次为 `Dedione-V-La`、`Digital-V-洛杉矶`、`Digital-H-洛杉矶`、`Panstar-V-洛杉矶`、`Panstar-US-Socks5`、`Host-V-美国`、`Host-V-家宽`。全部缺失时 `REJECT` |
| ✈️ Telegram | Telegram | 🚀 节点选择 |
| 📺 YouTube | YouTube | 🚀 节点选择 |
| 🔔 Apple Push | APNs 和相关 CDN | ⚡ 推送自动优选，可选推送故障转移、`DIRECT` 或任一节点 |
| ⚡ 推送自动优选 | 全部订阅节点按延迟优选 | 300 秒按需检测，切换容差 80 ms |
| 🔔 推送故障转移 | 推送专用优先级切换 | 首选 `Host-V-美国`，其次 `Panstar-V-洛杉矶`，其余按美国白名单顺序 |
| 🎬 Apple TV+ | Apple TV+ 流媒体播放（独立选节点） | 🚀 节点选择（含全部节点，不含 `DIRECT`） |
| 🍎 苹果服务 | 外区 App Store API / TestFlight 及其他 Apple 服务 | 🚀 节点选择（保留 `DIRECT` 及全部节点手动切换） |
| 🛑 广告拦截 | 广告域名 | REJECT |
| 🐟 漏网之鱼 | 未匹配的流量 | 🚀 节点选择 |

### Apple Push

「🔔 Apple Push」默认选中「⚡ 推送自动优选」。客户端可能保留此前的选择，更新后如仍显示旧组，请手动选一次自动优选。该组使用 `url-test` 检测全部订阅节点，不包含 `DIRECT`。当前节点健康时，新节点快超过 80 ms 才切换。测速只能反映探测地址的延迟，不能确认应用通知送达。

如需按固定顺序切换，可选择「🔔 推送故障转移」。若订阅缺少全部美国白名单节点，则隐藏此选项，仍可自动优选、手选节点或直连。

规则覆盖 `push.apple.com`、`push.apple.com.cn`、`akadns.net`、含 `apple.com.edgekey.net` 的域名及 9 个 APNs 网段。所有应用共享系统推送连接，CDN 规则也可能匹配其他服务。微信等应用出现通知延迟时，可将「🔔 Apple Push」切到 `DIRECT` 并重连网络。共享脚本同时作用于 Stash 和 Mihomo，系统级推送接管选项仍由客户端控制。

### 美国故障转移

专用组按下列固定顺序列出订阅中实际存在的节点，不根据延迟排名：

1. `Dedione-V-La`
2. `Digital-V-洛杉矶`
3. `Digital-H-洛杉矶`
4. `Panstar-V-洛杉矶`
5. `Panstar-US-Socks5`
6. `Host-V-美国`

- 共享订阅采用原生 `fallback`，使用 `http://www.gstatic.com/generate_204`、每 300 秒检测、`lazy: true`、超时参数 5000 ms（兼顾 iOS Stash 后台稳定性）；主节点恢复后可能自动切回。Stash 与未安装桌面粘性扩展的客户端均使用这种模式。
- Mac 与 Windows 若要求严格的粘性故障转移（当前节点健康时永不自动切回），分别安装 [Mac 本地扩展与监控](mac/README.md) 或 [Windows 安装脚本](windows/README.md)。仅 GitHub/Sub-Store 订阅不能提供本机后台状态与监控进程。
- 专用组没有 DIRECT、主组、其他地区节点或模糊匹配。白名单全部缺失时为只有 REJECT 的 select 组；全部超时时不能自动跨地区或直连。名称白名单不证明实际出口地理位置。
- 主组、OpenAI 和 AI服务把专用组放在第一项并设为默认；原有手动入口保留。已有保存的选择可能优先，更新订阅后必须在代理页确认三个组均选中专用组。选择其他手动入口即不享受专用组的限制或自动恢复。
- DNS 和远程规则集原有路由经主组，Telegram、YouTube 等原有间接主组入口也随主组选择变化。Claude、交易所等规则和自身直接候选未改。

### Claude 节点选择与阻断

- Claude 为手动 `select` 组，按顺序列出订阅中存在的 `Dedione-V-La`、`Digital-V-洛杉矶`、`Digital-H-洛杉矶`、`Panstar-V-洛杉矶`、`Panstar-US-Socks5`、`Host-V-美国`、`Host-V-家宽`。组内无自动切换、DIRECT 或主策略组。
- 默认选首个存在的白名单节点；白名单名称都不存在时输出 `proxies: [REJECT]`、`default-selected: REJECT`，避免空组被 Stash 视为 DIRECT。`empty-fallback: REJECT` 仍作为 Mihomo 的附加保护。
- 订阅生成时，缺失的候选会被略过。`select` 在节点连接失败时不会自动切换。`profile.store-selected` 可能保留客户端选择，请更新配置后确认实际选项并重新建立连接。
- 节点同名内容变化、实际公网出口 IP、VPN 系统级 Kill Switch 及未命中 Claude 的流量仍未受此脚本保障。

其他分组的候选节点限制（均保留 `🚀 节点选择`）：

- `🤖 AI服务`、`🟢 OpenAI`：除美国故障转移组外，按顺序列出 `Dedione-V-La`、`Digital-V-洛杉矶`、`Digital-H-洛杉矶`、`Panstar-V-洛杉矶`、`Panstar-US-Socks5`、`Host-V-美国`、`Host-H`、`Host-V-家宽`。两组都保留 `🚀 节点选择`，订阅里不存在的节点自动略过。`NBcloud-V-日本`、`NBcloud-H-日本` 已从两组直接选项中移除，但不从订阅或其他分组删除。
- `✈️ Telegram`、`📺 YouTube`：保留 `🚀 节点选择`，并显示其他节点，但不直接列出名称精确匹配 `Host-V-美国`、`Host-H`、`Host-V-家宽` 的节点；不再提供自动选择入口。
- `💱 交易所`：保留 `DIRECT`（首选）、`🚀 节点选择` 和订阅中名称含“香港”、Hong Kong、HongKong 或 HK/HKG 地区标记的节点；其他节点不直接出现在该组。若当前订阅无香港节点，则仅保留前两个选项。
- 注意：`🚀 节点选择` 仍是间接入口，包含全部现有节点，可能选到不在某组直接列表中的日本或 Host 节点。以上限制不是对实际出口的完全隔离。

### 已知边界

- 节点去重发生在媒体组排除之前。同名 Host 节点被改名为 `Host-H #2` 等名称后，不再精确匹配排除名单，可能出现在 Telegram / YouTube 的直接选项中。此边界暂未修改。

## 国内 App 访问与主策略组

- 增加 `DOMAIN-SUFFIX,cn,DIRECT`，放在通用 CN 规则集前。专项 AI、交易所和 Apple 核心域名仍具有更高优先级，完整 Apple 集放在后面。
- `Foreign` 前的 `RULE-SET,CNIP,DIRECT,no-resolve` 只使用已知的目标 IP，匹配时不主动解析域名。
- `Foreign` 先分流已识别的国外域名。剩下的域名由 `RULE-SET,CNIP,DIRECT` 兜底，解析到中国大陆 IP 时直连，否则交给漏网之鱼。这个兜底仍可能触发 DNS 查询。
- 主策略组默认使用专用美国故障转移组，保留以前的全部手动候选；已保存的客户端选择可能优先，更新订阅后请确认实际选择。
- 偶发卡顿可通过连接日志核对具体域名的命中规则及代理链。

## 分流顺序

规则从上到下匹配，命中即停止。两条 DoH 上游 IP 规则优先匹配，然后依次处理：

1. 本地和局域网地址直连，随后由「🔔 Apple Push」匹配推送和相关 CDN
2. 汽水音乐直连
3. `anthropic.com` 和 Claude 自有域名及其子域名走 Claude
4. 精确广告主机和共享统计脚本例外
5. OpenAI / ChatGPT、其他 AI 服务、交易所
6. 国区 iCloud、系统更新、连网检测与 App Store 安装包/`mzstatic.com` 直连；Apple TV+ 走「🎬 Apple TV+」；其余 `apple.com` 走苹果服务
7. 常规广告拦截、GitHub、YouTube、Telegram
8. `.cn`、CN 和已知中国大陆 IP 直连
9. 完整 Apple 规则集，随后匹配 Foreign
10. 剩余域名经 CNIP 解析兜底，最后交给漏网之鱼

新增规则时，要放在 `RULE-SET,Foreign` 和 `MATCH` 之前，否则可能先被通用规则命中。

### 哪些规则刻意保留

- 手写 OpenAI 核心域名、汽水音乐、手游广告和 Bitget 例外，保留它们的优先级或远程集缺失时的覆盖。前置广告例外中，非 Apple 主机保持精确匹配，4 条 Apple 广告规则使用 `DOMAIN-SUFFIX` 以避免子域名被 F 段 `apple.com` 放行。没有整体提前 Ads。共享统计脚本 `static.cloudflareinsights.com` 跟随主组。Stripe、Sentry、登录与支付域名未额外改道。
- [Apple 上游说明](https://github.com/blackmatrix7/ios_rule_script/blob/master/rule/Clash/Apple/README.md) 区分拆分版与完整版。完整集使用 `Apple_Classical.yaml` 和独立缓存。国区 iCloud、系统更新与 App Store 安装包/`mzstatic.com` 固定直连并走阿里 DoH；Apple TV+ 由独立的「🎬 Apple TV+」组接管并排在 `apple.com` 之前；其余苹果流量跟随「🍎 苹果服务」（默认 `🚀 节点选择`，保留 `DIRECT` 和全部节点手动切换，已有选择可覆盖它）。
- Gemini 规则集负责 `gemini.google.com` 和 `generativelanguage.googleapis.com`。Crypto 负责 Binance、Bybit、OKX、OKEx、Coinbase 和 Kraken。若这两个远程集失效或上游删改相应条目，相关域名可能落入后续规则。更新订阅后应核对实际命中。
- 两个 CNIP 匹配共享一个下载文件。第一个不触发解析，第二个为剩余域名兜底。DNS 的 `respect-rules` 和 `follow-rule` 分别适配 Mihomo 和 Stash。

## 常见修改

- **加 AI 域名：** OpenAI 域名加在 `config.rules` 的 D 段 OpenAI 列表，其他 AI 域名加在后面的「Gemini / 其他 AI」列表。
- **调整 AI / OpenAI 手动候选：** 修改 `aiWhitelist`。
- **调整美国故障转移候选：** 同步修改 `US_FAILOVER_WHITELIST` 和 桌面共用监控的 `ALLOWED`，以及相关测试。不要同时修改 Claude 白名单。
- **调整 Claude 候选节点：** 修改 `CLAUDE_WHITELIST`，并确认订阅中名称精确匹配。全部缺失时 Claude 使用 `REJECT`，不会从其他组自动挑选。
- **新增分组：** 在 `G` 中加分组名，在 `config["proxy-groups"]` 中加分组，再把规则指向它。

## 更新流程

1. 修改 `substore.js`，同步更新 README 和 [更新记录](CHANGELOG.md)，先测试，在独立分支提交 PR，确认并获准后再合并到 `main`。
2. 等几分钟，让 GitHub Raw 链接更新。
3. 在 Sub-Store 重新生成或预览文件，再在 Clash Verge 中更新订阅并确认当前启用的配置。
4. 在「代理」页检查主组、AI服务和 OpenAI 选中美国故障转移组；确认 Claude 仅包含订阅中存在的 `Dedione-V-La`、`Digital-V-洛杉矶`、`Digital-H-洛杉矶`、`Panstar-V-洛杉矶`、`Panstar-US-Socks5`、`Host-V-美国`、`Host-V-家宽`（全部缺失时 `REJECT`）；必要时重新手动选择正确选项。
5. 断开并重新建立需要验证的连接，再查看命中规则和实际代理链。

## 最近验证范围

运行 `node --check substore.js`、`node --check mac/sticky-override.js`、`node --test test/substore.test.cjs`、`python3 -m unittest discover -s test -p "test_*.py"`。JS 测试用 JSON 模拟 Sub-Store 配置读写，覆盖 Claude 128 种候选组合、白名单、缺失、重名、空输入、分组默认、规则顺序和 Mac 扩展；Python 测试覆盖连续失败、健康不切回、全部失效、控制器错误、手动选择竞争、本地模拟 HTTP 接口等行为。测试不会读取真实订阅、安装后台任务或连接实际代理。上线前仍需客户端验证。

### 历史版本验证

2026-11-09 历史版本 ST 第一阶段 Fail-Closed 修改（唯一节点行为已于 2026-11-12 调整）：105 组模拟节点输入（含目标缺失、重名、无节点及混合随机用例），共 1,051 项断言通过；验证 ST 的唯一候选、缺失时 `REJECT`、`default-selected`、`empty-fallback`、其余分组与规则集/规则完全一致。使用 JavaScript + JSON 桥接模拟 Sub-Store YAML 接口，**尚未在 Stash/Mihomo 客户端、实际节点断连或真实出口 IP 环境验证**。

2026-11-09 删除自动选择的脚本改动已完成以下本地检查：

- Node.js v20.20.1 独立语法检查和模拟配置生成。
- 109 组输入（含 100 组固定种子的随机输入），共 326 项检查全部通过；覆盖正常输入、缺失节点、空节点、重名、保留名称冲突和 `$files[0]` 回退。
- 对测试输入比较新旧输出，确认只删除自动选择组及其候选引用；代理引用有效，分流规则和规则集内容不变。正常输出为 10 个代理组、17 个规则集、97 条规则。
- 使用 JSON 桥接模拟 `ProxyUtils.yaml` 接口，另用 PyYAML 验证输出对象的 YAML 序列化往返。

以上检查不代表 Sub-Store 原生 YAML 库或 Mihomo 内核实测，也未验证远程规则下载和客户端实际出口；已知边界保持原样，不属于本次已修复内容。详细变更见 [更新记录](CHANGELOG.md)。

## 交易所分流排查

`bitget.com` 及其子域名（如 `api.bitget.com`、`ws.bitget.com`）由显式规则指向「💱 交易所」，优先于 `Foreign` 和 `MATCH`。另外，`krbitget.com`、`bitgetapps.com`、`bitgetapp.com` 及其子域名也走「💱 交易所」。根据客户端连接记录，还为 `appapi.gdrichem.com`、`appapi.abcdstable.com`、`www.abcdstable.com`、`stream.abcdstable.com` 添加了精确域名规则，避免扩大到同域名下的其他业务。此前核验时远程 Crypto 规则集未包含 Bitget；远程内容可能更新，实际使用需核对当前规则集和连接记录。

遇到交易所请求显示「🚀 节点选择」时：

1. 在 Clash Verge「连接」中查看目标域名、命中规则和完整代理链。
2. 如果命中交易所规则，但代理链含「💱 交易所 → 🚀 节点选择」，请检查交易所分组的当前选项。`store-selected` 会保留手动选择；脚本中的默认 `DIRECT` 不会覆盖它。
3. 如果 `bitget.com` 或其子域名命中 `Foreign` / `MATCH`，检查当前生效配置是否包含 `DOMAIN-SUFFIX,bitget.com,💱 交易所`，并确认 Sub-Store 文件已重新生成、Clash Verge 已更新并启用该配置。
4. 如果是其他域名或仅显示 IP，先记录目标及命中规则，再确认是否属于交易所；共享 CDN 不应整段加入交易所规则。
5. 配置更新后重新建立连接再检查，已有长连接不能作为新规则生效的依据。

## 注意

- `main` 上的脚本会直接被 Sub-Store 使用，推送前先确认语法无误。
- 脚本运行时能读取全部节点信息，请保护好 GitHub 账号，并只引用自己的仓库。
- 当前脚本还将 `facebook.com`、`fbcdn.net`、`meta.com` 的域名后缀指向 🤖 AI服务，匹配范围不只限于 Meta AI 页面。
