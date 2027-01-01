# Working on Aster

Two questions settle most things here.

**Can someone make the music in their head without stopping to think about Aster?**

**If a good programmer opened this folder knowing none of our conversations, would the easiest way to make the
next change also be the right one?**

Read [how Aster works](ARCHITECTURE.md) before you change anything, and [contributing](CONTRIBUTING.md) for
how we work. [Material and sound](docs/material-and-sound.md) has our notes on changing material and designing
sounds in this sky. Read it before adding either, and add what you learn.

## Before you write anything

- Start from something a musician wants to do. Say what they should see and hear before you choose how.
- Find what already decides it. Where a ring sits, what a key offers and when a note plays are each worked out
  in one place. Change that place, and don't work it out again beside it. If you have to get round it, it's
  the wrong shape, so fix that first.
- Find who remembers it. Where you are, what's playing and what you're holding each need one owner that
  everything else asks. When two places each remember half, they come to disagree.
- If you've been given one piece of something bigger, look a step either side of it: what calls this, and what
  will the musician notice?

## While you work

- When something is easy to get wrong, change it so the mistake can't be made. A type that won't compile is
  best, then a test of something a person would notice. A test that searches our source for words only teaches
  people to use other words.
- When something works for one kind of thing, ask about every other kind it could be. The ones you missed
  don't fail. They just do nothing.
- Test with real hands. People press a little off, too early, and change their minds. A test that presses
  exactly on the spot can pass while half of what they write goes missing. So can one that only tries the
  length of note and size of ring you had in mind.
- When you split one thing into several, or share one between several, ask what else it was carrying. An
  effect remembers what it has heard, so each copy of one starts from nothing.
- See a new test fail before you trust it, and read why it failed. Break what it guards, watch it fail, then
  put it back. A mistake in the test looks just like the one you're hunting until you read it. If you break
  something and nobody would notice, ask whether you need it before you write a test for it.
- When a test has to wait, have it ask Aster. The view knows when it's at rest, and the engine knows what's
  sounding. A test that guesses passes here and fails on a slower computer.
- Music doesn't wait for a good moment. Make your change just as a note starts, as the song comes round and as
  it ends, because that's where things go missing. Trying it somewhere in the middle proves very little.
- Ask what the computer running a test doesn't have that somebody's would: a mouse, our letters, more than two
  cores. Without our letters words come out wider, so give a line the room it may need.
- Measure before you pick a limit, somewhere as slow as it has to work. A guess that's fine on your computer
  can fail on someone else's.
- Git is for history. Name code and tests for what they do in Aster, not for the fix, step, issue or review
  they came from. Comments describe how things are now, not what they used to be or why they changed.
- When a check fails, work out whether the code or the check is wrong, and fix that one. Never change code
  only to get past a check.
- Aster is young, so replace what's wrong instead of keeping an old way working beside it.
- Fix what's bad in the code you're changing, in a commit of its own. If it's bigger than your change, say so
  instead of working round it.
- Judge a change by the code it leaves behind, not by how little it touches. If you pick a name or a path to
  keep clear of something already there, that's what needs fixing.
- Only commit music and sounds that we made or can license. Keep anything else you test with out of the
  repository, and out of screenshots.

## Before you call it done

- Run `deno task check`, and `deno task browser` when you change the page, the sound or the build.
- Try it in the browser while a song plays, at a small size too. Then try undoing it.
- Browsers disagree most about drawing, sound and touch. If you changed how one of those works, look at it in
  Safari as well, because the checks only open Chrome.
- Ask what a musician would. Does what I see match what I hear? If I closed this song and opened it again,
  would it sound the same? Can I get back to where I was?
- Have someone who didn't write it read all of it once, and try to break it. They pick the change someone is
  likely to make next, take the most tempting wrong turn, and see whether anything stops them. They also ask
  what was changed only to satisfy a check.
- A problem they report says how to make it happen. Make it happen yourself before you fix it or write it
  down, because it may have changed since they looked. Try the same thing again after.
- What you found and didn't fix goes in an [issue](CONTRIBUTING.md#find-something-to-do), so nobody has to
  find it twice.
- Say what you checked and what you couldn't. A test can show that a sound stayed the same, but only listening
  says whether it's any good.

## Changing this page

Add a line when it would have stopped a mistake somebody made, and the code can't stop it by itself. Take the
line out once the code can.
