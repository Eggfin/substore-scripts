"""Cross-platform credential format checks; actual DPAPI compatibility test only on Windows."""
import json
import os
import pathlib
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch
from test_sticky_watchdog import load_module


class ConfigTest(unittest.TestCase):
    def setUp(self):
        self.m = load_module()
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.path = pathlib.Path(self.tmp.name) / "controller.json"

    def write(self, cfg, encoding="utf-8"):
        self.path.write_text(json.dumps(cfg), encoding=encoding)
        if os.name != "nt":
            self.path.chmod(0o600)

    def test_windows_accepts_bom_and_uses_only_dpapi_ciphertext(self):
        self.write({"port": 9090, "secret_dpapi": "010203"}, "utf-8-sig")
        with patch.object(self.m, "decrypt_windows_secret", return_value="local-test") as decrypt:
            c = self.m.load_controller(self.path, platform="nt")
        decrypt.assert_called_once_with("010203")
        self.assertEqual((c.port, c.secret), (9090, "local-test"))

    def test_windows_refuses_plaintext_secret(self):
        self.write({"port": 9090, "secret": "local-test"})
        with self.assertRaises((ValueError, KeyError)):
            self.m.load_controller(self.path, platform="nt")

    def test_windows_failure_does_not_fallback_to_plaintext(self):
        self.write({"port": 9090, "secret_dpapi": "bad", "secret": "local-test"})
        with patch.object(self.m, "decrypt_windows_secret", side_effect=ValueError("bad ciphertext")):
            with self.assertRaises(ValueError):
                self.m.load_controller(self.path, platform="nt")

    def test_read_only_preflight_does_not_change_proxy(self):
        from test_sticky_watchdog import FakeController
        controller = FakeController()
        with patch.object(self.m, "load_controller", return_value=controller), patch.object(
            sys, "argv", ["watchdog", "--config", str(self.path), "--check"]
        ):
            self.assertEqual(self.m.main(), 0)
            controller.kind = "Fallback"
            self.assertEqual(self.m.main(), 1)
        self.assertEqual(controller.switches, [])
        self.assertEqual(controller.probes, [])

    @unittest.skipIf(os.name == "nt", "POSIX permissions only")
    def test_mac_keeps_old_config_and_rejects_world_readable_file(self):
        self.write({"port": 9090, "secret": "local-test"})
        self.assertEqual(self.m.load_controller(self.path, platform="posix").secret, "local-test")
        self.path.chmod(0o644)
        with self.assertRaises(ValueError):
            self.m.load_controller(self.path, platform="posix")

    @unittest.skipUnless(os.name == "nt", "requires native Windows DPAPI")
    def test_real_powershell_secure_string_roundtrip(self):
        encrypted = subprocess.check_output([
            "powershell.exe", "-NoProfile", "-NonInteractive", "-Command",
            "ConvertFrom-SecureString (ConvertTo-SecureString 'local-test' -AsPlainText -Force)"
        ], text=True).strip()
        self.write({"port": 9090, "secret_dpapi": encrypted}, "utf-8-sig")
        self.assertEqual(self.m.load_controller(self.path).secret, "local-test")


if __name__ == "__main__":
    unittest.main()
