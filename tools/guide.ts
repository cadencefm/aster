// Turns guide/ into the pages at /docs/, with mdBook. It's only needed when those pages are
// built, so working on Aster itself still takes nothing but Deno.

const root = new URL("../", import.meta.url), book = new URL("tmp/guide/", root), src = new URL("src/", book);
const dist = new URL("dist/", root), out = new URL("docs/", dist);
/** Pages people read in the repository as well. The guide has the same ones, so they can't come to disagree. */
const shared = ["CONTRIBUTING.md", "ARCHITECTURE.md", "docs/material-and-sound.md"];
const repository = "https://github.com/cadencefm/aster/blob/main/";

async function* under(folder: URL): AsyncGenerator<URL> {
  for await (const { name, isDirectory } of Deno.readDir(folder)) {
    if (isDirectory) yield* under(new URL(`${name}/`, folder));
    else yield new URL(name, folder);
  }
}
const from = (folder: URL, file: URL) => decodeURI(file.pathname.slice(folder.pathname.length));
async function put(file: URL, what: string | Uint8Array) {
  await Deno.mkdir(new URL(".", file), { recursive: true });
  await (typeof what === "string" ? Deno.writeTextFile(file, what) : Deno.writeFile(file, what));
}
async function clear(folder: URL) {
  try {
    await Deno.remove(folder, { recursive: true });
  } catch (error) {
    if (!(error instanceof Deno.errors.NotFound)) throw error;
  }
}

/** Where a file is in the guide, if it's there at all. */
const inGuide = (path: string) =>
  path.startsWith("guide/") ? path.slice("guide/".length) : shared.includes(path) ? path : undefined;

/** Links are written so they work in the repository. Point them at the same things from the guide. */
function linked(text: string, path: string): string {
  const up = "../".repeat(inGuide(path)!.split("/").length - 1);
  return text.replace(/\]\((?!\w+:|#)([^)#]+)/g, (_, to) => {
    const wanted = from(root, new URL(to, new URL(path, root))), here = inGuide(wanted);
    return `](${here === undefined ? repository + wanted : up + here}`;
  });
}

await clear(book);
for (
  const path of [
    ...shared,
    ...(await Array.fromAsync(under(new URL("guide/", root)))).map((file) => from(root, file)),
  ]
) {
  const file = new URL(path, root), to = inGuide(path)!;
  if (path.endsWith(".md")) await put(new URL(to, src), linked(await Deno.readTextFile(file), path));
  else await put(new URL(to, /\.(toml|css)$/.test(path) ? book : src), await Deno.readFile(file));
}
await put(new URL("theme/favicon.svg", book), await Deno.readFile(new URL("web/aster.svg", root)));

await clear(out);
try {
  const { success } = await new Deno.Command("mdbook", {
    args: ["build", book.pathname, "--dest-dir", out.pathname],
  }).spawn().status;
  if (!success) Deno.exit(1);
} catch (error) {
  if (!(error instanceof Deno.errors.NotFound)) throw error;
  console.error(
    "The guide is built with mdBook 0.5: https://rust-lang.github.io/mdBook/guide/installation.html",
  );
  Deno.exit(1);
}

// Follow every link that stays on the site. mdBook is happy to leave one that goes nowhere.
const pages = new Map<string, { ids: Set<string>; links: string[] }>();
for await (const file of under(out)) {
  if (!file.pathname.endsWith(".html")) continue;
  const text = await Deno.readTextFile(file);
  pages.set(file.href, {
    ids: new Set([...text.matchAll(/ id="([^"]+)"/g)].map(([, id]) => id!)),
    links: [...text.matchAll(/ (?:href|src)="([^"]+)"/g)].map(([, to]) => to!),
  });
}
const lost: string[] = [];
for (const [page, { links }] of pages) {
  for (const link of new Set(links)) {
    const to = new URL(link.replaceAll("&amp;", "&"), page), { hash } = to;
    if (to.protocol !== "file:") continue;
    to.hash = to.search = "";
    if (to.pathname.endsWith("/")) to.pathname += "index.html";
    const there = pages.has(to.href) || await Deno.stat(to).then(() => true, () => false);
    if (there && (!hash || pages.get(to.href)?.ids.has(decodeURIComponent(hash.slice(1))) !== false)) {
      continue;
    }
    lost.push(`${from(out, new URL(page))} links to ${link}, which isn't there.`);
  }
}
if (lost.length) {
  console.error(lost.join("\n"));
  Deno.exit(1);
}
console.log(`Built the guide: ${pages.size} pages in dist/docs/`);
