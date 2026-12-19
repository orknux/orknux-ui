"""
A chat model for `group-chat-working-check.mjs`: an agent in a group chat that
looks something up and then thinks for a while, so there is a turn long enough
to see "is working", open what it is doing, and stop it.

- The judging call a group chat makes for an agent set to judge (its system
  turn says "You decide whether") is answered NO: the check names its agent.
- An agent's first round answers in one plain body: a remark and a call to
  `scratchpad_list`, which every agent may call.
- The round after the call (the request carries a `tool_call_id`) streams
  `reasoning_content` for [THINK_SECONDS] and then answers ANSWER - unless it
  is hung up on, which is what Stop does.
- Anything without tools - a title being written - gets a short plain answer.

Stateless and threaded. Python because there is no Node on the machine this is
run from. Started by hand where the server can reach it:

    python3 scripts/suite/group-stub.py 8233

and pointed at with ORKNUX_GROUP_STUB, as the server reaches it.
"""

import json
import sys
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

THINK_SECONDS = 30.0
THINK_FRAMES = 60

REMARK = "Let me look at the scratchpad first."
ANSWER = "Looked it up: nothing in the scratchpad."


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
        # Only the model list: anything else is a 404, as on a real chat server. Answering every
        # address made Orknux take this for stable-diffusion.cpp's server (it asks /sdcpp/v1/capabilities)
        # and save the provider as that type.
        if not self.path.rstrip("/").endswith("/models"):
            self.send_response(404)
            self.send_header("Content-Length", "0")
            self.end_headers()
            return
        body = json.dumps({"data": [{"id": "stub-group", "object": "model"}]}).encode()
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
            self.plain({"role": "assistant", "content": "A group chat"})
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
        # The end of the answer is the end of the connection; see stop-midturn-stub.py.
        self.send_header("Connection", "close")
        self.close_connection = True
        self.end_headers()
        try:
            for _ in range(THINK_FRAMES):
                frame = {"choices": [{"index": 0, "delta": {"reasoning_content": "Thinking about the scratchpad. "}}]}
                self.wfile.write(("data: " + json.dumps(frame) + "\n\n").encode())
                self.wfile.flush()
                time.sleep(THINK_SECONDS / THINK_FRAMES)
            frame = {"choices": [{"index": 0, "delta": {"content": ANSWER}, "finish_reason": "stop"}]}
            self.wfile.write(("data: " + json.dumps(frame) + "\n\ndata: [DONE]\n\n").encode())
            self.wfile.flush()
        except (BrokenPipeError, ConnectionResetError):
            sys.stderr.write("turn: hung up on, as Stop does\n")

    def log_message(self, *args):
        pass


if __name__ == "__main__":
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8233
    ThreadingHTTPServer(("0.0.0.0", port), Stub).serve_forever()
