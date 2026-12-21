// Clash Verge Rev 订阅扩展脚本；仅在安装桌面端监控程序的客户端使用。
// Mac / Windows 共用此扩展；其他客户端继续使用共享订阅的原生 fallback。
function main(config) {
  const group = (config["proxy-groups"] || []).find(g => g.name === "🇺🇸 美国故障转移");
  if (!group || group.type !== "fallback") return config;
  // select 持久化已选节点，避免原生 fallback 自动切回优先节点。
  group.type = "select";
  group["default-selected"] = group.proxies[0] || "REJECT";
  for (const key of ["url", "interval", "timeout", "lazy", "expected-status"]) {
    delete group[key];
  }
  return config;
}
