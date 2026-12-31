# Working on Aster

Run `deno task check` before you commit. It covers formatting, lint, types and tests.

## Where things belong

- `web/song/` is the song and the rules of music. It knows nothing about drawing, sound or the browser. Every
  change is a function from one song to the next: `edit.ts` for what you write, `making.ts` for sounds and
  what they're made from, and `things.ts` for what both do, like copying a thing with everything it needs.
  `patch.ts` turns a sound into the list of stages a voice runs. `swing.ts` bends time between how music is
  written and how it's heard. `shape.ts` is a shape's line and what it does to it, and `shaping.ts` wires it
  to what it moves. `effects.ts` puts parts and strips through effects, and says which bead is on which line.
  `mixing.ts` works out where every instrument comes out and what it sends, and `fader.ts` how far a level
  travels. `triggers.ts` says what sets off what while the song plays, from the core out to the sounds.
- `web/sound/` turns a plan of notes into sound. It runs on the audio thread, so it makes no garbage while it
  plays. `engine.ts` runs each part through its own effects and then its level, adds the parts up on the strip
  their instrument comes out on, and sends strips on to returns and the main. `chain.ts` is what a part or a
  strip goes through, one after another, and `drive.ts`, `compressor.ts` and `space.ts` are what can be in it.
- `web/sky/` draws the song and reads your hands. `layout.ts` owns where everything is, how you're looking at
  it and which ring you're at. `orbits.ts` works out every ring's place from the song, in shells: the core,
  its sections, what they play, what makes the sound, then the strips and returns it comes out on, `paths.ts`
  the shape of a wire, `seats.ts` what gathers around a ring, `camera.ts` how the view travels, `chosen.ts`
  which notes you have chosen and where their handles are, `compass.ts` what the four keys offer,
  `workshop.ts` what they offer inside a sound, `effects.ts` what they offer for effects, `mixer.ts` on a
  strip, `moving.ts` for what shapes move, and `fan.ts` where choices open. `controls.ts` lists what you can
  set on the ring you're at, and `dials.ts` is the dials you set it with. `beads.ts` says where a bead sits on
  its line, for both the painter and your hands. `draw.ts` paints the sky, `voicing.ts` the rings of sounds
  and what they're made from, and `strips.ts` those of strips, rooms and echoes. All use the marks in
  `pen.ts`. `loudness.ts` is how brightly a line glows for how loud it is. `shaped.ts` turns a shape into a
  line round a ring, and a place in the ring back into a corner.
- `web/book.ts` owns the current song, undo and saving. A gesture tries a change with `attempt`, then calls
  `keep` or `drop`.
- `web/app.ts` joins them to the page.

## What to hold on to

- Each thing is written once. A section, a follow or a second visit points at it and holds only what's
  different.
- Nothing in the sound is hidden. Every filter, effect or limit is a stage you can see and choose. Pausing
  lets tails ring. Only trying one choice after another cuts the last one short.
- A knob stays where you put it. A shape that moves it is drawn as a live mark beside it, and what several
  shapes do to one thing adds together.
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
- A file is checked completely before it's opened, and a bad one leaves the current song alone. When a change
  means older songs can't be read, raise `version` in `file.ts` so they say so.

[Material and sound](docs/material-and-sound.md) has our notes on changing material and designing sounds in
this sky. Read it before adding either, and add what you learn.
