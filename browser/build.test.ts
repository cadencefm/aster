// What a build is called. Browsers, and whoever publishes it, tell one from another by that.
import assert from "node:assert/strict";

const root = new URL("../", import.meta.url);

Deno.test("a build keeps its name until something in web/ or the release changes", async () => {
  const home = `${await Deno.makeTempDir({ prefix: "aster-build-" })}/`;
  const copy = async (folder: string) => {
    await Deno.mkdir(home + folder);
    for await (const { name, isDirectory } of Deno.readDir(new URL(folder, root))) {
      if (isDirectory) await copy(`${folder}${name}/`);
      else await Deno.copyFile(new URL(folder + name, root), home + folder + name);
    }
  };
  const build = async () => {
    const { stdout, stderr } = await new Deno.Command(Deno.execPath(), {
      args: ["task", "build"],
      cwd: home,
    }).output();
    const [, name] = new TextDecoder().decode(stdout).match(/^Built ([0-9a-f]{10}):/) ?? [];
    assert.ok(name, new TextDecoder().decode(stderr));
    return name;
  };
  try {
    for (const folder of ["web/", "tools/"]) await copy(folder);
    for (const file of ["deno.json", "LICENSE"]) await Deno.copyFile(new URL(file, root), home + file);
    const names = [await build()];
    assert.equal(await build(), names[0]);
    for (const file of ["index.html", "404.html", "share.jpg", "style.css", "app.ts"]) {
      await Deno.writeTextFile(`${home}web/${file}`, "\n", { append: true });
      names.push(await build());
    }
    const settings = await Deno.readTextFile(`${home}deno.json`);
    await Deno.writeTextFile(
      `${home}deno.json`,
      settings.replace(/"version": ".*?"/, '"version": "1000.0.0"'),
    );
    names.push(await build());
    assert.equal(new Set(names).size, names.length, names.join());
  } finally {
    await Deno.remove(home, { recursive: true });
  }
});
