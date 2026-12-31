# Aster

Aster is a place to write music in a browser. You start in an empty sky, make one thing, and build outwards
from it. Everything you make is a ring: a melody, a set of chords, a beat, a sound, a section and the song
itself. Come closer to one and it shows more of itself, until you're writing in it with everything it's wired
to gathered round.

Aster is a working name for an experiment, so anything here may change.

## Start it

You need [Deno](https://deno.com). There's nothing to install or build.

```bash
deno task dev
```

Then open <http://localhost:8010>.

## Write something

1. Press **W** for a melody. Press anywhere in the ring to add a note, and drag clockwise as you do to make it
   longer. Further out is higher.
2. Press **W** again to hear it with chords. The melody now follows them, so change a chord and the tune goes
   with it.
3. Press **S** to put the chords in a section, then **A** to bring in the melody. Press **W** in the section
   to play it again.
4. Pick **2nd** above the bar, then press a part and change it. Only the second time changes.
5. Go to the sound a melody is wired to. Drag its handles while the song plays.

The four keys around a ring always say what comes next. Undo covers everything, including starting a new song.
Your work stays in this browser, and **Save to a file** in the song's menu keeps a copy.

| To do this                      | Use                                      |
| ------------------------------- | ---------------------------------------- |
| Play or pause                   | Space                                    |
| Hear only the ring you're at    | F                                        |
| Go back, or see the whole sky   | Q, Esc                                   |
| Remove what you're at, or chose | X                                        |
| Remove a note                   | Right-click it, or drag it to the middle |
| Make a note louder or softer    | Scroll over it                           |
| Change a ring's length          | Drag the handle at the top of its rim    |

### Read the sky

The song is in the middle. Its sections go round it clockwise from the top, in the order you hear them. What
they play goes round outside them, and the sounds and anything else those need are further out. Aster works
out where everything goes from the music, so there's nothing to arrange.

Every part has its own line, which stops at each section that plays it. The line is heavy while the part keeps
playing and thin where it only passes a section, so you can see where a part drops out and comes back. Point
at a part to light its line, or at a section to light every line that stops there. While the song plays, each
note travels along the lines it's heard through.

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

Every ring you go to is as close as you last chose, and the whole sky keeps its own view. The song's ring
waits in the corner whenever it's out of sight.

## What it can't do yet

Recorded audio, automation, effects of your own, ducking, groups, and a part that starts partway through a
section.

[Material and sound](docs/material-and-sound.md) collects ideas for where it could go next.

## License

[MIT](LICENSE)
