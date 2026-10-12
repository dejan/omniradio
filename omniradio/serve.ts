// Serves the dial PoC and forwards /api/ to the now-playing service, as the www dev
// server does. Start the service with `cargo run --release` in omniradio/api first.
//
//   bun omniradio/serve.ts            → http://localhost:5555
//
// PORT and OMNIRADIO_API override the defaults.
const api = process.env.OMNIRADIO_API ?? "http://127.0.0.1:8787";
const port = Number(process.env.PORT ?? 5555);
const root = import.meta.dir;

Bun.serve({
  port,
  async fetch(req) {
    const { pathname, search } = new URL(req.url);
    if (pathname.startsWith("/api/")) {
      try {
        return await fetch(api + pathname + search);
      } catch {
        return new Response(`The now-playing service isn't running at ${api}`, { status: 502 });
      }
    }
    const file = Bun.file(`${root}${pathname === "/" ? "/index.html" : pathname}`);
    if (pathname.includes("..") || !(await file.exists())) return new Response("Not found", { status: 404 });
    return new Response(file);
  },
});

console.log(`Omni Radio dial on http://localhost:${port} (api → ${api})`);
