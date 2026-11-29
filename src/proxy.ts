import http from "node:http";
import net from "node:net";

/**
 * Loopback reverse proxy in front of the T3 server so it can load inside a webview iframe.
 * T3 sends `X-Frame-Options: DENY` and `frame-ancestors 'none'`, and its session cookie is
 * `SameSite=Lax`, which an iframe (third-party context) never sends. The proxy drops the
 * framing headers, rewrites cookies to `SameSite=None; Secure` (allowed on loopback),
 * and tunnels WebSocket upgrades untouched. HTML pages get `bridgeJs` injected (clipboard
 * shortcuts, see media/bridge.js). Binds to 127.0.0.1 on a random port.
 */
export async function startProxy(
  target: URL,
  bridgeJs: string,
): Promise<{ origin: string; close: () => void }> {
  const targetPort = Number(target.port || 80);
  const rewriteHeaders = (headers: http.IncomingHttpHeaders) => {
    // Uncompressed upstream bodies so HTML can be rewritten; it's loopback, size is free.
    const { "accept-encoding": _, ...rest } = headers;
    return { ...rest, host: target.host, ...(headers.origin ? { origin: target.origin } : {}) };
  };

  const server = http.createServer((req, res) => {
    if (req.url === BRIDGE_PATH) {
      res.writeHead(200, { "content-type": "text/javascript", "cache-control": "no-cache" });
      return res.end(bridgeJs);
    }
    const upstream = http.request(
      {
        host: target.hostname,
        port: targetPort,
        method: req.method,
        path: req.url,
        headers: rewriteHeaders(req.headers),
      },
      (upRes) => {
        const headers = { ...upRes.headers };
        delete headers["x-frame-options"];
        const csp = headers["content-security-policy"];
        if (csp) {
          const kept = [csp]
            .flat()
            .flatMap((policy) => policy.split(";"))
            .map((d) => d.trim())
            .filter((d) => d && !d.startsWith("frame-ancestors"));
          if (kept.length) headers["content-security-policy"] = kept.join("; ");
          else delete headers["content-security-policy"];
        }
        if (headers["set-cookie"]) headers["set-cookie"] = headers["set-cookie"].map(crossSiteCookie);
        if (upRes.statusCode !== 200 || req.method !== "GET" || !headers["content-type"]?.includes("text/html")) {
          res.writeHead(upRes.statusCode ?? 502, headers);
          return upRes.pipe(res);
        }
        const chunks: Buffer[] = [];
        upRes.on("data", (c: Buffer) => chunks.push(c));
        upRes.on("end", () => {
          const tag = `<script src="${BRIDGE_PATH}"></script>`;
          const page = Buffer.concat(chunks).toString("utf8");
          const body = page.includes("</head>") ? page.replace("</head>", `${tag}</head>`) : tag + page;
          delete headers["content-length"];
          delete headers["transfer-encoding"];
          res.writeHead(upRes.statusCode ?? 502, { ...headers, "content-length": Buffer.byteLength(body) });
          res.end(body);
        });
      },
    );
    upstream.on("error", (err) => {
      if (!res.headersSent) res.writeHead(502, { "content-type": "text/plain" });
      res.end(`T3 server unreachable at ${target.origin}: ${err.message}`);
    });
    req.pipe(upstream);
  });

  server.on("upgrade", (req, socket, head) => {
    const upstream = net.connect(targetPort, target.hostname, () => {
      const headers = rewriteHeaders(req.headers);
      const lines = Object.entries(headers).flatMap(([k, v]) =>
        v === undefined ? [] : (Array.isArray(v) ? v : [v]).map((x) => `${k}: ${x}`),
      );
      upstream.write(`${req.method} ${req.url} HTTP/1.1\r\n${lines.join("\r\n")}\r\n\r\n`);
      if (head.length) upstream.write(head);
      socket.pipe(upstream).pipe(socket);
    });
    const kill = () => {
      socket.destroy();
      upstream.destroy();
    };
    upstream.on("error", kill);
    socket.on("error", kill);
  });

  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const { port } = server.address() as net.AddressInfo;
  return {
    origin: `http://127.0.0.1:${port}`,
    close: () => {
      server.closeAllConnections();
      server.close();
    },
  };
}

const BRIDGE_PATH = "/__t3dock/bridge.js";

function crossSiteCookie(cookie: string): string {
  const parts = cookie.split(";").map((p) => p.trim()).filter((p) => !/^(samesite|secure)\b/i.test(p));
  return [...parts, "SameSite=None", "Secure"].join("; ");
}
