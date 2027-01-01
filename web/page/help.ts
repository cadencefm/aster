// The short help that opens over the sky from the song's menu. What it says is in index.html.
import { button, by } from "./elements.ts";

/**
 * Where you'd say that something went wrong. It fills in which Aster and which browser, for you to read
 * before you send anything. Nothing about your song goes with it.
 */
export function reporting(version: string, browser: string): string {
  const form = new URL("https://github.com/cadencefm/aster/issues/new?template=problem.yml");
  form.searchParams.set("version", `Aster ${version}, ${browser}`);
  return form.href;
}

export function help(): void {
  by("report", HTMLAnchorElement).href = reporting(by("version").textContent, navigator.userAgent);
  button("how").onclick = () => {
    by("files").hidePopover();
    by("help").showPopover();
  };
}
