# Windows 上的 Clash Verge Rev 粘性故障转移

Windows 与 Mac 共用 [监控核心](../mac/sticky_watchdog.py) 和 [订阅扩展脚本](../mac/sticky-override.js)，保留原来的 5 个美国节点白名单、15 秒轮询、两次连续失败才换节点的逻辑。Mac 已安装版本不需要重装。

## 安装

请在本机操作，而不是依赖唯一的远程会话；先备份 Clash Verge 当前订阅及现有扩展。以下步骤不应覆盖原有生产订阅。

1. 检查 Windows Clash Verge 的测试订阅已使用本仓库的 Sub-Store 脚本，能看到 `🇺🇸 美国故障转移`。
2. 该订阅使用 [粘性扩展脚本](../mac/sticky-override.js)（与 Mac 同一份），若已有扩展，请合并逻辑而非覆盖整份脚本。确认美国专组变为手动 `select` 类型。
3. 打开 Clash Verge 的外部控制器设置，确认 HTTP API 仅监听 `127.0.0.1`、端口和非空 ASCII secret。不要公开端口或密钥。
4. 安装标准 Windows Python 3（包含 `python.exe`、`pythonw.exe`），确保 `py -3 --version` 或 `python --version` 可用。
5. 下载本分支完整仓库（GitHub Code → Download ZIP，解压）或 clone 后切换到此分支，在仓库根目录以**当前登录用户**打开 PowerShell：

```powershell
.\windows\install.ps1
```

输入本地 HTTP API 端口和控制器密钥（隐藏输入）。安装脚本先执行只读检查，确认 API 和专组正常后才注册任务，并请求立即启动；它不会修改 Clash Verge 配置或订阅。若 PowerShell 执行策略拦截，请先按本机策略核验脚本来源、解除该下载文件的阻止；不要为此关闭系统级脚本安全策略。

安装使用 Windows DPAPI 加密 secret 到当前用户的本地配置，并限制新建监控目录的 ACL；不将凭据放入命令行、日志或 GitHub。Windows PowerShell 5.1 生成的 UTF-8 BOM 配置也可读取。

三个业务组（主节点选择、OpenAI、AI服务）均应在 Clash Verge 中手动选中美国故障转移组，因为保存的历史选择可能覆盖默认值。

## 查看状态

```powershell
$name = 'Eggfin-US-Failover-' + [System.Security.Principal.WindowsIdentity]::GetCurrent().User.Value
Get-ScheduledTask -TaskName $name
Get-ScheduledTaskInfo -TaskName $name
Get-Content "$env:LOCALAPPDATA\Eggfin\SubstoreUSFailover\watchdog.log" -Wait
```

任务使用 `pythonw.exe` 无控制台运行，当前用户登录后自动启动，不需要系统管理员权限的高权限任务。日志自动轮转（每个文件最多约 1 MB，保留两份备份）。任务计划程序会尝试重启异常退出的监控进程；Clash Verge 自己仍要保持运行。

实际演练：当前节点连续两次检测失败后，应顺序检查其他候选；找到正常节点才切换。恢复主节点后，健康的备用节点仍应保持。只读预检通过并不证明代理真实可用，务必在 Windows 本机验证实际连接。

## 停止、卸载和回滚

仅移除任务（保留本地加密配置及日志）：

```powershell
.\windows\uninstall.ps1
```

彻底移除任务及本工具的已知本地文件（包括密钥密文、日志）：

```powershell
.\windows\uninstall.ps1 -RemoveData
```

需要重新安装或修改 API secret / 端口时，先停止并卸载，确认需要清理的文件后使用 `-RemoveData`，再运行安装程序。安装程序不会覆盖已有任务或安装目录。

最后在 Clash Verge 订阅中移除粘性扩展逻辑、重新应用订阅即可恢复原生 fallback。若只卸载监控而不移除扩展，则该组仍为手动 select，不再自动切换。

## 测试与限制

在仓库根目录运行（需要 Node.js、Python 3）：

```powershell
node --check substore.js
node --check mac/sticky-override.js
node --test test/substore.test.cjs
python -m unittest discover -s test -p "test_*.py"
```

Windows 特有的 DPAPI 往返测试只在原生 Windows 执行；Linux 离线测试无法替代 Windows 实际安装、任务计划程序验证或真实 Mihomo 节点故障演练。监控只在当前用户登录、系统唤醒、Clash Verge 运行时有效，无法修复 Clash Verge 崩溃或迁移存量长连接。

参考：[Windows DPAPI](https://learn.microsoft.com/windows/win32/api/dpapi/nf-dpapi-cryptunprotectdata)、[任务计划程序设置](https://learn.microsoft.com/powershell/module/scheduledtasks/new-scheduledtasksettingsset)。
