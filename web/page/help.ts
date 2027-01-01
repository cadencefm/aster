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

/** Is it open? Then nothing you do is for the sky behind it. */
export const helping = () => by("help", HTMLDialogElement).open;

export function help(): void {
  const help = by("help", HTMLDialogElement);
  by("report", HTMLAnchorElement).href = reporting(by("version").textContent, navigator.userAgent);
  button("how").onclick = () => {
    by("files").hidePopover();
    help.showModal();
    // Not on Close, where Space would press it instead of going down the page.
    help.focus();
  };
  button("enough").onclick = () => help.close();
  /** Everything beside it counts as the help itself, but isn't where the help is. */
  const beside = ({ target, clientX: x, clientY: y }: MouseEvent) => {
    const { left, top, right, bottom } = help.getBoundingClientRect();
    return target === help && (x < left || x > right || y < top || y > bottom);
  };
  let began = false;
  help.onpointerdown = (event) => began = beside(event);
  // You can go past its edge while you're choosing words to copy.
  help.onclick = (event) => {
    if (began && beside(event)) help.close();
  };
}
