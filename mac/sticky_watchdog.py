#!/usr/bin/env python3
"""Local-only Mihomo watchdog for the dedicated US selector; no third-party dependencies."""
import argparse
import http.client
import json
import logging
from logging.handlers import RotatingFileHandler
import os
import pathlib
import stat
import time
from urllib.parse import quote, urlencode

GROUP = "🇺🇸 美国故障转移"
ALLOWED = frozenset({
    "Host-V-美国", "Digital-V-洛杉矶", "Digital-H-洛杉矶",
    "Panstar-V-洛杉矶", "Panstar-US-Socks5", "Dedione-V-La"
})
TEST_URL = "https://www.gstatic.com/generate_204"
TIMEOUT_MS = 5000
INTERVAL = 15
LOG = logging.getLogger("us-failover")


class ApiError(Exception):
    """Controller/protocol failure, not a confirmed proxy outage."""


class Controller:
    def __init__(self, port, secret):
        if type(port) is not int or not 1 <= port <= 65535:
            raise ValueError("port 必须为本地 API 端口")
        if not isinstance(secret, str) or not secret or any(ord(c) < 32 or ord(c) > 126 for c in secret):
            raise ValueError("secret 必须是非空的可打印 ASCII 字符串")
        self.port = port
        self.secret = secret

    def request(self, method, path, payload=None):
        # 仅固定 loopback，直接 HTTP，不走系统代理，不跟随重定向。
        conn = http.client.HTTPConnection("127.0.0.1", self.port, timeout=TIMEOUT_MS / 1000 + 3)
        try:
            headers = {"Authorization": "Bearer " + self.secret}
            body = None
            if payload is not None:
                body = json.dumps(payload, ensure_ascii=False).encode()
                headers["Content-Type"] = "application/json"
            conn.request(method, path, body=body, headers=headers)
            response = conn.getresponse()
            return response.status, response.read()
        except (OSError, http.client.HTTPException, ValueError) as exc:
            # 不记录 URL、响应正文、认证头等可能敏感的信息。
            raise ApiError("本地控制器不可用") from exc
        finally:
            conn.close()

    @staticmethod
    def decode(data):
        try:
            value = json.loads(data)
        except (ValueError, UnicodeError) as exc:
            raise ApiError("控制器响应不是有效 JSON") from exc
        if not isinstance(value, dict):
            raise ApiError("控制器响应格式异常")
        return value

    def group(self):
        status, data = self.request("GET", "/proxies/" + quote(GROUP, safe=""))
        if status != 200:
            raise ApiError(f"读取美国策略组失败 (HTTP {status})")
        return self.decode(data)

    def probe(self, name):
        query = urlencode({"url": TEST_URL, "timeout": TIMEOUT_MS, "expected": "204"})
        status, data = self.request("GET", "/proxies/" + quote(name, safe="") + "/delay?" + query)
        # Mihomo getProxyDelay: 504 超时、503 节点测试失败；401/404/其他错误并不证明节点失效。
        if status in (503, 504):
            return False
        if status != 200:
            raise ApiError(f"节点测试接口异常 (HTTP {status})")
        delay = self.decode(data).get("delay")
        if type(delay) is not int or delay <= 0:
            raise ApiError("节点延迟响应格式异常")
        return True

    def select(self, name):
        if name not in ALLOWED:
            raise ApiError("拒绝选择非白名单节点")
        status, _ = self.request("PUT", "/proxies/" + quote(GROUP, safe=""), {"name": name})
        if status != 204:
            raise ApiError(f"策略组切换失败 (HTTP {status})")


class Watchdog:
    def __init__(self, api, failure_threshold=2):
        self.api = api
        self.threshold = failure_threshold
        self.last = None
        self.failures = 0

    def reset(self):
        self.last = None
        self.failures = 0

    @staticmethod
    def selection(group):
        members = group.get("all")
        current = group.get("now")
        if group.get("type") != "Selector":
            raise ApiError("美国组不是 Selector，请先启用桌面端粘性订阅扩展")
        if members == ["REJECT"] and current == "REJECT":
            return current, []
        if (not isinstance(members, list) or not members
                or not all(isinstance(n, str) and n in ALLOWED for n in members)
                or current not in members):
            raise ApiError("美国组候选与白名单不一致，停止自动操作")
        return current, members

    def tick(self):
        try:
            current, members = self.selection(self.api.group())
            if not members:
                self.reset()
                return
            if self.last != current:
                self.last = current
                self.failures = 0
            if self.api.probe(current):
                self.failures = 0
                return
            self.failures += 1
            LOG.warning("当前节点 %s 检测失败 (%s/%s)", current, self.failures, self.threshold)
            if self.failures < self.threshold:
                return
            # 只在确定当前节点失效时检查备用；不比较延迟。
            for candidate in members:
                if candidate == current or not self.api.probe(candidate):
                    continue
                # 最后再次读取，避免订阅更新或手动选择发生在检测过程中。
                live, live_members = self.selection(self.api.group())
                if live != current or live_members != members:
                    self.reset()
                    return
                self.api.select(candidate)
                LOG.info("故障切换：%s -> %s", current, candidate)
                self.reset()
                return
            LOG.warning("全部美国候选均不可用；保留当前节点，不改走直连")
        except ApiError as exc:
            self.reset()
            LOG.warning("%s；本轮不切换", exc)


def decrypt_windows_secret(encrypted):
    """Decrypt the DPAPI hex string generated by Windows PowerShell ConvertFrom-SecureString."""
    if os.name != "nt" or not isinstance(encrypted, str) or not encrypted:
        raise ValueError("Windows DPAPI 配置无效")
    import ctypes
    from ctypes import wintypes

    class Blob(ctypes.Structure):
        _fields_ = [("cbData", wintypes.DWORD), ("pbData", ctypes.POINTER(ctypes.c_ubyte))]

    ciphertext = bytes.fromhex(encrypted)
    if not ciphertext:
        raise ValueError("Windows DPAPI 密文为空")
    source = (ctypes.c_ubyte * len(ciphertext)).from_buffer_copy(ciphertext)
    input_blob = Blob(len(ciphertext), source)
    output_blob = Blob()
    crypt32 = ctypes.WinDLL("crypt32", use_last_error=True)
    kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)
    unprotect = crypt32.CryptUnprotectData
    unprotect.argtypes = [ctypes.POINTER(Blob), ctypes.c_void_p, ctypes.c_void_p,
                          ctypes.c_void_p, ctypes.c_void_p, wintypes.DWORD, ctypes.POINTER(Blob)]
    unprotect.restype = wintypes.BOOL
    free = kernel32.LocalFree
    free.argtypes = [ctypes.c_void_p]
    free.restype = ctypes.c_void_p

    # CRYPTPROTECT_UI_FORBIDDEN: 任务计划程序的后台解密不能弹窗。
    if not unprotect(ctypes.byref(input_blob), None, None, None, None, 1, ctypes.byref(output_blob)):
        raise ValueError("Windows DPAPI 解密失败；请用安装时的账号重新生成配置")
    try:
        return ctypes.string_at(output_blob.pbData, output_blob.cbData).decode("utf-16-le")
    finally:
        if output_blob.pbData:
            ctypes.memset(output_blob.pbData, 0, output_blob.cbData)
            free(ctypes.cast(output_blob.pbData, ctypes.c_void_p))


def load_controller(path, platform=None):
    platform = os.name if platform is None else platform
    info = path.stat()
    if not stat.S_ISREG(info.st_mode):
        raise ValueError("配置必须为普通文件")
    if platform != "nt" and (info.st_uid != os.getuid() or info.st_mode & 0o077):
        raise ValueError("配置文件必须属于当前用户且权限为 0600")
    # Windows PowerShell 5.1 的 UTF-8 JSON 可能带 BOM。
    cfg = json.loads(path.read_text(encoding="utf-8-sig"))
    if not isinstance(cfg, dict):
        raise ValueError("配置必须为 JSON 对象")
    if platform == "nt":
        if "secret" in cfg:
            raise ValueError("Windows 配置不允许明文密钥")
        secret = decrypt_windows_secret(cfg["secret_dpapi"])
    else:
        secret = cfg["secret"]
    return Controller(cfg["port"], secret)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--config", type=pathlib.Path, required=True,
                        help="Mac 使用 0600 JSON；Windows 使用当前用户 DPAPI 加密 JSON")
    parser.add_argument("--log-file", type=pathlib.Path, help="可选的轮转日志文件")
    parser.add_argument("--check", action="store_true", help="仅检查 API 和专组，不更改节点")
    args = parser.parse_args()
    handlers = None
    if args.log_file:
        handlers = [RotatingFileHandler(args.log_file, maxBytes=1024 * 1024,
                                        backupCount=2, encoding="utf-8")]
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s",
                        handlers=handlers)
    try:
        controller = load_controller(args.config)
    except (OSError, ValueError, TypeError, KeyError):
        # JSON 解析错误可能包含输入片段，避免打印配置内容。
        LOG.error("读取本地配置失败；检查端口、密钥与配置格式/权限。")
        return 2
    if args.check:
        try:
            _, members = Watchdog.selection(controller.group())
            if not members:
                raise ApiError("美国白名单无可用配置节点")
            LOG.info("本地 API 与美国专组检查通过；未更改节点")
            return 0
        except ApiError as exc:
            LOG.error("%s；未更改节点", exc)
            return 1
    watchdog = Watchdog(controller)
    LOG.info("启动美国节点粘性故障转移监控，每 %s 秒检查当前节点", INTERVAL)
    while True:
        watchdog.tick()
        time.sleep(INTERVAL)


if __name__ == "__main__":
    raise SystemExit(main())
