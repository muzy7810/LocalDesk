"""Exercise the loopback server without accessing real assistant profiles."""

import http.client, json, os, sys, tempfile, unittest, threading
from pathlib import Path
from unittest.mock import patch
from http.server import ThreadingHTTPServer

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import preview, projects, context_notes


class Release(unittest.TestCase):
    def setUp(self):
        self.root = Path(self.enterContext(tempfile.TemporaryDirectory()))
        self.app = projects.Projects(self.root)

    def test_origin_host_access(self):
        with ThreadingHTTPServer(("127.0.0.1", 0), preview.Preview) as srv:
            srv.host = "127.0.0.1:" + str(srv.server_port)
            srv.access = "example"
            srv.desk = self.app
            srv.identity = {"build": "test"}
            thread = threading.Thread(target=srv.serve_forever, daemon=True)
            thread.start()
            try:
                for key in [
                    "X-Preview",
                    "Origin",
                    "Host",
                    "X-Desk",
                    "Content-Type",
                    None,
                ]:
                    headers = {
                        "X-Preview": "example",
                        "Origin": "http://" + srv.host,
                        "Host": srv.host,
                        "Content-Type": "application/json",
                        "X-Desk": "local",
                    }
                    if key:
                        headers[key] = "other"
                    c = http.client.HTTPConnection(srv.host, timeout=2)
                    c.request("POST", "/api", '{"op":"list"}', headers)
                    self.assertEqual(c.getresponse().status, 403 if key else 200)
                    c.close()
            finally:
                srv.shutdown()
                thread.join()

    @patch("background.available", return_value={})
    def test_no_import(self, available):
        with patch.dict(os.environ, LOCALDESK_NO_IMPORT="1"):
            self.assertEqual(self.app.refresh()["items"], [])
            self.assertFalse(self.app.default())

    @patch("background.available", return_value={})
    def test_read_only_legacy_import(self, available):
        legacy = {
            "items": [
                dict(
                    id="old",
                    group="flows",
                    steps=[dict(name="action")],
                    name="Example",
                    summary="sample",
                )
            ],
            "issues": [],
        }
        with patch.object(context_notes, "catalog", return_value=legacy):
            self.app.refresh()
            f = self.app.request(dict(op="list"))["flows"][0]
            self.assertEqual(f["steps"], [dict(text="action", agent="")])
            self.app.request(dict(op="remove", id=f["id"], rev=f["rev"]))
            self.app.refresh()
            self.assertEqual(self.app.request(dict(op="list"))["flows"], [])
