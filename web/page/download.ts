/** Where the last file is. An iPad asks you before it takes one, so it stays there until there's another. */
let last = "";

/** Save a file, named after the song in it. */
export function download(song: string, ending: string, file: Blob): void {
  URL.revokeObjectURL(last);
  const link = document.createElement("a");
  link.href = last = URL.createObjectURL(file);
  link.download = `${song.replaceAll(/[/\\:]/g, "-")}.${ending}`;
  link.click();
}
