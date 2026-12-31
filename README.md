# Aster

Aster is a place to write music in a browser. You start in an empty sky, make one thing, and build outwards
from it. Everything you make is a ring: a melody, a set of chords, a beat, a sound, a section and the song
itself. A ring looks the same small or open, and opens where it sits with its wires still attached.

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
3. Press **S** to put it in a section. Press **W** in the section to play it again.
4. Pick **2nd** above the bar, then press a part and change it. Only the second time changes.
5. Open the sound a melody is wired to. Drag its handles while the song plays.

The four keys around a ring always say what comes next. Undo covers everything, including starting a new song.
Your work stays in this browser, and **Save to a file** in the song's menu keeps a copy.

| To do this                    | Use                                      |
| ----------------------------- | ---------------------------------------- |
| Play or pause                 | Space                                    |
| Hear only what's open         | F                                        |
| Go back, or see the whole sky | Q, Esc                                   |
| Remove what's open or chosen  | X                                        |
| Remove a note                 | Right-click it, or drag it to the middle |
| Make a note louder or softer  | Scroll over it                           |
| Change a ring's length        | Drag the handle at the top of its rim    |

### Look around

| To do this                       | With a mouse or trackpad    | With two fingers on a screen |
| -------------------------------- | --------------------------- | ---------------------------- |
| Look around                      | Scroll, or drag the sky     | Drag                         |
| Come closer or step back         | Pinch, or ⌘/Ctrl and scroll | Pinch                        |
| Spread things out or gather them | Shift and scroll            | Twist                        |
| Put the view back                | E                           |                              |

Press a ring to go to it. Every ring you open is as close as you last chose, and the whole sky keeps its own
view.

## What it can't do yet

Recorded audio, automation, effects of your own, ducking, groups, and a part that starts partway through a
section.

## License

[MIT](LICENSE)
