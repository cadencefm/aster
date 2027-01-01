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

const lost: string[] = [];
function isFile(file: URL): boolean {
  try {
    return file.href.startsWith(root.href) && Deno.statSync(file).isFile;
  } catch {
    return false;
  }
}
/** Change where each link goes, except those to somewhere else on the web. It has to be a file we have. */
function relink(text: string, path: string, change: (wanted: string, part: string) => string): string {
  return text.replace(/\]\((?!\w+:|#)([^)#\s]+)(#[^)\s]*)?/g, (_, to, part = "") => {
    const file = new URL(to, new URL(path, root));
    if (!isFile(file)) lost.push(`${path} links to ${to}, which isn't a file in the repository.`);
    return `](${encodeURI(change(from(root, file), part))}${part}`;
  });
}

/** Links are written so they work in the repository. Point them at the same things from the guide. */
function linked(text: string, path: string): string {
  if (/!\[\s*\]/.test(text)) {
    lost.push(`${path} has a picture without the words for someone who can't see it.`);
  }
  const up = "../".repeat(inGuide(path)!.split("/").length - 1);
  return relink(text, path, (wanted) => {
    const here = inGuide(wanted);
    if (here !== undefined) return up + here;
    if (/\.(svg|png|webp|jpe?g|gif|mp4|webm)$/.test(wanted)) {
      lost.push(`${path} shows ${wanted}. The guide only has the pictures in guide/.`);
    }
    return repository + wanted;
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
/** From the top of the repository, because mdBook doesn't know a space or an accent in a path we've encoded. */
const made = ["build", from(root, book), "--dest-dir", from(root, out)];
await put(new URL("theme/favicon.svg", book), await Deno.readFile(new URL("web/aster.svg", root)));

await clear(out);
try {
  const { success } = await new Deno.Command("mdbook", { args: made, cwd: root }).spawn().status;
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
  if (/\]\(/.test(text.replace(/<(code|script)\b.*?<\/\1>/gs, ""))) {
    lost.push(`${from(out, file)} shows a link as it was typed. A space in a file's name does that.`);
  }
  pages.set(file.href, {
    ids: new Set([...text.matchAll(/ id="([^"]+)"/g)].map(([, id]) => id!)),
    links: [...text.matchAll(/ (?:href|src)="([^"]+)"/g)].map(([, to]) => to!),
  });
}
// The README isn't in the guide, but it's where most people find it.
const readme: string[] = [];
relink(await Deno.readTextFile(new URL("README.md", root)), "README.md", (wanted, part) => {
  const here = inGuide(wanted);
  if (here !== undefined) readme.push(new URL(here.replace(/\.md$/, ".html") + part, out).href);
  return wanted;
});
/** Aster's own page is beside the guide, and has links into it. */
const app = (await Deno.readTextFile(new URL("web/index.html", root))).matchAll(/ href="(docs\/[^"]*)"/g);
const inApp = Array.from(app, ([, to]) => new URL(to!, dist).href);
if (!inApp.length) lost.push("web/index.html has no link to the guide.");
const count = pages.size, shown = new Set<string>();
pages.set(new URL("README.md", root).href, { ids: new Set(), links: readme });
pages.set(new URL("web/index.html", root).href, { ids: new Set(), links: inApp });
for (const [page, { links }] of pages) {
  for (const link of new Set(links)) {
    const to = new URL(link.replaceAll("&amp;", "&"), page), { hash } = to;
    if (to.protocol !== "file:") continue;
    to.hash = to.search = "";
    if (to.pathname.endsWith("/")) to.pathname += "index.html";
    shown.add(to.href);
    const there = pages.has(to.href) || await Deno.stat(to).then(() => true, () => false);
    if (there && (!hash || pages.get(to.href)?.ids.has(decodeURIComponent(hash.slice(1))) !== false)) {
      continue;
    }
    lost.push(
      `${page.startsWith(out.href) ? from(out, new URL(page)) : from(root, new URL(page))} links to ${
        link.replace(out.href, "")
      }, which isn't there.`,
    );
  }
}
for await (const file of under(new URL("guide/", root))) {
  const path = from(root, file), made = new URL(path.slice("guide/".length).replace(/\.md$/, ".html"), out);
  if (path.endsWith(".md") && path !== "guide/SUMMARY.md" && !pages.has(made.href)) {
    lost.push(`${path} isn't in guide/SUMMARY.md, so nobody would find it.`);
  }
  if (path.startsWith("guide/pictures/") && !shown.has(made.href)) lost.push(`${path} isn't on any page.`);
}
if (lost.length) {
  console.error(lost.join("\n"));
  Deno.exit(1);
}
console.log(`Built the guide: ${count} pages in dist/docs/`);
