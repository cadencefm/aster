// Serves web/ to this computer only. Browsers can't read TypeScript, so each
// module has its types erased on the way out. Line numbers stay the same.
import { stripTypeScriptTypes } from "node:module";

const root = new URL("../web/", import.meta.url);
const types: Record<string, string> = {
  html: "text/html; charset=utf-8",
  css: "text/css; charset=utf-8",
  svg: "image/svg+xml",
  ts: "text/javascript; charset=utf-8",
};

Deno.serve({ hostname: "127.0.0.1", port: 8010 }, async (request) => {
  const { pathname } = new URL(request.url);
  const file = new URL(`.${pathname.endsWith("/") ? `${pathname}index.html` : pathname}`, root);
  const type = types[file.pathname.split(".").at(-1) ?? ""];
  if (!type || !file.pathname.startsWith(root.pathname)) return new Response("Not found", { status: 404 });
  try {
    const text = await Deno.readTextFile(file);
    const body = file.pathname.endsWith(".ts") ? stripTypeScriptTypes(text) : text;
    return new Response(body, { headers: { "content-type": type, "cache-control": "no-store" } });
  } catch (error) {
    if (error instanceof Deno.errors.NotFound) return new Response("Not found", { status: 404 });
    console.error(pathname, error);
    return new Response(String(error), { status: 500 });
  }
});
