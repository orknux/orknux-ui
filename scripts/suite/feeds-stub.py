"""
A news site, its RSS feed, an article page and a chat model, for
`feeds-check.mjs`.

The feed carries only a line of each entry, so opening one makes the server
fetch the article page and reduce it to its text - which is what the check
reads in the reading pane. `POST /bump` adds an entry to the feed, standing for
the publisher's next edition, so Refresh has something new to find; `/moved.xml`
is the same paper at a new address, for `feeds-discover-check` to edit a source
to; `/long.xml` is forty entries, more than a list shows, and `POST /bump-long`
adds one late entry on top each time - for `feeds-auto-update-check`. The model
answers every chat completion with the same summary, so the check can look for
it word for word. Stateless but for the bump, and threaded.

Python because there is no Node on the machine this is run from. Started by hand:

    python3 scripts/suite/feeds-stub.py 8231

and pointed at with ORKNUX_FEEDS_STUB, as both the server and the browser reach
it (the server fetches the feed and the article; the browser only follows the
Open original link, which the check reads rather than opens).
"""

import json
import sys
import threading
from email.utils import formatdate
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import time

SUMMARY = "The harbour reopened after six days; ferries sail again from Monday."
ARTICLE_LINE = "The harbour master said the quay would be open to ferries again from Monday morning."

bumped = threading.Event()

# How many late entries the long feed has gained since the last reset; see /bump-long.
late = [0]


def long_feed(base):
    """Forty entries an hour apart, longer than a list fits, and the late ones on top - for the page's own catch-up."""
    now = time.time()
    entries = [(f"late-{n}", f"Late news {n}", now - n * 60) for n in range(late[0], 0, -1)]
    entries += [(f"old-{n}", f"Archive entry {n}", now - (n + 1) * 3600) for n in range(1, 41)]
    items = "".join(
        f"<item><title>{title}</title><link>{base}/article/{key}</link><guid>{key}</guid>"
        f"<description>{title}.</description><pubDate>{formatdate(at, usegmt=True)}</pubDate></item>"
        for key, title, at in entries
    )
    return f"""<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel>
<title>Harbour Archive</title><link>{base}/archive/</link><description>Everything</description>{items}</channel></rss>"""


def article(title, line):
    return f"""<!doctype html><html><head><title>{title}</title>
<script>document.title = 'scripted';</script></head><body>
<nav><a href="/">Home</a> <a href="/news">News</a></nav>
<article><h1>{title}</h1>
<p>{line} The storm last week tore two moorings loose and closed the harbour for six days, the longest closure in a decade.</p>
<p>Fishing boats were the first to return, and the ferry company said its timetable would be back to normal by the weekend, with extra sailings on Saturday.</p>
<p>Engineers will inspect the breakwater again next month, and the council has set aside money for repairs should they find more damage than the first survey did.</p>
</article><footer>Subscribe to our newsletter.</footer></body></html>"""


def moved(base):
    """The same paper at a new address, for an edited source: one entry it had, one it did not."""
    now = time.time()
    items = (
        f"<item><title>Ferry timetable changes</title><link>{base}/article/ferry</link><guid>ferry</guid>"
        f"<description>New sailings from Monday.</description><pubDate>{formatdate(now - 10 * 60, usegmt=True)}</pubDate></item>"
        f"<item><title>Harbour reopens after storm</title><link>{base}/article/harbour</link><guid>harbour</guid>"
        f"<description>The quay is open again after a week.</description><pubDate>{formatdate(now - 31 * 60, usegmt=True)}</pubDate></item>"
    )
    return f"""<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel>
<title>Harbour Gazette, moved</title><link>{base}/moved/</link><description>Local news</description>{items}</channel></rss>"""


def feed(base):
    now = time.time()
    entries = [
        ("harbour", "Harbour reopens after storm", "The quay is open again after a week.", now - 31 * 60),
        ("library", "Library extends its opening hours", "Open until nine on weekdays from March.", now - 3600),
        ("market", "Saturday market moves to the square", "Stalls will be set up by the fountain.", now - 16 * 3600),
    ]
    if bumped.is_set():
        entries.insert(0, ("bridge", "Council approves the new bridge", "Work starts in spring.", now - 5 * 60))
    items = "".join(
        f"<item><title>{title}</title><link>{base}/article/{key}</link><guid>{key}</guid>"
        f"<description>{line}</description><pubDate>{formatdate(at, usegmt=True)}</pubDate></item>"
        for key, title, line, at in entries
    )
    return f"""<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel>
<title>Harbour Gazette</title><link>{base}/</link><description>Local news</description>{items}</channel></rss>"""


class Stub(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def send(self, status, kind, body):
        data = body.encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", kind)
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def base(self):
        return "http://" + (self.headers.get("Host") or "localhost")

    def do_GET(self):
        if self.path.startswith("/long.xml"):
            self.send(200, "application/rss+xml", long_feed(self.base()))
        elif self.path.startswith("/moved.xml"):
            self.send(200, "application/rss+xml", moved(self.base()))
        elif self.path.startswith("/feed.xml"):
            self.send(200, "application/rss+xml", feed(self.base()))
        elif self.path.startswith("/article/"):
            self.send(200, "text/html; charset=utf-8", article("Harbour reopens after storm", ARTICLE_LINE))
        elif self.path.startswith("/models"):
            self.send(200, "application/json", json.dumps({"data": [{"id": "stub-feeds", "object": "model"}]}))
        else:
            self.send(200, "text/html", '<html><head><link rel="alternate" type="application/rss+xml" href="/feed.xml"></head><body>Home</body></html>')

    def do_POST(self):
        length = int(self.headers.get("Content-Length") or 0)
        self.rfile.read(length)
        if self.path == "/bump":
            bumped.set()
            self.send(200, "text/plain", "bumped")
        elif self.path.startswith("/bump-long"):
            late[0] += 1
            self.send(200, "text/plain", str(late[0]))
        elif self.path.startswith("/reset"):
            bumped.clear()
            late[0] = 0
            self.send(200, "text/plain", "reset")
        elif "chat/completions" in self.path:
            self.send(200, "application/json", json.dumps({
                "choices": [{"index": 0, "message": {"role": "assistant", "content": SUMMARY}, "finish_reason": "stop"}],
                "usage": {"prompt_tokens": 9, "completion_tokens": 12},
            }))
        else:
            self.send(404, "text/plain", "no")

    def log_message(self, *_):
        pass


if __name__ == "__main__":
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8231
    ThreadingHTTPServer(("0.0.0.0", port), Stub).serve_forever()
