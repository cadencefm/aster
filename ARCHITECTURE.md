# How Aster works

A song is a set of things that point at each other. Some are **material**: melodies, chords, beats and shapes.
A section plays them, and each time the song comes to a section is a **visit**. Everything else, what you see,
what you hear and what the next key offers, is worked out from it.

![Your hands ask for a different song. What you see is drawn from it, and what you hear is planned from it. The
sound tells the picture where it's got to and how loud it is.](guide/pictures/how-it-fits.svg)

Say you raise one note in a melody that plays in three sections. Your hand asks for the same song with that
one note higher. The book shows it to you straight away, and keeps it when you let go. The sky draws it
wherever the melody is, and the next time it comes round in any of those sections, you hear it. Nothing had to
be told about the other two.

Songs never change in place. A change makes a new song that shares everything it didn't touch with the last
one. That's why undo is only a list of songs, why you can hear a choice before you keep it, and why anything
worked out from a song can be kept until there's a new one.

## Where things belong

- `web/song/` is the song and the rules of music. It knows nothing about drawing, sound or the browser. Every
  change is a function from one song to the next: `edit.ts` for what you write, `making.ts` for sounds and
  what they're made from, `settings.ts` for what you turn, with how far each goes, which files are held to as
  well, and `things.ts` for what they all do, like copying a thing with everything it needs. `model.ts` is
  what a song can hold. Ids of things, parts and visits are only strings when Aster runs, but each has a type
  of its own, so one can't be used for another. `find` looks for something that may have gone, and `get` is
  for what has to be there. `records.ts` lists what's in a record without forgetting what its names are.
  `strikes.ts` says what notes a thing has and when they strike, `ways.ts` what each is heard through and
  where, `visits.ts` when the song gets to each section, `playing.ts` what's playing, from when to when, and
  where in it the music is, and `plan.ts` turns that into what the engine needs. `byhand.ts` is what you hear
  when you press something or play it from a keyboard, which goes the same way it would in the song.
  `patch.ts` turns a sound into the list of stages a voice runs. `swing.ts` bends time between how music is
  written and how it's heard. `shape.ts` is a shape's line and what it does to it, and `shaping.ts` wires it
  to what it moves. `effects.ts` puts parts and strips through effects, and says which bead is on which line.
  `mixing.ts` works out where every instrument comes out, what comes out on each strip and what it sends, and
  `fader.ts` how far a level travels. `decibels.ts` turns levels into decibels and back, and `curves.ts` is
  what a drive and a compressor do to a level, for the sound and the rings alike. `triggers.ts` says what sets
  off what and when, from the core out to the sounds.
- `web/sound/` turns a plan of notes into sound. It runs on the audio thread, where stopping to clear up
  memory can leave a gap in the sound, so anything that runs for every sample should reuse what it has. It
  doesn't everywhere yet. `player.ts` is the page's end of it, and the only place that knows what's playing,
  where the song is and what to go back to. `output.ts` is the browser's way out for sound, and knows whether
  any is coming out. `messages.ts` is everything the page and the audio thread can say to each other. The page
  sends the notes to play and when, and only `engine.ts` knows which are sounding. It runs each part through
  its own effects and then its level, adds the parts up on the strip their instrument comes out on, and sends
  strips on to returns and the main. `chain.ts` is what a part or a strip goes through, one after another, and
  `drive.ts`, `compressor.ts` and `space.ts` are what can be in it. `block.ts` is what they all work on and
  promise each other, and how any setting gets where it's going without a jump. `recording.ts` has the same
  engine play a whole song into a file as fast as it can, `wav.ts` writes that file, and `recorder.ts` is the
  thread it happens on, so the sky keeps moving.
- `web/sky/` draws the song and reads your hands. `layout.ts` owns where everything is, how you're looking at
  it and which ring you're at. The page tells it how much room there is: in `style.css`, `#room` is what's
  left for the ring you're at and `#whole` for the whole sky. `orbits.ts` works out every ring's place from
  the song, in shells: the core, its sections, what they play, what makes the sound, then the strips and
  returns it comes out on, `paths.ts` the way a wire goes, `flight.ts` how early a light leaves to get to the
  end of one in time, `seats.ts` what gathers around a ring and `corners.ts` where that goes in a window with
  no room beside it, `camera.ts` how the view travels, `chosen.ts` which notes you have chosen and where their
  handles are, `compass.ts` what the four keys offer, `taking.ts` what you can take away and why some things
  stay, `chips.ts` the small buttons under a ring, `workshop.ts` what they offer inside a sound, `effects.ts`
  what they offer for effects, `mixer.ts` on a strip, `moving.ts` for what shapes move, and `fan.ts` where
  choices open. `controls.ts` lists what you can set on the ring you're at, `dials.ts` is the dials you set it
  with, and `settling.ts` knows when a scroll is over. `amounts.ts` writes an amount the same way wherever you
  see it. `beads.ts` says where a bead sits on its line, for both the painter and your hands. `draw.ts` paints
  the sky, `voicing.ts` the rings of sounds and what they're made from, and `strips.ts` those of strips, rooms
  and echoes. All use the marks in `pen.ts`. `loudness.ts` takes how loud everything has been and lets it fall
  away smoothly, for every light and meter. `shaped.ts` turns a shape into a line round a ring, and a place in
  the ring back into a corner.
- `web/desk/` is what you're working on and where you are in it. It knows nothing about the page, so a test
  can sit at the same desk you do. `desk.ts` is what the sky and the page share: where you are, how you got
  there, and every way to change the song. `choosing.ts` is the choices that are open and the one you're
  trying, `listening.ts` is what you hear from where you are, and `piano.ts` what you're playing key by key:
  which ring the keys play, and for each one that's down, what it's playing and what holds it. Anything that
  has keys plays through it, so they all do the same. `option.ts` is what a key can do: something straight
  away, or a choice. `words.ts` says where you are and how far a change would be heard. `book.ts` owns the
  current song, undo and saving. Something that changes all at once is a `change`. What you hold, turn or look
  through first is a draft, and only whoever began it can keep it. When something else begins, the draft is
  over, and so is whatever your hand was doing with it. What you see is either kept in this browser or the
  book says it isn't, because there was no room or the browser keeps nothing. If another tab changes a song
  while yours isn't kept, yours goes on as a song of its own. `shelf.ts` is where songs are kept in the
  browser, each in a place of its own.
- `web/page/` is everything on the page that isn't in the sky, and `elements.ts` finds it. `bar.ts` is the bar
  along the top, `panel.ts` the one along the bottom, `points.ts` the labels for the four keys, `fields.ts`
  what you type in, and `songs.ts` the menu of songs and what tells you when one isn't kept. `recordings.ts`
  saves a song as audio while you carry on, and `download.ts` hands you a file. `help.ts` opens the help,
  whose words are in `index.html`. `doing.ts` is everything you can do with a button or a key, and when you
  can. `midi.ts` hears the keyboards you've plugged in, and `keybed.ts` is the one along the bottom of the
  page. `keys.ts` is which key of your computer does what, `pinches.ts` gives every pinch on a trackpad to the
  sky, wherever on the page it is, and `frames.ts` knows when there's something to draw.
- `web/app.ts` puts a desk on the page, and draws both.
- `tools/serve.ts` is the server you work with, and `tools/build.ts` makes the files we publish. `browser/`
  uses those files in a real Chrome.

## A new kind of thing

Add it to `Thing` in `model.ts` and follow the type errors. They take you to how it's drawn, its keys and
dials, how it sounds, how it's read from a file and what it points at. They can't tell what else might point
at it, so look at `connect` in `file.ts`, and at `movable` in `shape.ts` if a shape should be able to move it.

## What to hold on to

- Each thing is written once. A section, a follow or a second visit points at it and holds only what's
  different.
- Nothing in the sound is hidden. Every filter, effect or limit is a stage you can see and choose. Pausing
  lets tails ring. Only three things cut a sound short. Trying the next choice does. So does a 65th note at
  once, which takes the place of the one you'd miss least. And when a number goes bad, like a sound turned up
  past what numbers can hold, whatever it was going through starts again from silence. The echo and the room
  still have [filters you can't see](https://github.com/cadencefm/aster/issues/57).
- A knob stays where you put it. A shape that moves it is drawn as a live mark beside it, and what several
  shapes do to one thing adds together.
- What only one sound uses goes round that sound, out of sight until you're close. What several use has its
  own place in the sky. The song works that out in `keepers`, so nothing has to say which it is.
- Where things go comes from the music. A song never stores a position, and nobody has to tidy the sky.
- Nobody loses music to Aster. Never delete or write over the only copy of a song, even one that can't be
  opened yet.
- There are no modes. Going somewhere only moves the camera, and how big a ring is decides what it shows and
  whether you can write in it. Only what's wired to the ring you're at leaves its place, and it goes home
  again.
- Following, moving and playing never change the size or spacing of a ring under your hand.
- Show what comes next, not everything that's possible.
- Offer rings to choose from, not a list of names. A choice is the song you'd have, so its picture, what you
  hear and what you keep are always the same thing. A broken rim means it isn't yours yet.
- No packages, and nothing to build while you work. Browsers can't read TypeScript, so its types are erased on
  the way out. Ask before adding either.
- A file is checked completely before it's opened, and a bad one leaves the current song alone. When a change
  means older songs can't be read, raise `version` in `file.ts` so they say so.
- Nothing you kept is ever written over. A song that can't be read stays where it is until you remove it, and
  undo brings back any song you removed. When two tabs have the same song open, what one does becomes a step
  in the other, so undo reaches both.
- Every change leaves a song that opens and plays. An edit that can't do that says why, in words. `keep`
  checks once more, and `test/wander.test.ts` makes a few thousand changes at random to find one that slips
  through.

## From a note to your ears

1. `plan.ts` reads the song and writes a plan: every note in time order, which part it's on, and what that
   part goes through.
2. The page sends the plan to the audio thread. The engine carries on from where it was, and it alone knows
   what's sounding. It looks for each of those notes in the new plan: the same pitch in the same visit, held
   where you are now. If it's there, it ends where the plan says. If it isn't, it's let go and its tail rings
   out, or it stops at once if you're trying a choice.
3. A note starts a voice, which runs its sound's stages one after another: waves, noise, filters, and the
   envelopes that open and close them. There are 64. When they're all busy, the one you'd miss least makes
   room.
4. Voices on the same part add up and go through the part's effects. Parts add up on the strip their
   instrument comes out on. Strips go on to the returns they send to, and to the main.
5. Sixty times a second at most, the engine says where it is, which notes are sounding and how loud each strip
   has been. The lights, the meters and the dots on a sound come from that, so they're right whether the song
   played a note or you did. What's under the playhead on a melody or a section comes from the song.
6. When the music ends, or you stop it, what's still ringing dies away as it was. Shapes stay where they had
   got to until it's gone or you play something else. When you open another song, what's left of the last one
   rings out too, and nothing in the new song touches it, even where their ids are the same.

## Publishing

`deno task build` erases the types, points each import at the file's new name and writes plain files to
`dist/`. Nearly everything goes in a folder named after all of that version, so a browser never mixes modules
from two of them, and a new page can be told from the last one. The page itself stays at the top, and so does
the picture a shared link shows, because other sites keep asking for it where they first found it.
`deno task browser` builds the site, then writes and plays music in it.

`deno task guide` adds the guide at `docs/`. Its pages are in `guide/`, and it shares a few with the
repository, so there's one of each. It follows every link, and stops if one goes nowhere. `deno task site`
does all of that and serves it at <http://localhost:8010>.

Only a release changes what's published, so nobody's page changes in the middle of a song. A page fetches its
sound the first time it makes one, so one that was opened before a release still needs the files it came with.
Each release keeps its whole site, and the next few put its folder back beside theirs.
