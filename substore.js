// Sub-Store → Mihomo / Stash 共用分流

const config = ProxyUtils.yaml.safeLoad(
  $content ?? $files[0]
) || {};

const nodes = Array.isArray(config.proxies)
  ? config.proxies : [];

if (!nodes.length) {
  throw new Error("all-vps 没有可用节点");
}

// ========== 1. 代理组 ==========

const G = {
  main: "🚀 节点选择",
  usFailover: "🇺🇸 美国故障转移",
  crypto: "💱 交易所",
  ai: "🤖 AI服务",
  openai: "🟢 OpenAI",
  claude: "Claude",
  telegram: "✈️ Telegram",
  youtube: "📺 YouTube",
  push: "🔔 Apple Push",
  pushSpeed: "⚡ 推送自动优选",
  pushAuto: "🔔 推送故障转移",
  appleTv: "🎬 Apple TV+",
  apple: "🍎 苹果服务",
  ads: "🛑 广告拦截",
  final: "🐟 漏网之鱼"
};

// 节点名称去重
const used = new Set([
  "DIRECT", "REJECT", "GLOBAL", ...Object.values(G)
]);

for (const node of nodes) {
  const original = String(node.name || "未命名节点");
  let name = original;
  let n = 2;

  while (used.has(name)) {
    name = `${original} #${n++}`;
  }

  node.name = name;
  used.add(name);
}

const names = nodes.map(n => n.name);

// AI / OpenAI 仅显示指定白名单内现有节点，移除日本节点，另保留「节点选择」
const HOST_US = "Host-V-美国";
const HOST_HOME = "Host-V-家宽";
const PANSTAR_NODE = "Panstar-V-洛杉矶";
const PANSTAR_US_SOCKS5 = "Panstar-US-Socks5";
const DEDIONE_NODE = "Dedione-V-La";
// 主策略组保留原来的全部手动入口；默认使用美国故障转移组。
const mainDefault = names.includes(DEDIONE_NODE) ? DEDIONE_NODE : (names.includes(HOST_US) ? HOST_US : names[0]);
const mainNodes = [G.usFailover, mainDefault, ...names.filter(name => name !== mainDefault), "DIRECT"];
const aiWhitelist = [
  DEDIONE_NODE,
  "Digital-V-洛杉矶",
  "Digital-H-洛杉矶",
  PANSTAR_NODE,
  PANSTAR_US_SOCKS5,
  HOST_US,
  "Host-H",
  HOST_HOME
];
const existingNodes = preferredNames => preferredNames.filter(name => names.includes(name));
// 故障转移仅允许确认过的美国节点。不要按模糊名称匹配，或加入其他策略组。
const US_FAILOVER_WHITELIST = [
  DEDIONE_NODE,
  "Digital-V-洛杉矶",
  "Digital-H-洛杉矶",
  PANSTAR_NODE,
  PANSTAR_US_SOCKS5,
  HOST_US
];
const usFailoverNodes = existingNodes(US_FAILOVER_WHITELIST);
// 推送优先 Host 美国，其次 Panstar 洛杉矶，其他候选保持美国白名单顺序。
const pushNodes = existingNodes([
  HOST_US, PANSTAR_NODE,
  ...US_FAILOVER_WHITELIST.filter(n => n !== HOST_US && n !== PANSTAR_NODE)
]);
const aiNodes = [G.usFailover, ...existingNodes(aiWhitelist), G.main];

// Telegram / YouTube 排除三个 Host 节点；保留节点选择
const mediaExcluded = new Set([HOST_US, "Host-H", HOST_HOME]);
const mediaNodes = [
  G.main,
  ...names.filter(name => !mediaExcluded.has(name))
];

// 香港节点按名称动态识别：香港、Hong Kong、HongKong、HK / HKG（含数字后缀）
const hkPattern = /香港|hong[ _-]*kong|(?:^|[ _-])hkg?(?=[0-9]|$|[ _-])/i;
const hkNodes = names.filter(name => hkPattern.test(name));

// Claude 仅允许白名单内存在的美国节点；全部缺失时显式拒绝，避免空组回退 DIRECT
const CLAUDE_WHITELIST = [
  DEDIONE_NODE,
  "Digital-V-洛杉矶",
  "Digital-H-洛杉矶",
  PANSTAR_NODE,
  PANSTAR_US_SOCKS5,
  HOST_US,
  HOST_HOME
];
const availableClaudeNodes = existingNodes(CLAUDE_WHITELIST);
const claudeNodes = availableClaudeNodes.length ? availableClaudeNodes : ["REJECT"];

config.mode = "rule";
config["allow-lan"] = false;
config["log-level"] = "info";
config["unified-delay"] = true;
config.profile = {
  ...(config.profile || {}),
  "store-selected": true
};

// Mihomo 和 Stash 使用不同的开关让 DoH 连接遵循分流规则。
const domesticDoh = "https://223.5.5.5/dns-query";
config.dns = {
  enable: true,
  "enhanced-mode": "fake-ip",
  "respect-rules": true,
  "follow-rule": true,
  "default-nameserver": [domesticDoh],
  "proxy-server-nameserver": [domesticDoh],
  nameserver: ["https://1.1.1.1/dns-query"],
  "nameserver-policy": {
    "+.cn": domesticDoh,
    "+.icloud.com": domesticDoh,
    "+.icloud-content.com": domesticDoh,
    "+.apple-cloudkit.com": domesticDoh,
    "+.apple-livephotoskit.com": domesticDoh,
    "iosapps.itunes.apple.com": domesticDoh,
    "osxapps.itunes.apple.com": domesticDoh,
    "rule-set:CN": domesticDoh,
    "rule-set:AppleCN": domesticDoh
  }
};

const healthCheckOptions = {
  url: "http://www.gstatic.com/generate_204",
  interval: 300,
  timeout: 5000,
  lazy: true,
  "expected-status": 204
};

// TUN 和监听端口由客户端控制。
config["proxy-groups"] = [
  // GLOBAL 仅包含实际代理节点，不包含策略组或内置直连选项。
  {
    name: "GLOBAL",
    type: "select",
    proxies: [...names]
  },
  // 非 Mac/Windows 客户端使用原生优先级故障转移；空白名单显式拒绝，避免 Stash 直连。
  usFailoverNodes.length ? {
    name: G.usFailover,
    type: "fallback",
    ...healthCheckOptions,
    proxies: usFailoverNodes,
    "empty-fallback": "REJECT"
  } : {
    name: G.usFailover,
    type: "select",
    proxies: ["REJECT"],
    "default-selected": "REJECT",
    "empty-fallback": "REJECT"
  },
  {
    name: G.main,
    type: "select",
    "default-selected": G.usFailover,
    proxies: mainNodes
  },
  {
    name: G.crypto,
    type: "select",
    proxies: ["DIRECT", G.main, ...hkNodes]
  },
  ...[G.ai, G.openai].map(name => ({
    name,
    type: "select",
    "default-selected": aiNodes[0],
    proxies: aiNodes
  })),
  {
    name: G.claude,
    type: "select",
    "default-selected": claudeNodes[0],
    "empty-fallback": "REJECT",
    proxies: claudeNodes
  },
  ...[G.telegram, G.youtube].map(name => ({
    name,
    type: "select",
    proxies: mediaNodes
  })),
  {
    name: G.pushSpeed,
    type: "url-test",
    ...healthCheckOptions,
    tolerance: 80,
    proxies: [...names]
  },
  // 白名单为空时省略故障转移，自动优选和手动选择不受影响。
  ...(pushNodes.length ? [{
    name: G.pushAuto,
    type: "fallback",
    ...healthCheckOptions,
    proxies: pushNodes
  }] : []),
  {
    name: G.push,
    type: "select",
    "default-selected": G.pushSpeed,
    proxies: [G.pushSpeed, ...(pushNodes.length ? [G.pushAuto] : []), "DIRECT", ...names]
  },
  {
    name: G.appleTv,
    type: "select",
    "default-selected": G.main,
    proxies: [G.main, ...names]
  },
  {
    name: G.apple,
    type: "select",
    "default-selected": G.main,
    proxies: [G.main, "DIRECT", ...names]
  },
  {
    name: G.ads,
    type: "select",
    proxies: ["REJECT", "DIRECT"]
  },
  {
    name: G.final,
    type: "select",
    proxies: [G.main, "DIRECT", ...names]
  }
];

// ========== 2. 远程规则集 ==========

const meta =
  "https://raw.githubusercontent.com/MetaCubeX/meta-rules-dat/meta/geo/";

const bm =
  "https://raw.githubusercontent.com/blackmatrix7/ios_rule_script/master/rule/Clash/";

function mrs(name, category, file, behavior = "domain") {
  return {
    type: "http",
    behavior,
    format: "mrs",
    url: meta + category + "/" + file + ".mrs",
    path: "./ruleset/v2-" + name + ".mrs",
    interval: 86400,
    proxy: G.main
  };
}

function classical(name, category, file = category) {
  return {
    type: "http",
    behavior: "classical",
    format: "yaml",
    url: bm + category + "/" + file + ".yaml",
    path: "./ruleset/v2-" + name + ".yaml",
    interval: 86400,
    proxy: G.main
  };
}

config["rule-providers"] = {
  // AI 服务
  OpenAI: classical("openai", "OpenAI"),
  Gemini: classical("gemini", "Gemini"),
  Copilot: classical("copilot", "Copilot"),

  // 专项服务
  Crypto: classical("crypto", "Crypto"),
  // Apple.yaml 只有拆分后的非域名部分。完整集使用独立缓存，避免沿用旧文件。
  Apple: classical("apple-classical", "Apple", "Apple_Classical"),
  AppleCN: mrs("apple-cn", "geosite", "apple-cn"),

  // 通用分流
  Ads: mrs("ads", "geosite", "category-ads-all"),
  CN: mrs("cn", "geosite", "cn"),
  CNIP: mrs("cnip", "geoip", "cn", "ipcidr"),
  Foreign: mrs("foreign", "geosite", "geolocation-!cn"),

  // 常用国外服务
  GitHub: mrs("github", "geosite", "github"),
  YouTube: mrs("youtube", "geosite", "youtube"),
  Telegram: mrs("telegram", "geosite", "telegram"),
  TelegramIP: mrs(
    "telegramip", "geoip", "telegram", "ipcidr"
  )
};

// ========== 3. 分流规则 ==========

const suffix = (domains, target) =>
  domains.map(d => `DOMAIN-SUFFIX,${d},${target}`);
const exact = (domains, target) =>
  domains.map(d => `DOMAIN,${d},${target}`);

config.rules = [
  // DoH 连接按上游 IP 分流。
  "IP-CIDR,223.5.5.5/32,DIRECT,no-resolve",
  `IP-CIDR,1.1.1.1/32,${G.main},no-resolve`,

  // A. 局域网和本地地址直连
  "DOMAIN-SUFFIX,localhost,DIRECT",
  "DOMAIN-SUFFIX,local,DIRECT",
  "DOMAIN-SUFFIX,lan,DIRECT",
  "IP-CIDR,127.0.0.0/8,DIRECT,no-resolve",
  "IP-CIDR,10.0.0.0/8,DIRECT,no-resolve",
  "IP-CIDR,172.16.0.0/12,DIRECT,no-resolve",
  "IP-CIDR,192.168.0.0/16,DIRECT,no-resolve",
  "IP-CIDR,169.254.0.0/16,DIRECT,no-resolve",
  "IP-CIDR6,fc00::/7,DIRECT,no-resolve",
  "IP-CIDR6,fe80::/10,DIRECT,no-resolve",

  // APNs 与相关 CDN，优先于通用 Apple、CN 和其他远程规则集。
  `DOMAIN-SUFFIX,push.apple.com,${G.push}`,
  `IP-CIDR,17.249.0.0/16,${G.push},no-resolve`,
  `IP-CIDR,17.252.0.0/16,${G.push},no-resolve`,
  `IP-CIDR,17.57.144.0/22,${G.push},no-resolve`,
  `IP-CIDR,17.188.128.0/18,${G.push},no-resolve`,
  `IP-CIDR,17.188.20.0/23,${G.push},no-resolve`,
  `IP-CIDR6,2620:149:a44::/48,${G.push},no-resolve`,
  `IP-CIDR6,2403:300:a42::/48,${G.push},no-resolve`,
  `IP-CIDR6,2403:300:a51::/48,${G.push},no-resolve`,
  `IP-CIDR6,2a01:b740:a42::/48,${G.push},no-resolve`,
  `DOMAIN-SUFFIX,push.apple.com.cn,${G.push}`,
  `DOMAIN-SUFFIX,akadns.net,${G.push}`,
  `DOMAIN-KEYWORD,apple.com.edgekey.net,${G.push}`,

  // B. 汽水音乐优先直连
  "DOMAIN-SUFFIX,qishui.com,DIRECT",
  "DOMAIN,qishui.douyin.com,DIRECT",

  // C. Anthropic / Claude → Claude
  ...suffix([
    "anthropic.com",
    "claude.ai",
    "claude.com",
    "clau.de",
    "claude.app",
    "claude.dev",
    "claude.new",
    "claude.site",
    "chatbotclaude.com",
    "claudeacademy.com",
    "claudemcpclient.com",
    "claudemcpcontent.com",
    "claudepages.dev",
    "claudestudio.com",
    "claudeusercontent.com"
  ], G.claude),

  // 精确例外优先于服务大类。保留广告组开关，Apple 广告覆盖子域名避免被 F 段放行。
  ...exact([
    "pixel.facebook.com",
    "analytics.facebook.com",
    "browser-intake-datadoghq.com"
  ], G.ads),
  ...suffix([
    "advertising.apple.com",
    "api-adservices.apple.com",
    "iad.apple.com",
    "iadsdk.apple.com"
  ], G.ads),
  // 共享的 Cloudflare 统计脚本不跟随 OpenAI / Copilot 专组。
  `DOMAIN,static.cloudflareinsights.com,${G.main}`,

  // D. 核心域名显式保留，避免 OpenAI 远程集缺失时落入其他组。
  ...suffix([
    "openai.com",
    "chatgpt.com",
    "oaistatic.com",
    "oaiusercontent.com"
  ], G.openai),
  `RULE-SET,OpenAI,${G.openai},no-resolve`,

  // Gemini / 其他 AI
  ...suffix([
    "grok.com",
    "x.ai",
    "perplexity.ai",
    "poe.com",
    "cursor.com",
    "cursor.sh",
    "codeium.com",
    "windsurf.com",
    "githubcopilot.com",
    // Muse / Meta AI
    "muse.ai",
    "meta.ai",
    "metaaivm.com",
    "meta.com",
    "facebook.com",
    "fbcdn.net"
  ], G.ai),
  // Gemini 集已覆盖 gemini.google.com 和 generativelanguage.googleapis.com。
  `DOMAIN,aistudio.google.com,${G.ai}`,
  `RULE-SET,Gemini,${G.ai}`,
  `RULE-SET,Copilot,${G.ai},no-resolve`,

  // E. 通用交易所交给 Crypto，保留远程集未覆盖的 Bitget 例外。
  ...suffix([
    "bitget.com",
    // Bitget 客户端备用域名（连接记录确认）
    "krbitget.com",
    "bitgetapps.com",
    "bitgetapp.com"
  ], G.crypto),
  // 仅匹配连接记录中出现的主机，避免扩大到其他业务
  ...exact([
    "appapi.gdrichem.com",
    "appapi.abcdstable.com",
    "www.abcdstable.com",
    "stream.abcdstable.com"
  ], G.crypto),
  `RULE-SET,Crypto,${G.crypto}`,

  // F. 国区 iCloud、系统固件更新、App Store 安装包与静态资源直连；Apple TV+ 独立分流；其余核心 Apple 域名走苹果组。
  ...suffix([
    "icloud.com",
    "icloud-content.com",
    "apple-cloudkit.com",
    "apple-livephotoskit.com",
    "mzstatic.com"
  ], "DIRECT"),
  ...exact([
    "captive.apple.com",
    "swcdn.apple.com",
    "mesu.apple.com",
    "appldnld.apple.com",
    "updates.cdn-apple.com",
    "updates-http.cdn-apple.com",
    "iosapps.itunes.apple.com",
    "osxapps.itunes.apple.com"
  ], "DIRECT"),
  ...suffix([
    "tv.apple.com",
    "tv.applemusic.com"
  ], G.appleTv),
  ...exact([
    "uts-api.itunes.apple.com",
    "play.itunes.apple.com",
    "play-edge.itunes.apple.com",
    "hls.itunes.apple.com",
    "hls-amt.itunes.apple.com",
    "np-edge.itunes.apple.com",
    "apple-tv-plus-press.apple.com"
  ], G.appleTv),
  `DOMAIN-SUFFIX,apple.com,${G.apple}`,

  // G. 广告拦截
  // 常见手游第三方广告 SDK（AppLovin / Mintegral / Unity Ads / Vungle / InMobi / Google Ads 等）
  ...suffix([
    "applovin.com",
    "applvn.com",
    "mintegral.com",
    "mintegral.net",
    "mtgglobals.com",
    "mbridge.com",
    "rayjump.com",
    "unityads.unity3d.com",
    "vungle.com",
    "liftoff.io",
    "ironsrc.com",
    "chartboost.com",
    "pangle.io",
    "pangleglobal.com",
    "inmobi.com",
    "inmobi.cn",
    "adsensor.org",
    "doubleclick.net",
    "googlesyndication.com",
    "googleadservices.com",
    "adservice.google.com",
    "app-measurement.com"
  ], G.ads),
  `DOMAIN,ads-cloud.rovio.com,${G.ads}`,
  `RULE-SET,Ads,${G.ads}`,

  // H. 常见国外服务
  `RULE-SET,GitHub,${G.main}`,
  `RULE-SET,YouTube,${G.youtube}`,
  `RULE-SET,Telegram,${G.telegram}`,
  `RULE-SET,TelegramIP,${G.telegram},no-resolve`,

  // I. 中国大陆域名和已知 IP 直连，不为匹配 CNIP 主动解析域名
  "DOMAIN-SUFFIX,cn,DIRECT",
  `RULE-SET,CN,DIRECT`,
  `RULE-SET,CNIP,DIRECT,no-resolve`,

  // J. 国内域名、已知国内 IP 和广告不被完整 Apple 集抢走。
  `RULE-SET,Apple,${G.apple},no-resolve`,
  `RULE-SET,Foreign,${G.main}`,

  // K. 剩余域名可解析 IP，命中中国大陆地址则直连
  `RULE-SET,CNIP,DIRECT`,

  // L. 未匹配的流量
  `MATCH,${G.final}`
];

$content = ProxyUtils.yaml.dump(config);
