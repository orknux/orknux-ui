import { readFileSync } from 'node:fs';
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { Agent } from 'node:http';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { brotliCompress, constants as zlib, gzip } from 'node:zlib';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

const API_TARGET = process.env.ORKNUX_SERVER_URL ?? 'http://localhost:8080';

// The monitoring screen shows the version this bundle was built at, so it comes
// from the one place that already records it.
const { version } = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf-8')) as {
  version: string;
};

/*
 * One connection to the server, reused, instead of a new one per request.
 *
 * What vite's `server.proxy` is underneath sets `agent: false` on every request
 * it forwards and adds `Connection: close` with it, so each proxied call opened
 * a TCP connection of its own and threw it away. From this container that
 * connection crosses Docker Desktop's host gateway to reach the server on the
 * Windows machine, and the crossing loses a SYN every few hundred attempts.
 * Losing one is not free: Linux retries at 1s, then 3s, 7s, 15s, 31s, 63s, and
 * the request waits for whichever attempt gets through. That is the whole of
 * issue #163 — a few requests per thousand hanging for thirty-five seconds,
 * which is the fifth rung of that ladder.
 *
 * Measured, from inside the container: 500 bare TCP connects to the gateway ran
 * a median of 1ms with one at 1011ms, while 500 connects to a port in the same
 * container never passed 1ms. The dev server is not slow and the proxy is not
 * confused; it was simply making the risky crossing 1,600 times where one would
 * have done.
 *
 * Reusing the connection does not repair the gateway. It stops walking through
 * it: the server allows a hundred requests per connection and answers the
 * hundredth with `Connection: close`, so the agent is told to retire the socket
 * rather than racing the server for it.
 *
 * `timeout` is how long a socket may sit unused in the pool before it is
 * dropped — deliberately shorter than the server's own patience, so the stale
 * end is always ours. It is not a limit on a request: node destroys a socket on
 * timeout only while it is in the free list, so the checks that wait minutes on
 * one API call are untouched by it.
 */
const PROXY = {
  changeOrigin: true,
  agent: new Agent({ keepAlive: true, keepAliveMsecs: 1_000, timeout: 30_000 }),
};

/*
 * A `.br` and a `.gz` beside every script and stylesheet the build writes,
 * which the server sends to a browser that accepts one (InterfaceResources).
 *
 * Compressed here, once, rather than by the server on every request: brotli at
 * its best setting takes seconds over the bundle, which is nothing in a build
 * and far too long for a response, and a compressor on the server would have
 * to be told to stay away from server-sent events. Served uncompressed, the
 * bundle was eleven megabytes, and on a phone that download was most of the
 * wait for the first screen.
 */
function precompress(): Plugin {
  const COMPRESSIBLE = /\.(js|mjs|css|svg|json|html|txt|wasm|ttf)$/;
  const brotli = promisify(brotliCompress);
  const deflate = promisify(gzip);
  let outDir = 'dist';
  return {
    name: 'orknux-precompress',
    apply: 'build',
    configResolved(config) {
      outDir = config.build.outDir;
    },
    async closeBundle() {
      const assets = join(outDir, 'assets');
      const names = await readdir(assets).catch(() => [] as string[]);
      await Promise.all(
        names
          .filter((name) => COMPRESSIBLE.test(name))
          .map(async (name) => {
            const file = join(assets, name);
            const bytes = await readFile(file);
            // Below a kilobyte a header costs more than it saves.
            if (bytes.length < 1024) return;
            const [br, gz] = await Promise.all([
              brotli(bytes, {
                params: {
                  [zlib.BROTLI_PARAM_QUALITY]: zlib.BROTLI_MAX_QUALITY,
                  [zlib.BROTLI_PARAM_SIZE_HINT]: bytes.length,
                },
              }),
              deflate(bytes, { level: 9 }),
            ]);
            // Only where it is smaller: the server sends one whenever it exists.
            if (br.length < bytes.length) await writeFile(`${file}.br`, br);
            if (gz.length < bytes.length) await writeFile(`${file}.gz`, gz);
          }),
      );
    },
  };
}

export default defineConfig({
  define: { __APP_VERSION__: JSON.stringify(version) },
  plugins: [react(), precompress()],
  build: {
    rolldownOptions: {
      output: {
        /*
         * The small icons, which the build writes into the script as text, in
         * one chunk rather than a chunk each. Split by page, every icon two
         * pages shared became a file of a kilobyte, and the chat page asked for
         * sixty of them: over HTTP/1.1, six at a time, on a phone's round trip,
         * that queue was longer than the download. Together they are a few
         * dozen kilobytes compressed, fetched once and cached for a year.
         */
        codeSplitting: {
          groups: [{ name: 'icons', test: /[\\/]src[\\/]assets[\\/][^\\/]+\.svg$/ }],
        },
      },
    },
  },
  server: {
    port: 5173,
    /*
     * The dev server runs in a container against a bind-mounted working copy,
     * and filesystem events do not cross that boundary on Windows or macOS: the
     * watcher hears nothing, so vite goes on serving the module it transformed
     * at startup while the file on disk has moved on. It looks exactly like an
     * edit that did not work — a browser reload does not help, because the
     * staleness is on the server side. Polling costs a directory scan a second
     * and removes the whole class of it.
     */
    /*
     * Only what the bundle is built from is polled. Agent worktrees under
     * .claude held ten times the files of src, and scanning them every second
     * kept the server's one thread so busy that every page and every proxied
     * query queued behind it for tens of seconds.
     */
    watch: {
      usePolling: true,
      interval: 1000,
      ignored: ['**/.claude/**', '**/dist/**', '**/screenshots/**', '**/scripts/**', '**/node_modules/**', '**/.git/**'],
    },
    // Keeps the browser on one origin, so the session cookie is first-party.
    proxy: {
      '/api': { ...PROXY, target: API_TARGET },
      '/graphql': { ...PROXY, target: API_TARGET },
      /*
       * The MCP endpoint. Nothing in this bundle calls it — an outside agent
       * connects to the server directly — but without this a request to it from
       * this origin reaches the dev server instead and 404s, which reads as
       * "that endpoint does not exist" rather than "it is on the other port".
       */
      '/mcp': { ...PROXY, target: API_TARGET },
    },
  },
});
