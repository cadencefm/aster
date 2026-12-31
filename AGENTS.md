# Working on Aster

Run `deno task check` before you commit. It covers formatting, lint, types and tests.

## Where things belong

- `web/song/` is the song and the rules of music. It knows nothing about drawing, sound or the browser. Every
  change is a function from one song to the next, in `edit.ts`.
- `web/sound/` turns a plan of notes into sound. It runs on the audio thread, so it makes no garbage while it
  plays.
- `web/sky/` draws the song and reads your hands. `layout.ts` owns where everything is and how you're looking
  at it.
- `web/book.ts` owns the current song, undo and saving. A gesture tries a change with `attempt`, then calls
  `keep` or `drop`.
- `web/app.ts` joins them to the page.

## What to hold on to

- Each thing is written once. A section, a follow or a second visit points at it and holds only what's
  different.
- Nothing in the sound is hidden. Every filter, effect or limit is a stage you can see and choose. Pausing
  lets tails ring.
- Following, moving and playing never change the size or spacing of a ring under your hand.
- Show what comes next, not everything that's possible.
- No packages and no build step. Ask before adding either.
- A file is checked completely before it's opened, and a bad one leaves the current song alone.
