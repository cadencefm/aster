/** How long the browser has to take a file. An iPad asks you first, and you might be a while. */
const KEPT = 60_000;

/** Save a file, named after the song in it. */
export function download(song: string, ending: string, file: Blob): void {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(file);
  link.download = `${song.replaceAll(/[/\\:]/g, "-")}.${ending}`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), KEPT);
}
