import importlib.util
import json
import pathlib
import threading
import unittest
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, unquote, urlsplit

SCRIPT = pathlib.Path(__file__).resolve().parents[1] / "mac" / "sticky_watchdog.py"
A = "Host-V-美国"
B = "Digital-V-洛杉矶"
C = "Dedione-V-La"
GROUP = "🇺🇸 美国故障转移"


def load_module():
    if not SCRIPT.exists():
        raise AssertionError("Mac 粘性故障转移监控程序尚未实现")
    spec = importlib.util.spec_from_file_location("watchdog", SCRIPT)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


class FakeController:
    def __init__(self):
        self.now = A
        self.status = {A: True, B: True, C: True}
        self.members = [A, B, C]
        self.kind = "Selector"
        self.probes = []
        self.switches = []
        self.race = False

    def group(self):
        return {"name": GROUP, "type": self.kind, "now": self.now, "all": self.members[:],
                "alive": True, "history": [], "testUrl": "", "emptyFallback": "REJECT"}

    def probe(self, name):
        self.probes.append(name)
        if self.race and name == B:
            self.now = C
        return self.status[name]

    def select(self, name):
        self.switches.append(name)
        self.now = name


class StickyTest(unittest.TestCase):
    def setUp(self):
        self.m = load_module()
        self.api = FakeController()
        self.watch = self.m.Watchdog(self.api, failure_threshold=2)

    def test_keep_healthy_selected_even_if_primary_recovers(self):
        self.api.now = B
        self.watch.tick()
        self.watch.tick()
        self.assertEqual(self.api.probes, [B, B])
        self.assertEqual(self.api.switches, [])

    def test_only_switch_after_two_failures_and_never_failback(self):
        self.api.status[A] = False
        self.watch.tick()
        self.assertEqual(self.api.switches, [])
        self.watch.tick()
        self.assertEqual(self.api.switches, [B])
        self.api.status[A] = True
        self.watch.tick()
        self.assertEqual(self.api.switches, [B])

    def test_success_resets_failure_count(self):
        self.api.status[A] = False
        self.watch.tick()
        self.api.status[A] = True
        self.watch.tick()
        self.api.status[A] = False
        self.watch.tick()
        self.assertEqual(self.api.switches, [])

    def test_skip_unavailable_backup_by_order_and_use_dedione(self):
        self.api.status.update({A: False, B: False})
        self.watch.tick()
        self.watch.tick()
        self.assertEqual(self.api.switches, [C])

    def test_no_healthy_member_or_foreign_member_never_switch(self):
        self.api.status.update({A: False, B: False, C: False})
        self.watch.tick()
        self.watch.tick()
        self.assertEqual(self.api.switches, [])
        self.api.members += ["DIRECT", "Tokyo"]
        self.watch.tick()
        self.assertEqual(self.api.switches, [])

    def test_api_failure_interrupts_consecutive_failures(self):
        self.api.status[A] = False
        self.watch.tick()
        self.api.status[A] = self.m.ApiError("controller offline")
        original = self.api.probe
        def failing_probe(name):
            raise self.m.ApiError("controller offline")
        self.api.probe = failing_probe
        self.watch.tick()
        self.api.probe = original
        self.api.status[A] = False
        self.watch.tick()
        self.assertEqual(self.api.switches, [])

    def test_dont_override_user_change_during_probe(self):
        self.api.status[A] = False
        self.api.race = True
        self.watch.tick()
        self.watch.tick()
        self.assertEqual(self.api.now, C)
        self.assertEqual(self.api.switches, [])

    def test_refuse_native_fallback_and_empty_group(self):
        self.api.kind = "Fallback"
        self.watch.tick()
        self.api.kind = "Selector"
        self.api.members = ["REJECT"]
        self.api.now = "REJECT"
        self.watch.tick()
        self.assertEqual(self.api.probes, [])
        self.assertEqual(self.api.switches, [])


class ControllerTest(unittest.TestCase):
    def test_http_endpoint_timeout_auth_and_selection(self):
        module = load_module()
        seen = []
        class Handler(BaseHTTPRequestHandler):
            def log_message(self, *args):
                pass
            def do_GET(self):
                u = urlsplit(self.path)
                seen.append((self.command, unquote(u.path), parse_qs(u.query), self.headers.get("Authorization")))
                if self.headers.get("Authorization") != "Bearer local-test":
                    self.send_response(401); self.end_headers(); return
                if u.path.endswith("/delay"):
                    if unquote(u.path).endswith(A + "/delay"):
                        self.send_response(504); self.end_headers(); return
                    self.send_response(200); self.end_headers(); self.wfile.write(b'{"delay": 250}'); return
                self.send_response(200); self.end_headers()
                self.wfile.write(json.dumps({"type": "Selector", "now": A, "all": [A,B]}).encode())
            def do_PUT(self):
                payload = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
                seen.append((self.command, unquote(self.path), payload, self.headers.get("Authorization")))
                self.send_response(204); self.end_headers()
        with ThreadingHTTPServer(("127.0.0.1", 0), Handler) as server:
            th = threading.Thread(target=server.serve_forever, daemon=True)
            th.start()
            try:
                port = server.server_port
                c = module.Controller(port, "local-test")
                self.assertEqual(c.group()["now"], A)
                self.assertFalse(c.probe(A))
                self.assertTrue(c.probe(B))
                c.select(B)
                self.assertEqual(seen[1][2], {"url": ["https://www.gstatic.com/generate_204"], "timeout": ["5000"], "expected": ["204"]})
                self.assertEqual(seen[-1], ("PUT", "/proxies/" + GROUP, {"name": B}, "Bearer local-test"))
                with self.assertRaises(module.ApiError):
                    module.Controller(port, "invalid").probe(A)
            finally:
                server.shutdown()
                th.join()


if __name__ == "__main__":
    unittest.main()
