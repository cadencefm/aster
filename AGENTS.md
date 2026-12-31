# Working on Aster

Read [how Aster works](ARCHITECTURE.md) before you change anything, and [contributing](CONTRIBUTING.md) for
how we work. [Material and sound](docs/material-and-sound.md) has our notes on changing material and designing
sounds in this sky. Read it before adding either, and add what you learn.

- Start from something a musician wants to do. Say what they should see and hear before you choose how.
- Run `deno task check` before you commit, and `deno task browser` when you change the page, the sound or the
  build.
- Try what you changed in the browser while a song plays, at a small size too. Then try undoing it.
- When a check fails, work out whether the code or the check is wrong, and fix that one. Never change code
  only to get past a check.
- Aster hasn't been released, so replace what's wrong instead of keeping an old way working beside it.
- Code and comments describe how things are now. What they used to be is in Git.
- Only commit music and sounds that we made or can license. Keep anything else you test with out of the
  repository, and out of screenshots.
- Say what you checked and what you couldn't. A test can show that a sound stayed the same, but only listening
  says whether it's any good.
