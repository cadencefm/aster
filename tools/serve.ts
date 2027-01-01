// Serves web/, or a folder you name, to this computer only. Browsers can't read TypeScript,
// so each module has its types erased on the way out. Line numbers stay the same.
import { stripTypeScriptTypes } from "node:module";
import { files } from "./files.ts";

Deno.serve(
  { hostname: "127.0.0.1", port: 8010 },
  files(
    new URL(`../${Deno.args[0] ?? "web"}/`, import.meta.url),
    (path, file) => path.endsWith(".ts") ? stripTypeScriptTypes(new TextDecoder().decode(file)) : file,
  ),
);
