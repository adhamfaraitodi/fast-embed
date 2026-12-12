import type { OgCache } from "../utils/cache";

export interface OgServerOptions {
  port: number;
  cache: OgCache;
}

export function createOgServer({ port, cache }: OgServerOptions) {
  return Bun.serve({
    port,
    fetch(req) {
      const url = new URL(req.url);

      if (req.method === "GET" && url.pathname === "/health") {
        return Response.json({
          status: "ok",
          cachedItems: cache.size,
          uptimeSec: Math.floor(process.uptime()),
        });
      }

      const match = url.pathname.match(/^\/v\/([A-Za-z0-9]+)$/);
      if ((req.method === "GET" || req.method === "HEAD") && match?.[1]) {
        const goneResponse = () =>
          new Response("Embed link expired or not found.", {
            status: 410,
            headers: {
              "content-type": "text/plain; charset=utf-8",
              "cache-control": "no-store",
            },
          });

        if (req.method === "HEAD") {
          if (!cache.has(match[1])) return goneResponse();
          return new Response(null, {
            status: 200,
            headers: {
              "content-type": "text/html; charset=utf-8",
              "cache-control": "public, max-age=300",
            },
          });
        }

        const html = cache.getHtml(match[1]);
        if (!html) return goneResponse();

        return new Response(html, {
          status: 200,
          headers: {
            "content-type": "text/html; charset=utf-8",
            "cache-control": "public, max-age=300",
          },
        });
      }

      return new Response("Not Found", {
        status: 404,
        headers: { "content-type": "text/plain; charset=utf-8" },
      });
    },
  });
}
