# Working on Aster

Run `deno task check` before you commit. It covers formatting, lint, types and tests.

## Where things belong

- `web/song/` is the song and the rules of music. It knows nothing about drawing, sound or the browser. Every
  change is a function from one song to the next: `edit.ts` for what you write, `making.ts` for sounds and
  what they're made from, and `things.ts` for what both do, like copying a thing with everything it needs.
  `patch.ts` turns a sound into the list of stages a voice runs. `swing.ts` bends time between how music is
  written and how it's heard. `shape.ts` is a shape's line and what it does to it, and `shaping.ts` wires it
  to what it moves. `effects.ts` puts parts through effects, and says which bead is on which line.
  `triggers.ts` says what sets off what while the song plays, from the core out to the sounds.
- `web/sound/` turns a plan of notes into sound. It runs on the audio thread, so it makes no garbage while it
  plays. Each part has a strip of its own, which goes through its drives and then to its level.
- `web/sky/` draws the song and reads your hands. `layout.ts` owns where everything is, how you're looking at
  it and which ring you're at. `orbits.ts` works out every ring's place from the song, in shells: the core,
  its sections, what they play, then what makes the sound, `paths.ts` the shape of a wire, `seats.ts` what
  gathers around a ring, `camera.ts` how the view travels, `chosen.ts` which notes you have chosen and where
  their handles are, `compass.ts` what the four keys offer, `workshop.ts` what they offer inside a sound,
  `effects.ts` what they offer for effects, and `fan.ts` where choices open. `beads.ts` says where a bead sits
  on its line, for both the painter and your hands. `draw.ts` paints the sky, `voicing.ts` the rings of sounds
  and what they're made from, and both use the marks in `pen.ts`. `shaped.ts` turns a shape into a line round
  a ring, and a place in the ring back into a corner.
- `web/book.ts` owns the current song, undo and saving. A gesture tries a change with `attempt`, then calls
  `keep` or `drop`.
- `web/app.ts` joins them to the page.

## What to hold on to

- Each thing is written once. A section, a follow or a second visit points at it and holds only what's
  different.
- Nothing in the sound is hidden. Every filter, effect or limit is a stage you can see and choose. Pausing
  lets tails ring.
- What only one sound uses goes round that sound, out of sight until you're close. What several use has its
  own place in the sky. The song works that out in `keepers`, so nothing has to say which it is.
- Where things go comes from the music. A song never stores a position, and nobody has to tidy the sky.
- There are no modes. Going somewhere only moves the camera, and how big a ring is decides what it shows and
  whether you can write in it. Only what's wired to the ring you're at leaves its place, and it goes home
  again.
- Following, moving and playing never change the size or spacing of a ring under your hand.
- Show what comes next, not everything that's possible.
- Offer rings to choose from, not a list of names. A choice is the song you'd have, so its picture, what you
  hear and what you keep are always the same thing. A broken rim means it isn't yours yet.
- No packages and no build step. Ask before adding either.
- A file is checked completely before it's opened, and a bad one leaves the current song alone.

[Material and sound](docs/material-and-sound.md) has our notes on changing material and designing sounds in
this sky. Read it before adding either, and add what you learn.
