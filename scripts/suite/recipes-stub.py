"""
orknux.ai's official recipes, for `recipes-market-check.mjs`.

`POST /graphql` answers the two documents of the server's
docs/orknux-ai/recipes.graphql - `marketRecipes(query, tag)` and
`marketRecipe(slug)` - with two recipes, for a server pointed here with
ORKNUX_MARKETPLACE_URL (and any ORKNUX_INSTALL_KEY: the stub does not read it).
Any other question is refused as a GraphQL error, as orknux.ai refuses a
query it has not heard of.

`POST /bump` raises chromium-in-a-box's version by one, standing for orknux.ai
publishing a new one, so the Recipes page has an update to offer. `POST /down`
answers every question 503 until `POST /up`, so the dialog's unreachable state
can be drawn and Try again pressed. `POST /reset` is version 1 and up.

Python because there is no Node on the machine this is run from. Started by hand:

    python3 scripts/suite/recipes-stub.py 8232

and pointed at with ORKNUX_RECIPES_STUB, as the check reaches it.
"""

import json
import sys
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

LOCK = threading.Lock()
STATE = {"version": 1, "down": False}


def chromium():
    version = STATE["version"]
    return {
        "slug": "chromium-in-a-box",
        "title": "Chromium in a box",
        "summary": "Drive headless Chromium with Playwright from Python or Node in an orkbox session, and hand back screenshots.",
        "text": (
            "# Chromium in a box\n\n"
            f"Version {version}. Open the session with `image: \"orknux/orkbox-playwright:latest\"`.\n\n"
            "```python\nfrom playwright.sync_api import sync_playwright\n```\n"
        ),
        "version": version,
        "updatedAt": "2026-12-05T10:00:00Z",
        "author": "Orknux",
        "tags": ["browser", "chromium", "playwright"],
        "requires": [
            {"kind": "image", "value": "orknux/orkbox-playwright:latest", "note": "Playwright and Chromium."},
            {"kind": "network", "value": "internet", "note": None},
        ],
    }


def docker():
    return {
        "slug": "docker-before-tests",
        "title": "Docker before tests",
        "summary": "Start the Docker daemon and wait for it before Testcontainers.",
        "text": "# Docker before tests\n\nRun `dockerd &` and wait for `docker info`.\n",
        "version": 3,
        "updatedAt": "2026-11-01T10:00:00Z",
        "author": "Orknux",
        "tags": ["docker", "testing"],
        "requires": [{"kind": "tool", "value": "docker", "note": None}, {"kind": "gpu", "value": "any", "note": None}],
    }


def matches(recipe, query):
    if not query:
        return True
    whole = " ".join([recipe["title"], recipe["summary"], recipe["text"], " ".join(recipe["tags"])]).lower()
    return all(word in whole for word in query.lower().split())


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def reply(self, status, body):
        data = body.encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_POST(self):
        length = int(self.headers.get("Content-Length") or 0)
        raw = self.rfile.read(length) if length else b""
        with LOCK:
            if self.path == "/bump":
                STATE["version"] += 1
                return self.reply(200, json.dumps(STATE))
            if self.path == "/down":
                STATE["down"] = True
                return self.reply(200, json.dumps(STATE))
            if self.path == "/up":
                STATE["down"] = False
                return self.reply(200, json.dumps(STATE))
            if self.path == "/reset":
                STATE.update(version=1, down=False)
                return self.reply(200, json.dumps(STATE))
            if self.path != "/graphql":
                return self.reply(404, "{}")
            if STATE["down"]:
                return self.reply(503, "down")
            asked = json.loads(raw or b"{}")
            query = asked.get("query", "")
            variables = asked.get("variables") or {}
            recipes = sorted([chromium(), docker()], key=lambda one: one["title"])
            if "marketRecipes(" in query:
                tag = variables.get("t")
                found = [one for one in recipes if matches(one, variables.get("q")) and (tag is None or tag in one["tags"])]
                return self.reply(200, json.dumps({"data": {"marketRecipes": found}}))
            if "marketRecipe(" in query:
                found = next((one for one in recipes if one["slug"] == variables.get("s")), None)
                return self.reply(200, json.dumps({"data": {"marketRecipe": found}}))
            return self.reply(200, json.dumps({"errors": [{"message": "Validation error: this stub answers recipes only"}]}))


if __name__ == "__main__":
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8232
    ThreadingHTTPServer(("0.0.0.0", port), Handler).serve_forever()
