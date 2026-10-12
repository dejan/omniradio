// Serves the dial PoC. TypeScript files are transpiled on the way out, so the page
// can load nowplaying.ts as a module; there's no build step and no backend.
//
//   bun omniradio/serve.ts            → http://localhost:5555
//
// PORT overrides the default.
const port = Number(process.env.PORT ?? 5555);
const root = import.meta.dir;
const transpiler = new Bun.Transpiler({ loader: "ts" });

Bun.serve({
  port,
  async fetch(req) {
    const { pathname } = new URL(req.url);
    const file = Bun.file(`${root}${pathname === "/" ? "/index.html" : pathname}`);
    if (pathname.includes("..") || !(await file.exists())) return new Response("Not found", { status: 404 });
    if (pathname.endsWith(".ts")) {
      return new Response(transpiler.transformSync(await file.text()), {
        headers: { "Content-Type": "text/javascript; charset=utf-8" },
      });
    }
    return new Response(file);
  },
});

console.log(`Omni Radio dial on http://localhost:${port}`);
