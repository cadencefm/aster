// Answers a browser with the files in a folder.

const types: Record<string, string> = {
  html: "text/html; charset=utf-8",
  css: "text/css; charset=utf-8",
  svg: "image/svg+xml",
  js: "text/javascript; charset=utf-8",
  ts: "text/javascript; charset=utf-8",
  txt: "text/plain; charset=utf-8",
  png: "image/png",
  webp: "image/webp",
  jpg: "image/jpeg",
  gif: "image/gif",
  mp4: "video/mp4",
  webm: "video/webm",
  woff2: "font/woff2",
};

/** `change` turns what's in a file into what the browser gets. */
export function files(root: URL, change = (_path: string, file: Uint8Array<ArrayBuffer>): BodyInit => file) {
  return async (request: Request): Promise<Response> => {
    const { pathname } = new URL(request.url);
    const file = new URL(`.${pathname.endsWith("/") ? `${pathname}index.html` : pathname}`, root);
    const type = types[file.pathname.split(".").at(-1) ?? ""];
    if (!type || !file.pathname.startsWith(root.pathname)) return new Response("Not found", { status: 404 });
    try {
      const body = change(file.pathname, await Deno.readFile(file));
      return new Response(body, { headers: { "content-type": type, "cache-control": "no-store" } });
    } catch (error) {
      if (error instanceof Deno.errors.NotFound) return new Response("Not found", { status: 404 });
      console.error(pathname, error);
      return new Response(String(error), { status: 500 });
    }
  };
}
