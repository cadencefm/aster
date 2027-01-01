# Aster

Aster is a place to write music in a browser. You start in an empty sky, make one thing, and build outwards
from it. Everything you make is a ring: a melody, a set of chords, a beat, a sound, a section and the core
where the whole song comes together. Come closer to one and it shows more of itself, until you're writing in
it with everything it's wired to gathered round.

It's one of the [Cadence](https://github.com/cadencefm) projects, which are instruments for composing music
and sound. Aster is new and still changing, so anything here may be different next time you look.

## Start it

You need [Deno](https://deno.com). There's nothing to install or build.

```bash
deno task dev
```

Then open <http://localhost:8010>.

## Write something

1. Press **W** for a melody. Press anywhere in the ring to add a note, and drag clockwise as you do to make it
   longer. Further out is higher. Press **Space** to hear it go round, and keep writing while it plays.
2. Press **W** again for chords to go with it. The melody now follows them, so drag a chord in or out and the
   tune goes too. Press the middle of the ring to let go of the chord.
3. Press **S** to put the chords in a section, then **A** and pick the melody. **A** can also add something
   new, and a new melody follows the section's chords. Press **W** to play the section again.
4. Pick **2nd** just above the section's name at the bottom, then press a part and change it. Only the second
   time changes.
5. Press a ring to go to it. Find the sound a melody is wired to and drag its handles while the song plays,
   and notice what's gathered round it: the waves it's made of, the filter they go through and the envelopes
   that move them.

### Change what you wrote

Press a note or a drum hit to choose it. Turn the ring round it to make it louder or softer, and drag the bar
at a note's end to change its length. Drag it round to move it in time, or in and out to change its pitch or
drum.

Choose several and they all change together, keeping their shape. The four keys change too: play them again
straight after, shift them an octave, or make a new melody or beat from them. In a melody that follows chords,
every repeat of the note lights up, because you wrote it once.

| To do this                                 | Use                                                                  |
| ------------------------------------------ | -------------------------------------------------------------------- |
| Choose a stretch of time                   | Drag along the rim. Drag either end to change it.                    |
| Choose more, or let one go                 | Shift and press it                                                   |
| Choose everything in an area               | Shift and drag across it                                             |
| Choose everything in the ring              | ⌘/Ctrl and A                                                         |
| Step outside the key                       | Choose a note, then **♭** or **♯** just above its name at the bottom |
| Let go of what you chose                   | Q, Esc, or press the ring's middle                                   |
| Add a run of drum hits                     | Press an empty step and drag round                                   |
| Make a note or hit louder without choosing | Scroll over it                                                       |

### Give it a name

Every ring has a name at the bottom when you're at it. Press it, or press **R**, and type another. From the
whole sky, **R** names the song, and so does the top of its menu. **Enter** keeps what you typed and **Esc**
puts the old name back.

### Turn a dial

What a ring can't show has a dial in the bottom corner, in the colour of what it changes. Grab its rim and
turn it, or slide up and down from its middle. You can also scroll over it. Hold **Shift** for finer steps,
and press **Esc** before you let go to put it back.

### Play one thing after another

A part in a section can move on to something else partway through, so a verse can change its beat without
being a new section. Go to a section and press a bar in one of its parts. **W** now says **From bar 5**, and
opens everything that part could play from there until its next change. **Nothing** leaves a rest.

**One like** what's playing gives this section a copy of its own. Change the copy, and everywhere else keeps
the original.

| To do this                     | Use                                                             |
| ------------------------------ | --------------------------------------------------------------- |
| Play something from a bar      | Press the bar, then W. Or drag a ring onto the bar.             |
| Move where a stretch begins    | Drag the line where it starts. It covers what you drag it over. |
| Take a stretch out             | Right-click it, or drag its beginning to the end                |
| Change it only the second time | Pick **2nd** first                                              |

### Make it swing

The core has a **Swing** dial that brings every second step of the song in late. You see it as well as hear
it: the off-beat spokes in each ring lean towards the next beat. A third gives the long and short of a
triplet. A melody or beat can have its own swing, so the hats can lean while the kick stays straight.

### Shape a sound

A sound is made from rings too, and you get to them the way you get to anything: come closer. They go round
their sound like moons, too small to see from the whole sky.

| Ring         | What it shows                                                | What you can drag                                      |
| ------------ | ------------------------------------------------------------ | ------------------------------------------------------ |
| **Sound**    | A note's life, from the top. Further out is louder.          | How it rises, holds and lets go, and how bright        |
| **Wave**     | Its shape, once round for each time the note goes round      | The handle at the top, to go round more or fewer times |
| **Filter**   | What it lets through, filled in. Further out is brighter.    | How bright it is, and how far its envelope opens it    |
| **Envelope** | How far it opens, bends or fades something as a note goes on | How it rises, holds and lets go                        |
| **Kit**      | A circle for each drum. Press one to hear it.                | Go to a drum to shape it like any other sound          |

In a sound, **W** adds a wave, some noise or a filter. In a wave, **A** has another wave shake it, which is
where bells and growls come from. You see what each choice does to its shape before you keep it.

**Share a piece between sounds.** In a wave, filter or envelope, press **D** and pick another sound. If you
can see both, you can also drag one onto the other. It moves out into the open sky with a line to each sound
that uses it, and changing it changes them all. **Split it off** gives one of them its own copy again.

**Put a sound inside a sound.** Most drums are two things fading at different speeds: a click and a boom, or a
drum skin and its wires. Press **W** and pick **A sound inside** for a layer with a life of its own, or drag a
sound you have onto another. A sound inside can be shared too, so two hats and a cymbal can all be filtered
out of one piece of metal.

### Open a sound over the music

An envelope moves a sound the same way for every note. A **shape** moves it over bars, so a bass line can open
up slowly through a verse. It's a line you draw round a ring. Further out is more, and the middle leaves
things as they were.

1. Go to a sound, press **W** and pick **A shape to open it**. The new shape goes into every section where you
   hear that sound.
2. Press in its ring and go round to draw. What you draw replaces what was there.
3. Set how far it moves things with the dial in the corner.
4. Play, and go to the sound's filter to watch it open.

One shape can move several things, each by its own amount. Press **D** in the shape to pick another, or go to
a filter and press **A** to have it follow a shape you have. A filter opens, a wave bends up in pitch, a drive
pushes harder, and an instrument fades, moves to one side or sends more to an echo. Two shapes that move the
same thing add together.

A shape that's level all the way round sets things and leaves them there. Give each section one of those,
moving several instruments, and it's that section's mix.

| To do this                        | Use                                              |
| --------------------------------- | ------------------------------------------------ |
| Move one corner                   | Pull it in or out, then put it anywhere          |
| Take a corner away                | Right-click it                                   |
| Stretch it over more or less time | Drag the handle at the top of its rim            |
| Flip it, reverse it or halve it   | W                                                |
| Take it out of one section        | Go to the section, press the shape in it, then X |

### Drive a part, or hold it down

A **drive** pushes a part up against a ceiling until it flattens. A little warms it, and a lot turns a smooth
bass into a buzz. A **compressor** turns down whatever gets loud, so a part sits at a steadier level.

Go to a melody or beat, press **D** for **Put it through**, and try what's there. You can do it while the song
plays. It goes on as a **bead**, sitting on the line between the melody and each section that plays it. The
section asks for the melody through that drive, so the notes that pass it turn orange on their way to the
sound.

To drive a part in one section only, go to the section, press the part, then **S**. With **2nd** picked, only
the second time is driven.

Go to the drive itself to see what it does. A wave grows as it goes round the ring, until it hits the ceiling
and goes flat. Drag the handle where that happens: back towards the top to push harder, in or out to change
how loud it comes out.

| To do this                             | Use                                                        |
| -------------------------------------- | ---------------------------------------------------------- |
| Put several on, and change their order | Slide a bead past another. Nearest the section comes first |
| Take one off                           | Pull the bead off its line, or right-click it              |
| Put something else through it          | Drop the bead on another melody or beat, or D in the drive |
| Give one section its own copy          | **Split it off** in the drive                              |

In a compressor's ring, the curve starts to bend where it takes hold. Drag that handle round to take hold
sooner, and the other one in to hold on more firmly. While it plays, a light rides round the curve.

A drive or compressor that several lines use has a ring in the open sky, and an orange stop at every section
where something goes through it. Point at it to light them all.

### Mix it

Every sound or kit that a section plays comes out into a **strip**, just outside the sounds, and every strip
runs to the edge of the sky, which is what you hear. However many parts play an instrument, it has one strip.

Go to a strip and drag its handle: out is louder, and round is left or right. The keys do the rest.

- **W** puts the whole instrument through a drive or a compressor, after its parts have come together.
- **A** sends some of it to a room or an echo. That has a strip of its own further out, which any instrument
  can send to. Drag a send's handle out to send more. At nothing, the line stays so you can bring it back.
- **D** picks a shape to fade it, move it across or change what it sends.

**Make the bass duck under the kick.** Go to the bass's strip, press **W** and pick **Duck under** the kick. A
violet line runs from the kick to a bead on the bass's line, and every kick pushes the bass down. The kick
still comes out with the rest of its kit. For any other compressor, **D** picks what pushes it.

**Mix one drum by itself.** In a kit, press **D** and pick the drum. It comes out on its own strip, and the
rest stay together.

### Keys

The four keys around a ring always say what comes next. Undo covers everything, including starting a new song:
press ⌘Z or Ctrl+Z, with Shift to redo.

Every song you make stays in this browser. Click the song's name to see them all and go from one to another.
Browsers can clear what a page has kept, and Safari does after a week without a visit, so use **Save to a
file** for anything you'd miss.

| To do this                                          | Use                                      |
| --------------------------------------------------- | ---------------------------------------- |
| Play or pause                                       | Space                                    |
| Hear only the ring you're at, or the part you chose | F                                        |
| Go back to what was playing, or stop if nothing was | F again                                  |
| Go back, or see the whole sky                       | Q, Esc                                   |
| Remove what you're at, or chose                     | X                                        |
| Name what you're at, or the song                    | R                                        |
| Remove a note or hit                                | Right-click it, or drag it to the middle |
| Change a ring's length                              | Drag the handle at the top of its rim    |

### Choose from rings

A label with a broken ring on it, like **Another sound**, opens the rings you could have. Each one is a small
picture of what you'd get. Point at one and you hear it, and see it in place in the ring you're at. Nothing is
yours until you keep it, and if the song is playing you hear the choice in it as it goes.

You can do it in one movement: press the label, slide onto a ring and let go. Or hold the key, point with your
other hand and let go of the key.

| To do this                    | With a mouse or finger | With the keys                               |
| ----------------------------- | ---------------------- | ------------------------------------------- |
| Try one                       | Point at it            | The same key, then the two keys either side |
| Keep it                       | Press it               | The same key again                          |
| Put them away, change nothing | Press anywhere else    | The opposite key, Q or Esc                  |

A long song can have hundreds to choose from. Then they turn past you like a big wheel, starting with what's
played nearest to where you are. Scroll, drag or flick to turn it, or hold down one of the two keys either
side. The one that comes to rest in the middle is the one you hear. The wheel goes all the way round, so the
new ones are just before the first.

### Read the sky

The **core** is in the middle. It's the whole song, and its sections go round it clockwise from the top, in
the order you hear them. The melodies, chords and beats they play go round outside them, and the sounds are
outside those, with the drives, filters and shapes that change them. The strips they're mixed on are furthest
out, inside the edge. Aster works out where everything goes from the music, so there's nothing to arrange.

Every part has its own line, which stops at each section that plays it. The line is heavy while the part keeps
playing and thin where it only passes a section, so you can see where a part drops out and comes back. Point
at a part to light its line, or at a section to light every line that stops there.

While the song plays, lights run outwards. The core sets off each section as its turn comes, a section sets
off a part each time the part comes round, and a part sets off its sound with every note. They leave early, so
each one reaches the sound as you hear it.

### Look around

| To do this                       | With a mouse or trackpad    | With two fingers on a screen |
| -------------------------------- | --------------------------- | ---------------------------- |
| Look around                      | Scroll, or drag the sky     | Drag                         |
| Come closer or step back         | Pinch, or ⌘/Ctrl and scroll | Pinch                        |
| Spread things out or gather them | Shift and scroll            | Twist                        |
| Put the view back                | E                           |                              |

Press a ring to go to it, or pinch towards it. You can also just move the view from one ring to the next.
Whatever is in the middle gathers what it's wired to and takes the four keys, and everything else goes faint
without leaving its place. Halfway between two rings, both are in full view.

Every ring you go to is as close as you last chose, up to where it fills the window, and the whole sky keeps
its own view. The core waits in the corner whenever it's out of sight.

## What it can't do yet

Recorded audio, a filter that opens to a pattern, effects other than drive, compressor, room and echo, groups
of instruments, adding a drum to a kit, and a part that starts partway through what it plays.

[Material and sound](docs/material-and-sound.md) collects ideas for where it could go next.

## Work on it

[How Aster works](ARCHITECTURE.md) is the way in to the code, and [contributing](CONTRIBUTING.md) says how to
try, check and send a change.

## License

[MIT](LICENSE)
