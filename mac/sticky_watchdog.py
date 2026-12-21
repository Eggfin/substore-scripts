#!/usr/bin/env python3
"""Local-only Mihomo watchdog for the dedicated US selector; no third-party dependencies."""
import argparse
import http.client
import json
import logging
import os
import pathlib
import stat
import time
from urllib.parse import quote, urlencode

GROUP = "🇺🇸 美国故障转移"
ALLOWED = frozenset({
    "Host-V-美国", "Digital-V-洛杉矶", "Digital-H-洛杉矶",
    "Panstar-V-洛杉矶", "Dedione-V-La"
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
            raise ApiError("美国组不是 Selector，请先启用 Mac 订阅扩展")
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


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--config", type=pathlib.Path, required=True,
                        help="包含本地 API port、secret 的 0600 JSON 文件")
    args = parser.parse_args()
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
    try:
        info = args.config.stat()
        if not stat.S_ISREG(info.st_mode) or info.st_uid != os.getuid() or info.st_mode & 0o077:
            raise ValueError("配置文件必须属于当前用户且权限为 0600")
        cfg = json.loads(args.config.read_text(encoding="utf-8"))
        controller = Controller(cfg["port"], cfg["secret"])
    except (OSError, ValueError, TypeError, KeyError) as exc:
        # JSON 解析错误可能包含输入片段，避免打印配置内容。
        parser.exit(2, "读取本地配置失败；检查 JSON、端口、非空 secret 与文件权限。\n")
    watchdog = Watchdog(controller)
    LOG.info("启动美国节点粘性故障转移监控，每 %s 秒检查当前节点", INTERVAL)
    while True:
        watchdog.tick()
        time.sleep(INTERVAL)


if __name__ == "__main__":
    main()
