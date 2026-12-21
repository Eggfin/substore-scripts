# Mac 粘性故障转移

本页用于 macOS Clash Verge Rev / Mihomo；Windows 请参阅 [Windows 安装说明](../windows/README.md)。两端共用监控核心和扩展脚本，已安装的 Mac 无需重装。共享订阅本身使用优先级 fallback，iOS Stash 等其他设备无需安装脚本，但可能自动切回首选节点；Mac 用本地 select + watchdog 实现粘性行为。

## 安装前

- 首先备份正在使用的订阅与扩展配置。**不要在远程失联风险下直接替换当前运行配置。** 先在 Mac 本机测试。
- 在 Sub-Store 使用本分支（测试尚未合并时）或已获准合并后的脚本生成独立测试订阅；在 Clash Verge 的代理页面确保三个业务组可选 `🇺🇸 美国故障转移`。
- 在 Clash Verge 订阅的扩展脚本中使用 [sticky-override.js](sticky-override.js) 全文。如果已有订阅扩展，请合并其中的逻辑，不要覆盖原有逻辑。仅给这个订阅使用，不要全局覆盖。
- 保证本地 Mihomo HTTP API 已开启，例如 `127.0.0.1:9090`，以 Clash Verge 实际端口为准。在客户端设置安全的非空 secret；保留已有安全配置。不要监听 `0.0.0.0`，不要将 secret 或配置文件放进 GitHub。
- Mac 需有 Python 3。确认 `python3 --version` 正常。以下命令在仓库根目录执行。安装不会修改 Sub-Store、Clash Verge 生产配置，也不会重启内核。

## 本机安装和前台验证

```sh
umask 077
install -d -m 700 "$HOME/.config/substore-us-failover"
install -m 700 mac/sticky_watchdog.py "$HOME/.config/substore-us-failover/sticky_watchdog.py"
```

在本机文本编辑器建立文件 `~/.config/substore-us-failover/controller.json`：

```json
{
  "port": 9090,
  "secret": "替换为你的实际本地控制器密钥（ASCII）"
}
```

用实际端口和密钥替换占位符。不要把密钥作为命令行参数。设置权限并前台运行：

```sh
chmod 600 "$HOME/.config/substore-us-failover/controller.json"
python3 "$HOME/.config/substore-us-failover/sticky_watchdog.py" --config "$HOME/.config/substore-us-failover/controller.json"
```

确认无授权错误、无“不是 Selector”的警告。监控程序只修改美国专用组的当前节点，不修改任何其他策略组。正常时只探测当前节点，每轮探测完等待 15 秒；连续两次 5 秒超时或确认的不可用响应才依顺序探测其他候选。重新读取策略组以尽量避免覆盖期间发生的用户选择。全部不可用时保留失效节点，不选直连；当候选恢复可用才切换。API 本身失效或授权错误不视为节点失效。停止前台监控：Ctrl+C。

请在有本机访问能力时进行真实故障演练：模拟当前节点失效，观察切换后的新连接；恢复主节点后确认当前健康备用节点不回切。所有三个业务组需要手动选中美国专用组（客户端可能记住历史选项）。若选择其他手动入口，则绕开本专组。

## 登录后自动运行（可选）

前台验证后再执行以下命令。使用当前 shell 找到的真实 Python 路径，自动写出专用 LaunchAgent plist；已有同名 LaunchAgent 不覆盖。

```sh
python3 - <<'PY'
import pathlib, plistlib, shutil, sys
home = pathlib.Path.home()
directory = home / ".config/substore-us-failover"
target = home / "Library/LaunchAgents/com.eggfin.substore-us-failover.plist"
target.parent.mkdir(parents=True, exist_ok=True)
python = shutil.which("python3") or sys.executable
data = {
    "Label": "com.eggfin.substore-us-failover",
    "ProgramArguments": [python, str(directory / "sticky_watchdog.py"),
                         "--config", str(directory / "controller.json")],
    "RunAtLoad": True, "KeepAlive": True, "ThrottleInterval": 30,
    "StandardOutPath": str(directory / "watchdog.log"),
    "StandardErrorPath": str(directory / "watchdog.log")
}
with target.open("xb") as f:
    plistlib.dump(data, f)
target.chmod(0o600)
print(target)
PY
plutil -lint "$HOME/Library/LaunchAgents/com.eggfin.substore-us-failover.plist"
launchctl bootstrap "gui/$(id -u)" "$HOME/Library/LaunchAgents/com.eggfin.substore-us-failover.plist"
launchctl print "gui/$(id -u)/com.eggfin.substore-us-failover"
```

查看日志：

```sh
tail -f "$HOME/.config/substore-us-failover/watchdog.log"
```

监控依赖登录后的用户会话、Clash Verge 内核运行和 Mac 保持唤醒。LaunchAgent 会重启监控脚本，不会启动或修复 Clash Verge，也不能保证远程应用自动重连。控制器密钥变化后修改本地文件并重启该 LaunchAgent。日志可按需轮转。

## 回滚

1. 停止监控：`launchctl bootout "gui/$(id -u)/com.eggfin.substore-us-failover"`。
2. 移除本订阅的粘性扩展逻辑并重新应用测试订阅，恢复原生 fallback。保留先前的其他扩展。
3. 如需完全恢复，切回原 Sub-Store 订阅和原代理组选项。
4. 不再使用监控时，手动移除对应 LaunchAgent plist 和本地私有目录。

## 边界

本方案仅按节点名称限制候选，不验证出口 IP 或地理位置，也不是系统级 Kill Switch。健康检测地址可达不代表 OpenAI 所有服务均可达。原有连接可能因节点掉线而断开，既有长连接不会迁移到新代理。配置重载及节点改名也可能重新选择节点；正常运行中监控不会因主节点恢复或更低延迟而切回。

参考：[Mihomo API](https://wiki.metacubex.one/en/api/)、[Clash Verge Rev 扩展脚本](https://www.clashverge.dev/guide/extend.html)。
