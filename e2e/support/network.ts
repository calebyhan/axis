import { readFileSync } from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";

/** The connection between the browser and the app. Tests change it to act like a phone's. */
export interface Network {
  url: string;
  /** Extra wait before each page or data request is answered. */
  pageDelayMs: number;
  /** Extra wait before each script, image or other file is answered. */
  fileDelayMs: number;
  offline: boolean;
  /** Serve an old sw.js. Switching this off again looks like an app update to the browser. */
  oldServiceWorker: boolean;
  close(): Promise<void>;
}

const FILE = /\.(js|css|png|svg|json|woff2|html)$/;
const OLD_SERVICE_WORKER = readFileSync(join(__dirname, "old-service-worker.js"));

export async function startNetwork(appPort: number): Promise<Network> {
  const server = http.createServer(async (request, response) => {
    const path = (request.url ?? "/").split("?")[0];
    const delay = FILE.test(path) ? network.fileDelayMs : network.pageDelayMs;
    if (delay) await new Promise((resolve) => setTimeout(resolve, delay));
    if (network.offline) {
      request.socket.destroy();
      return;
    }
    if (path === "/sw.js" && network.oldServiceWorker) {
      response.writeHead(200, { "content-type": "application/javascript", "cache-control": "no-store" }).end(OLD_SERVICE_WORKER);
      return;
    }

    const upstream = http.request({ port: appPort, path: request.url, method: request.method, headers: request.headers }, (answer) => {
      // Otherwise the browser reuses its own copy, and files that should be new are never downloaded.
      const headers = path.startsWith("/_next/static/") ? { ...answer.headers, "cache-control": "no-store" } : answer.headers;
      response.writeHead(answer.statusCode ?? 502, headers);
      answer.pipe(response);
    });
    upstream.on("error", () => response.destroy());
    request.pipe(upstream);
  });

  await new Promise<void>((resolve) => server.listen(0, resolve));
  const network: Network = {
    // Always "localhost", because the sign-in cookies belong to that name.
    url: `http://localhost:${(server.address() as AddressInfo).port}`,
    pageDelayMs: 0,
    fileDelayMs: 0,
    offline: false,
    oldServiceWorker: false,
    close: () => new Promise((resolve) => {
      server.close(() => resolve());
      server.closeAllConnections();
    }),
  };
  return network;
}
