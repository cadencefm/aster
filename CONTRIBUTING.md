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

A milestone holds what its release can't do without, and nothing else. Something new you've found goes in a
later one, unless it loses someone's work or their sound, or stops them doing what this release promises.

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
| `deno task guide`   | The guide, by following every link in it               |

The second needs Chrome. If it isn't in the usual place, set `CHROME` to where it is. It runs out of sight,
without sound, and with a profile of its own. The third needs [mdBook](https://rust-lang.github.io/mdBook/)
0.5, and only matters if you changed a page of writing.

If you changed how Aster looks, run `deno task pictures` and look at what it did to `guide/pictures/`. It
takes every picture in the guide again, by doing what the page beside it says, and stops if something has
another name now. It also draws the icon, from `tools/icon.ts`, and takes the picture a shared link shows.
Keep them only if you have the letters Aster asks for first, Avenir Next and Optima, which come with a Mac.
Anywhere else the words come out in others.

GitHub runs all of these on every pull request, and keeps none of the pictures.

Test what someone would notice, through the same functions the rest of Aster uses. When a change is meant to
leave the sound alone, compare it with a recording from before. When it's meant to sound better, say what you
were listening for.

## Send it

For now, only people we've given access can open pull requests here. If that isn't you, write an issue about
what you ran into or what you'd like, and we'll take it from there.

Open a pull request against `main`. Its title is a sentence about what's different now, because it becomes the
commit. Keep separate changes in separate pull requests.

Once a branch is on GitHub, add to it and never rewrite it. If it was built on another branch that's now
merged, merge `main` into it.

## Publish a release

The page and the guide change when there's a release, and at no other time.

1. Set `version` in `deno.json` to the new one, in a pull request like any other.
2. Once that's merged, run **Publish** from the repository's Actions on `main`. It goes through everything
   except putting the site up.
3. Make a release on `main` with a tag like `v0.1.0`. Say what someone can do now that they couldn't before.
   One you mark as a pre-release isn't put up until you take the mark off.

That runs every check, adds the built site to the release, puts it up, and then writes and plays music on the
published page. If that last part fails, people have a page that doesn't work. Run **Publish** again on `main`
and give it the release before, which puts that one back just as it was. Then find out why. The first release
has nothing before it, so take the page down in the repository's Pages settings until you've fixed it.

Leave old releases where they are. Someone may still have one open, and its sound comes from there.

## Music and sounds

Everything in this repository has to be ours to share under the [MIT license](LICENSE). Don't add songs,
recordings, samples or patterns that came from somewhere else, even retyped by hand.

## Write for musicians

Say what you can make first, then how, then how it works if knowing that gives you more to play with. Use the
words on the screen. Try your own steps from an empty sky before you send them.
