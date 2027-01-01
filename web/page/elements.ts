/** Something in index.html, by its id. */
export const by = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
export const button = (id: string) => by<HTMLButtonElement>(id);

/** Something to choose in a list. */
export function entry(label: string, value = label): HTMLOptionElement {
  return Object.assign(document.createElement("option"), { textContent: label, value });
}

/** Say what a button does, beside the key for it. */
export function label(button: HTMLButtonElement, text: string): void {
  const words = button.querySelector("span")!;
  if (words.textContent !== text) words.textContent = text;
}
