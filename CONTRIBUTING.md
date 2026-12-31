# Contributing to Aster

## Start it

You need [Deno](https://deno.com) 2.9. There's nothing to install or build.

```bash
deno task dev
```

Then open <http://localhost:8010>, and reload the page after a change.

## Find something to do

[Issues](https://github.com/cadencefm/aster/issues) are what we know about and haven't done, and
[milestones](https://github.com/cadencefm/aster/milestones) say what each release should let someone do. An
issue marked "design" needs talking through before anyone builds it.

Each issue is one thing you could check when it's done. It says what someone runs into, how to make that
happen and where to start looking. Before you add one, make it happen on the newest version, and see whether
it's already there.

## Make a change

Start from something you wanted to do in a song and couldn't, or that took you out of the music. Say what
should happen first. Then find where it belongs in [how Aster works](ARCHITECTURE.md), which also has the
rules we hold on to.

Try it the way a musician would:

- while the song plays, and while it's stopped
- in a new song with one or two things in it, before a big one
- with a pointer and the four keys together
- in a small window
- pushed as far as it goes, then put back or undone

## Check it

| Run                 | To check                                               |
| ------------------- | ------------------------------------------------------ |
| `deno task check`   | Formatting, lint, types and tests                      |
| `deno task browser` | The built site, by writing and playing music in Chrome |

The second needs Chrome. If it isn't in the usual place, set `CHROME` to where it is. It runs out of sight,
without sound, and with a profile of its own.

GitHub runs both on every pull request.

Test what someone would notice, through the same functions the rest of Aster uses. When a change is meant to
leave the sound alone, compare it with a recording from before. When it's meant to sound better, say what you
were listening for.

## Send it

Open a pull request against `main`. Its title is a sentence about what's different now, because it becomes the
commit. Keep separate changes in separate pull requests.

Once a branch is on GitHub, add to it and never rewrite it. If it was built on another branch that's now
merged, merge `main` into it.

## Music and sounds

Everything in this repository has to be ours to share under the [MIT license](LICENSE). Don't add songs,
recordings, samples or patterns that came from somewhere else, even retyped by hand.

## Write for musicians

Say what you can make first, then how, then how it works if knowing that gives you more to play with. Use the
words on the screen. Try your own steps from an empty sky before you send them.
