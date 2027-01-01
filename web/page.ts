/** Something in index.html, by its id. */
export const by = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
export const button = (id: string) => by<HTMLButtonElement>(id);
