/** Something in index.html, by its id. Say what it has to be, if that matters. */
export function by(id: string): HTMLElement;
export function by<T extends HTMLElement>(id: string, kind: new () => T): T;
export function by(id: string, kind: new () => HTMLElement = HTMLElement): HTMLElement {
  const found = document.getElementById(id);
  if (!(found instanceof kind)) throw new Error(`The page has no ${kind.name} called ${id}.`);
  return found;
}
export const button = (id: string) => by(id, HTMLButtonElement);

/** Something to choose in a list. */
export function entry(label: string, value = label): HTMLOptionElement {
  return Object.assign(document.createElement("option"), { textContent: label, value });
}

/** Say what a button does, beside the key for it. */
export function label(button: HTMLButtonElement, text: string): void {
  const words = button.querySelector("span")!;
  if (words.textContent !== text) words.textContent = text;
}
