"""OpenAI-shaped provider for task-progress-check, run where the server can reach it.

    python3 scripts/suite/task-progress-stub.py 8201

The tool results in the conversation select the next response. Delays leave the
page time to draw the first estimate, follow the second, and observe overdue.
"""
import json
import sys
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer


class Progress(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def do_GET(self):
        payload = json.dumps({"data": [{"id": "progress-stub"}]}).encode()
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(payload)))
        self.end_headers()
        self.wfile.write(payload)

    def do_POST(self):
        body = json.loads(self.rfile.read(int(self.headers.get("Content-Length", 0))))
        messages = body.get("messages", [])
        count = sum(1 for message in messages if message.get("role") == "tool")
        if count == 0:
            args = {"percent": 25, "remaining": 12, "note": "Plan ready"}
        elif count == 1:
            time.sleep(12)
            args = {"percent": 50, "remaining": 8, "note": "Half done"}
        elif count == 2:
            time.sleep(12)
            args = {"percent": 75, "remaining": 0, "note": "Almost there"}
        else:
            time.sleep(40)
            args = None
        tool = "task_progress" if args is not None else "task_done"
        if args is None:
            args = {"summary": "Finished."}
        frames = [
            {"choices": [{"delta": {"tool_calls": [{"index": 0, "id": f"progress_{count}", "type": "function", "function": {"name": tool, "arguments": json.dumps(args)}}]}}]},
            {"choices": [{"delta": {}}], "usage": {"prompt_tokens": 20, "completion_tokens": 10}},
        ]
        self.send_response(200)
        self.send_header("Content-Type", "text/event-stream")
        self.send_header("Connection", "close")
        self.end_headers()
        try:
            for frame in frames:
                self.wfile.write(("data: " + json.dumps(frame) + "\n\n").encode())
            self.wfile.write(b"data: [DONE]\n\n")
            self.wfile.flush()
        except (BrokenPipeError, ConnectionResetError):
            pass

    def log_message(self, *_):
        pass


if __name__ == "__main__":
    ThreadingHTTPServer(("0.0.0.0", int(sys.argv[1]) if len(sys.argv) > 1 else 8201), Progress).serve_forever()
