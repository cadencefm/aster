// Turns web/ into plain files in dist/ that any web server can hand out.
import { stripTypeScriptTypes } from "node:module";

const web = new URL("../web/", import.meta.url), dist = new URL("../dist/", import.meta.url);

async function* under(folder = ""): AsyncGenerator<string> {
  for await (const { name, isDirectory } of Deno.readDir(new URL(folder, web))) {
    if (isDirectory) yield* under(`${folder}${name}/`);
    else yield folder + name;
  }
}

/** Erase the types, and point at the files as they'll be named. */
const script = (text: string) =>
  stripTypeScriptTypes(text).replace(/(["'])(\.{1,2}\/[^"'\n]+)\.ts\1/g, "$1$2.js$1");

const built = new Map<string, string>();
for (const path of (await Array.fromAsync(under())).sort()) {
  const text = await Deno.readTextFile(new URL(path, web));
  built.set(path.replace(/\.ts$/, ".js"), path.endsWith(".ts") ? script(text) : text);
}
const page = built.get("index.html")!;
built.delete("index.html");

// Browsers keep files for a while. A folder named after what's in it means a page
// never mixes modules from two versions of Aster.
const all = new TextEncoder().encode(JSON.stringify([...built]));
const version = new Uint8Array(await crypto.subtle.digest("SHA-256", all)).toHex().slice(0, 10);

/** What a script and everything it imports are called. */
function reached(from: string, found = new Set<string>()): Set<string> {
  if (found.has(from)) return found;
  found.add(from);
  for (const [, path] of built.get(from)!.matchAll(/^(?:import|export|\}).*? from "(.+?)";$/gm)) {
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
async function put(path: string, text: string) {
  const file = new URL(path, dist);
  await Deno.mkdir(new URL(".", file), { recursive: true });
  await Deno.writeTextFile(file, text);
}
for (const [path, text] of built) await put(`${version}/${path}`, text);
await put(
  "index.html",
  page.replace(/((?:href|src)=")\.\//g, `$1./${version}/`)
    .replace('.ts"></script>', '.js"></script>')
    .replace("</head>", `  ${early.join("\n    ")}\n  </head>`),
);
await put("LICENSE.txt", await Deno.readTextFile(new URL("../LICENSE", import.meta.url)));
console.log(`Built ${version}: ${built.size + 2} files in dist/`);
