"""
A news site, its RSS feed, an article page and a chat model, for
`feeds-check.mjs`.

The feed carries only a line of each entry, so opening one makes the server
fetch the article page and reduce it to its text - which is what the check
reads in the reading pane. `POST /bump` adds an entry to the feed, standing for
the publisher's next edition, so Refresh has something new to find; `/moved.xml`
is the same paper at a new address, for `feeds-discover-check` to edit a source
to; `/long.xml` is forty entries, more than a list shows, and `POST /bump-long`
adds one late entry on top each time - for `feeds-auto-update-check`.

`POST /graphql` stands in for orknux.ai for a server pointed here with
ORKNUX_MARKETPLACE_URL: it answers `feedCatalog` with the small directory
below, and hands every other question on to https://orknux.ai/graphql
unchanged, with the install key, so the marketplace still works.

`POST /tavily/search` stands in for Tavily for a server pointed here with
ORKNUX_SEARCH_TAVILY_URL: a query holding "zzstub" is answered with three
results whose pages are this stub's articles (and one more per
`POST /bump-search`); any other query is handed on to Tavily as it came, key
and all, so the server's real web search keeps working.

`POST /reddit/api/v1/access_token` and `GET /reddit-api/...` stand in for
Reddit's OAuth API for a server pointed here with ORKNUX_REDDIT_TOKEN_URL and
ORKNUX_REDDIT_API_URL: any app is given a token, and any subreddit lists a link
post, a self post and an NSFW post, one more per `POST /bump-reddit`. The model
answers a summary by the depth its prompt asks for - one line for the gist,
SUMMARY for brief, four paragraphs for detailed - so a check can look for each
word for word. Stateless but for the bump, and threaded.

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
import urllib.error
import urllib.request

SUMMARY = "The harbour reopened after six days; ferries sail again from Monday."

# What the model answers at each depth the server asks for, told apart by the words of its prompt (FeedSummaryDepth).
GIST = "Harbour open again."
DETAILED = (
    SUMMARY + "\n\nThe storm tore two moorings loose and closed the quay for six days, the longest closure in a decade."
    "\n\nFishing boats returned first; the ferry timetable is back to normal by the weekend, with extra sailings on Saturday."
    "\n\nEngineers inspect the breakwater again next month, and the council has set money aside for repairs."
)


# Quick Chat's answers, for feeds-quick-chat-check: whether the article in the reading pane reached the model.
QUICK_SAW = "Quick: the article says ferries sail again from Monday morning."
QUICK_BLIND = "Quick: I cannot tell which article you mean."


def answer_for(prompt):
    if "quick assistant inside orknux" in prompt:
        return QUICK_SAW if "open to ferries again from Monday morning" in prompt else QUICK_BLIND
    # A second model, for a check that changes who writes: the same answers, said to be its own.
    if "stub-feeds-2" in prompt:
        return "Second model: " + answer_for(prompt.replace("stub-feeds-2", "stub-feeds"))
    if "in one or two sentences" in prompt:
        return GIST
    if "a few short paragraphs" in prompt or "as a short digest" in prompt:
        return DETAILED
    return SUMMARY
ARTICLE_LINE = "The harbour master said the quay would be open to ferries again from Monday morning."

bumped = threading.Event()

# Where a Tavily search goes on to when it is not one of the checks' own (see /tavily/search below).
TAVILY = "https://api.tavily.com/search"

# How many more results the stub's search finds since the last reset; see /bump-search.
found_more = [0]

# A query with this in it is the checks' own, answered here; any other is a real search, handed on.
STUB_QUERY = "zzstub"


def search_results(base, query):
    """What the stub's Tavily answers a check's query with: three results, and one more per /bump-search."""
    results = [
        {"title": f"Harbour {n}: {query}", "url": f"{base}/article/search-{n}", "content": f"Result {n} about the harbour.",
         "published_date": formatdate(time.time() - n * 3600, usegmt=True)}
        for n in range(1, 4)
    ]
    for n in range(found_more[0]):
        results.insert(0, {"title": f"Fresh find {n + 1}", "url": f"{base}/article/fresh-{n + 1}",
                           "content": "Something new about the harbour.", "published_date": formatdate(time.time() - 60, usegmt=True)})
    return {"query": query, "results": results, "answer": None}


# How many new posts the stub's subreddit has gained since the last reset; see /bump-reddit.
reddit_more = [0]


def reddit_listing(base, path):
    """A subreddit's listing as Reddit's API answers one: a link post, a self post, an NSFW post, and one more per bump."""
    sub = (path.split("/r/", 1)[1].split("/", 1)[0] if "/r/" in path else "zzstub")
    now = time.time()

    def post(pid, title, data):
        return {"kind": "t3", "data": {"name": f"t3_{pid}", "id": pid, "title": title,
                                        "permalink": f"/r/{sub}/comments/{pid}/{title.lower().replace(' ', '_')}/", **data}}

    posts = [post(f"new{n}", f"Fresh post {n}", {"url": f"{base}/article/fresh-{n}", "is_self": False, "author": "newcomer",
                                                 "score": 1, "num_comments": 0, "created_utc": now - 60, "over_18": False})
             for n in range(reddit_more[0], 0, -1)]
    posts += [
        post("aaa", "Harbour model released", {"url": f"{base}/article/reddit-link", "is_self": False, "author": "someone",
                                               "score": 120, "num_comments": 33, "created_utc": now - 3600, "over_18": False}),
        post("bbb", "What I run at the harbour", {"url": f"https://www.reddit.com/r/{sub}/comments/bbb/", "is_self": True,
                                                  "selftext": "I run it on two GPUs by the quay.",
                                                  "selftext_html": "&lt;div class=\"md\"&gt;&lt;p&gt;I run it on &lt;strong&gt;two GPUs&lt;/strong&gt; by the quay.&lt;/p&gt;&lt;/div&gt;",
                                                  "author": "someone", "score": 40, "num_comments": 12, "created_utc": now - 7200, "over_18": False}),
        post("nsf", "Not for work", {"url": f"{base}/article/nsfw", "is_self": False, "author": "x", "score": 2,
                                     "num_comments": 0, "created_utc": now - 9000, "over_18": True}),
    ]
    return {"kind": "Listing", "data": {"children": posts}}


# Where every GraphQL question but feedCatalog goes on to, so a server pointed here keeps its marketplace.
ORKNUX_AI = "https://orknux.ai/graphql"

# A small Discover directory in orknux.ai's feedCatalog shape (docs/orknux-ai/feeds.graphql), for
# feeds-discover-check: xkcd to add, a Poland category to pick, a few rows to search among.
CATALOG = {
    "version": 1,
    "updatedAt": "2026-12-05",
    "attribution": "A small directory served by feeds-stub.py for the browser checks.",
    "license": "CC0-1.0",
    "groups": [
        {"key": "topics", "name": "Topics", "categories": [
            {"key": "funny", "name": "Funny", "feeds": [
                {"title": "xkcd.com", "url": "https://xkcd.com/rss.xml", "description": "xkcd.com: A webcomic of romance and math humor.", "language": "en"},
                {"title": "The Oatmeal", "url": "https://theoatmeal.com/feed/rss", "description": "Comics and stories.", "language": "en"},
            ]},
            {"key": "tech", "name": "Tech", "feeds": [
                {"title": "Hacker News", "url": "https://news.ycombinator.com/rss", "description": "Links for the intellectually curious.", "language": "en"},
                {"title": "Ars Technica", "url": "https://feeds.arstechnica.com/arstechnica/index", "description": "Serving the technologist.", "language": "en"},
            ]},
        ]},
        {"key": "countries", "name": "Countries", "categories": [
            {"key": "poland", "name": "Poland", "feeds": [
                {"title": "Newsweek Polska", "url": "https://www.newsweek.pl/rss.xml", "description": "Wiadomości newsweek.pl", "language": "pl"},
                {"title": "Dziennik.pl", "url": "http://rss.dziennik.pl/Dziennik-PL/", "description": None, "language": "pl"},
                {"title": "Wirtualne Media", "url": "https://www.wirtualnemedia.pl/rss/wirtualnemedia_rss.xml", "description": "Newsy ze wszystkich działów", "language": "pl"},
            ]},
        ]},
    ],
}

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
        if self.path.startswith("/reddit-api/"):
            if not (self.headers.get("Authorization") or "").startswith("bearer stub-token"):
                self.send(401, "application/json", '{"message":"Unauthorized"}')
                return
            self.send(200, "application/json", json.dumps(reddit_listing(self.base(), self.path)))
            return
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

    def graphql(self, body):
        """feedCatalog answered here; anything else handed on to orknux.ai as it came, install key and all."""
        try:
            query = json.loads(body or b"{}").get("query") or ""
        except ValueError:
            query = ""
        if "feedCatalog" in query:
            self.send(200, "application/json", json.dumps({"data": {"feedCatalog": CATALOG}}))
            return
        headers = {"Content-Type": self.headers.get("Content-Type") or "application/json"}
        # The caller's own User-Agent: orknux.ai's front refuses Python's with a 403 before the query is read.
        headers["User-Agent"] = self.headers.get("User-Agent") or "Java-http-client"
        key = self.headers.get("X-Orknux-Install-Key")
        if key:
            headers["X-Orknux-Install-Key"] = key
        request = urllib.request.Request(ORKNUX_AI, data=body, headers=headers, method="POST")
        try:
            with urllib.request.urlopen(request, timeout=30) as answer:
                status, kind, data = answer.status, answer.headers.get("Content-Type") or "application/json", answer.read()
        except urllib.error.HTTPError as refused:
            status, kind, data = refused.code, refused.headers.get("Content-Type") or "text/plain", refused.read()
        except OSError as failed:
            status, kind, data = 502, "text/plain", str(failed).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", kind)
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def tavily(self, body):
        """The checks' query answered here; any other handed on to Tavily as it came, so the server's real search still works."""
        try:
            asked = json.loads(body or b"{}")
        except ValueError:
            asked = {}
        query = str(asked.get("query") or "")
        if STUB_QUERY in query:
            self.send(200, "application/json", json.dumps(search_results(self.base(), query)))
            return
        headers = {"Content-Type": "application/json", "User-Agent": self.headers.get("User-Agent") or "Java-http-client"}
        if self.headers.get("Authorization"):
            headers["Authorization"] = self.headers.get("Authorization")
        request = urllib.request.Request(TAVILY, data=body, headers=headers, method="POST")
        try:
            with urllib.request.urlopen(request, timeout=30) as answer:
                status, data = answer.status, answer.read()
        except urllib.error.HTTPError as refused:
            status, data = refused.code, refused.read()
        except OSError as failed:
            status, data = 502, str(failed).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_POST(self):
        length = int(self.headers.get("Content-Length") or 0)
        body = self.rfile.read(length)
        prompt = body.decode("utf-8", "replace")
        if self.path.startswith("/reddit/api/v1/access_token"):
            if not (self.headers.get("Authorization") or "").startswith("Basic ") or "grant_type=client_credentials" not in prompt:
                self.send(401, "application/json", '{"error":"unauthorized"}')
                return
            self.send(200, "application/json", json.dumps({"access_token": "stub-token", "token_type": "bearer", "expires_in": 3600, "scope": "*"}))
        elif self.path.startswith("/bump-reddit"):
            reddit_more[0] += 1
            self.send(200, "text/plain", str(reddit_more[0]))
        elif self.path.startswith("/tavily/search"):
            self.tavily(body)
        elif self.path.startswith("/bump-search"):
            found_more[0] += 1
            self.send(200, "text/plain", str(found_more[0]))
        elif self.path.startswith("/graphql"):
            self.graphql(body)
        elif self.path == "/bump":
            bumped.set()
            self.send(200, "text/plain", "bumped")
        elif self.path.startswith("/bump-long"):
            late[0] += 1
            self.send(200, "text/plain", str(late[0]))
        elif self.path.startswith("/reset"):
            bumped.clear()
            late[0] = 0
            found_more[0] = 0
            reddit_more[0] = 0
            self.send(200, "text/plain", "reset")
        elif "chat/completions" in self.path:
            self.send(200, "application/json", json.dumps({
                "choices": [{"index": 0, "message": {"role": "assistant", "content": answer_for(prompt)}, "finish_reason": "stop"}],
                "usage": {"prompt_tokens": 9, "completion_tokens": 12},
            }))
        else:
            self.send(404, "text/plain", "no")

    def log_message(self, *_):
        pass


if __name__ == "__main__":
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8231
    ThreadingHTTPServer(("0.0.0.0", port), Stub).serve_forever()
