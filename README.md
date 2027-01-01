# Aster

Aster is a place to write music in a browser. You start in an empty sky, make one thing, and build outwards
from it. Everything you make is a ring: a melody, a set of chords, a beat, a sound, a section and the core
where the whole song comes together. Come closer to one and it shows more of itself, until you're writing in
it with everything it's wired to gathered round.

![A section in Aster. Its chords, melody, bass and beat are bands in one ring, each wired to a ring of its own, and the four keys round it say what comes next.](guide/pictures/section.webp)

It's one of the [Cadence](https://github.com/cadencefm) projects, which are instruments for composing music
and sound. Aster is new and still changing, so anything here may be different next time you look.

## Start it

You need [Deno](https://deno.com). There's nothing to install or build.

```bash
deno task dev
```

Then open <http://localhost:8010>.

## Write something

[The guide](guide/start.md) starts from an empty sky and ends with a song that changes the second time round.
Then it goes through [writing](guide/write.md), [building a song](guide/song.md),
[shaping sounds](guide/sound.md), [mixing](guide/mix.md), [finding your way around](guide/around.md) and
[keeping what you make](guide/keep.md).

If you'd rather just try it, press **W** for a melody, press anywhere in the ring to add notes, and press
**Space** to hear them go round. The four keys always say what comes next, and ⌘Z or Ctrl+Z takes back
anything.

## Work on it

[How Aster works](ARCHITECTURE.md) is the way in to the code, and [contributing](CONTRIBUTING.md) says how to
try, check and send a change.

## License

[MIT](LICENSE)
