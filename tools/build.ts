// Turns web/ into plain files in dist/ that any web server can hand out.
import { stripTypeScriptTypes } from "node:module";

const web = new URL("../web/", import.meta.url), dist = new URL("../dist/", import.meta.url);
const encoder = new TextEncoder(), decoder = new TextDecoder();

async function* under(folder = ""): AsyncGenerator<string> {
  for await (const { name, isDirectory } of Deno.readDir(new URL(folder, web))) {
    if (isDirectory) yield* under(`${folder}${name}/`);
    else yield folder + name;
  }
}

/** Erase the types, and point at the files as they'll be named. */
const script = (text: string) =>
  stripTypeScriptTypes(text).replace(/(["'])(\.{1,2}\/[^"'\n]+)\.ts\1/g, "$1$2.js$1");

const built = new Map<string, Uint8Array<ArrayBuffer>>();
for (const path of (await Array.fromAsync(under())).sort()) {
  const file = await Deno.readFile(new URL(path, web));
  if (path.endsWith(".ts")) {
    built.set(path.replace(/ts$/, "js"), encoder.encode(script(decoder.decode(file))));
  } else built.set(path, file);
}
/** Which release this is, for when something's wrong with it. */
const { version: release } = JSON.parse(await Deno.readTextFile(new URL("../deno.json", import.meta.url)));

// Browsers keep files for a while. A folder named after everything in a version means a page never mixes
// modules from two of them, and anyone waiting for a new page can tell it from the last one.
const all = new Blob([release, ...[...built].flatMap(([path, file]) => [`${path} ${file.length} `, file])]);
const version = new Uint8Array(await crypto.subtle.digest("SHA-256", await all.arrayBuffer())).toHex()
  .slice(0, 10);

/** A file that stays where it is. Everything else moves to a folder of its own. */
function staying(path: string) {
  const file = built.get(path);
  if (!file) throw new Error(`There's no ${path} in web/. Git has the last one.`);
  built.delete(path);
  return file;
}
const pages = new Map(["index.html", "404.html"].map((path) => [path, decoder.decode(staying(path))]));
/** Other sites ask for this at the address they were given, whichever version they saw. */
const share = staying("share.jpg");

/** What a script and everything it imports are called. */
function reached(from: string, found = new Set<string>()): Set<string> {
  if (found.has(from)) return found;
  found.add(from);
  for (
    const [, path] of decoder.decode(built.get(from)).matchAll(/^(?:import|export|\}).*? from "(.+?)";$/gm)
  ) {
    reached(new URL(path!, `file:///${from}`).pathname.slice(1), found);
  }
  return found;
}
// Asking for every module at once saves a slow connection from finding them one import at a time.
const early = [...reached("app.js")].map((path) => `<link rel="modulepreload" href="./${version}/${path}">`);

try {
  await Deno.remove(dist, { recursive: true });
} catch (error) {
  if (!(error instanceof Deno.errors.NotFound)) throw error;
}
async function put(path: string, file: Uint8Array) {
  const to = new URL(path, dist);
  await Deno.mkdir(new URL(".", to), { recursive: true });
  await Deno.writeFile(to, file);
}
for (const [path, file] of built) await put(`${version}/${path}`, file);
await put(
  "index.html",
  encoder.encode(
    pages.get("index.html")!.replace(/((?:href|src)=")\.\//g, `$1./${version}/`)
      .replace('.ts"></script>', '.js"></script>')
      .replace('id="version">from its source', `id="version">${release} (${version})`)
      .replace("</head>", `  ${early.join("\n    ")}\n  </head>`),
  ),
);
// A host shows this at any address, so nothing in it can be found from where it is.
await put("404.html", encoder.encode(pages.get("404.html")!));
await put("share.jpg", share);
await put("LICENSE.txt", await Deno.readFile(new URL("../LICENSE", import.meta.url)));
console.log(`Built ${version}: ${built.size + 4} files in dist/`);
