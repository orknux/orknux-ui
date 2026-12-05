"""
A chat model that says something, looks something up, and then thinks for a
long time, for `chat-stop-keeps-check.mjs`.

Somebody watches an agent work - a remark, a lookup - and presses Stop while it
is still thinking about what came back. What the check asserts is about what
the server kept and the page read back, so the model has to be one the server
calls.

The first round answers in one plain body: a remark and a call to
`scratchpad_list`, which every agent may call. The round after the call (the
request carries a `tool_call_id`) streams `reasoning_content` for
[THINK_SECONDS] and only then an answer, so there is a long "still thinking"
to press Stop in. A request without tools - a title being written - gets a
short plain answer. Stateless, and threaded.

Python because there is no Node on the machine this is run from. Started by hand:

    python scripts/suite/stop-midturn-stub.py 8198

and pointed at with ORKNUX_STOP_MIDTURN_STUB, as the server reaches it.
"""

import json
import sys
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

THINK_SECONDS = 30.0
THINK_FRAMES = 60

# What the agent says before its lookup, so the page can be searched for it.
REMARK = "Let me look at the scratchpad before I answer."


class Stub(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def plain(self, message):
        body = json.dumps({
            "choices": [{"index": 0, "message": message, "finish_reason": "tool_calls" if "tool_calls" in message else "stop"}],
            "usage": {"prompt_tokens": 7, "completion_tokens": 3},
        }).encode()
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        body = json.dumps({"data": [{"id": "stub-stop", "object": "model"}]}).encode()
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_POST(self):
        length = int(self.headers.get("Content-Length") or 0)
        raw = self.rfile.read(length).decode("utf-8", "replace")
        if not self.path.endswith("/chat/completions"):
            self.send_error(404)
            return
        asked = json.loads(raw or "{}")
        if not asked.get("tools"):
            self.plain({"role": "assistant", "content": "Stopped part way"})
            return
        if "tool_call_id" not in raw:
            sys.stderr.write("turn: a remark and a lookup\n")
            self.plain({
                "role": "assistant",
                "content": REMARK,
                "tool_calls": [{"id": "call_1", "type": "function", "function": {"name": "scratchpad_list", "arguments": "{}"}}],
            })
            return
        sys.stderr.write("turn: thinking for %.0fs\n" % THINK_SECONDS)
        self.send_response(200)
        self.send_header("Content-Type", "text/event-stream")
        self.send_header("Cache-Control", "no-cache")
        # Neither a length nor chunks, so the end of the answer is the end of the
        # connection. Kept open, a turn that thought to the end never finished:
        # the server read on past [DONE] waiting for more (chat-send-now-check).
        self.send_header("Connection", "close")
        self.close_connection = True
        self.end_headers()
        try:
            for _ in range(THINK_FRAMES):
                frame = {"choices": [{"index": 0, "delta": {"reasoning_content": "Still turning it over. "}}]}
                self.wfile.write(("data: " + json.dumps(frame) + "\n\n").encode())
                self.wfile.flush()
                time.sleep(THINK_SECONDS / THINK_FRAMES)
            frame = {"choices": [{"index": 0, "delta": {"content": "Too late."}, "finish_reason": "stop"}]}
            self.wfile.write(("data: " + json.dumps(frame) + "\n\ndata: [DONE]\n\n").encode())
            self.wfile.flush()
        except (BrokenPipeError, ConnectionResetError):
            sys.stderr.write("turn: hung up on, as Stop does\n")

    def log_message(self, *args):
        pass


if __name__ == "__main__":
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8198
    ThreadingHTTPServer(("0.0.0.0", port), Stub).serve_forever()
