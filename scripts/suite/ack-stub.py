"""
A chat model for `group-chat-ack-check.mjs`: an agent in a channel asked for work that outlasts its turn (#59).

- model `stub-ack-says`: its first round calls `chat_say` ("On it - ...") and the round after it holds the turn open
  for HOLD_SECONDS - the work - and then answers ANSWER.
- model `stub-ack-silent`: says nothing on the way; holds the turn open for HOLD_SECONDS, then answers ANSWER. The
  server's own acknowledgement (group.chat.ack.seconds, 8 by default) is what the check looks for.
- A call without tools (a title being written) gets a short plain answer; a judging call answers NO.

Stateless and threaded; Python because there is no Node on the machine this is run from:

    python3 scripts/suite/ack-stub.py 8234

and pointed at with ORKNUX_ACK_STUB, as the server reaches it.
"""

import json
import sys
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

HOLD_SECONDS = 16.0
SAYS = "On it - doing the rebase myself, in this turn. I will post what I find in this thread."
ANSWER = "Rebased onto the release branch and pushed."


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
        if not self.path.rstrip("/").endswith("/models"):
            self.send_response(404)
            self.send_header("Content-Length", "0")
            self.end_headers()
            return
        body = json.dumps({"data": [{"id": "stub-ack-says", "object": "model"}, {"id": "stub-ack-silent", "object": "model"}]}).encode()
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
        system = " ".join(str(m.get("content")) for m in asked.get("messages", []) if m.get("role") == "system")
        if "You decide whether" in system:
            self.plain({"role": "assistant", "content": "NO"})
            return
        if not asked.get("tools"):
            self.plain({"role": "assistant", "content": "A rebase"})
            return
        if asked.get("model") == "stub-ack-says" and "tool_call_id" not in raw:
            sys.stderr.write("turn: chat_say first\n")
            self.plain({
                "role": "assistant",
                "content": "",
                "tool_calls": [{"id": "call_1", "type": "function", "function": {"name": "chat_say", "arguments": json.dumps({"message": SAYS})}}],
            })
            return
        sys.stderr.write("turn: working for %.0fs\n" % HOLD_SECONDS)
        time.sleep(HOLD_SECONDS)
        try:
            self.plain({"role": "assistant", "content": ANSWER})
        except (BrokenPipeError, ConnectionResetError):
            sys.stderr.write("turn: hung up on\n")

    def log_message(self, *args):
        pass


if __name__ == "__main__":
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8234
    ThreadingHTTPServer(("0.0.0.0", port), Stub).serve_forever()
