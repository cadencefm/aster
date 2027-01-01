// Keyboards you've plugged in, without a browser to plug them into.
import assert from "node:assert/strict";
import { Pocket, Shelf } from "../web/desk/shelf.ts";
import { heard, listened, Midi } from "../web/page/midi.ts";
import { firstLight } from "../web/song/example.ts";
import { TestDesk } from "./desk.ts";

interface Input {
  readonly id: string;
  readonly name: string;
  state: "connected" | "disconnected";
  onmidimessage: ((event: { data: Uint8Array }) => void) | null;
}
/** What a browser has to do with keyboards: whether it lets you, and what's plugged in. */
const browser = {
  /** What it says when you ask it, and what it says it would say. */
  lets: true,
  would: "prompt",
  asked: 0,
  midi: { inputs: new Map<string, Input>(), onstatechange: null as null | (() => void) },
  page: { hidden: false },
};
Object.defineProperties(navigator, {
  requestMIDIAccess: {
    value: () => {
      browser.asked++;
      return browser.lets ? Promise.resolve(browser.midi) : Promise.reject(new Error("No."));
    },
  },
  permissions: { value: { query: () => Promise.resolve({ state: browser.would }) } },
});
Object.assign(globalThis, { document: browser.page });
const turn = () => new Promise((done) => setTimeout(done));

/** A desk with these keyboards plugged in, and what you'd do with them. */
async function plugged(...names: string[]) {
  browser.midi.inputs.clear();
  const desk = new TestDesk(firstLight()), { inputs } = browser.midi;
  const plug = (name: string, id = `${name} ${inputs.size}`) => {
    inputs.set(id, { id, name, state: "connected", onmidimessage: null });
    browser.midi.onstatechange?.();
    return (...data: number[]) => inputs.get(id)!.onmidimessage?.({ data: Uint8Array.from(data) });
  };
  const says = names.map((name) => plug(name));
  const midi = new Midi(desk.piano, new Shelf(new Pocket(), new Pocket()), () => {});
  await turn();
  return { midi, says, plug, down: () => [...desk.piano.down] };
}

Deno.test("what a keyboard says is about a key or a pedal, or nothing to do with playing", () => {
  const all: [number[], ReturnType<typeof heard>][] = [
    [[0x90, 60, 127], { did: "press", channel: 0, key: 60, force: 1 }],
    [[0x99, 36, 1], { did: "press", channel: 9, key: 36, force: 1 / 127 }],
    [[0x90, 60, 0], { did: "release", channel: 0, key: 60 }],
    [[0x83, 60, 64], { did: "release", channel: 3, key: 60 }],
    [[0xb0, 64, 64], { did: "pedal", channel: 0, down: true }],
    [[0xb0, 64, 63], { did: "pedal", channel: 0, down: false }],
    [[0xb2, 123, 0], { did: "lift", channel: 2 }],
    [[0xb0, 120, 0], { did: "stop", channel: 0 }],
    [[0xb0, 1, 90], null],
    [[0xe0, 0, 64], null],
    [[0xf8], null],
    [[0xfe], null],
    [[], null],
  ];
  for (const [message, wanted] of all) assert.deepEqual(heard(message), wanted, String(message));
});

Deno.test("a keyboard with several ports is heard on the one for its keys, until you say otherwise", () => {
  const on = (names: string[], chosen = {}) =>
    listened(names.map((name) => ({ id: name, name })), chosen).filter((each) => each.on)
      .map(({ name }) => name);
  const mini = ["Minilab3 MIDI", "Minilab3 DIN THRU", "Minilab3 MCU/HUI", "Minilab3 ALV"];
  assert.deepEqual(on([...mini, "Digital Piano"]), ["Minilab3 MIDI", "Digital Piano"]);
  assert.deepEqual(on(["Interface DIN 1"]), ["Interface DIN 1"], "it's all there is");
  const windows = [mini[0]!, ...mini.slice(1).map((_, i) => `MIDIIN${i + 2} (${mini[0]})`)];
  assert.deepEqual(on(windows), [windows[0]], "however Windows says it");
  assert.deepEqual(on(windows.slice(1, 2)), windows.slice(1, 2));
  assert.deepEqual(on(["LOUD KEYS MIDI", "Loud Keys DAW"]), ["LOUD KEYS MIDI"]);
  const [keys, thru] = mini as [string, string];
  assert.deepEqual(on(mini, { [keys]: false, [thru]: true }), [thru]);
});

Deno.test("keys, the pedal and a keyboard that says they've all come up do what they would on a piano", async () => {
  const { midi, says: [keys, other], down } = await plugged("Keys", "Other");
  await midi.connect();
  keys!(0x90, 60, 90);
  other!(0x90, 62, 90);
  keys!(0xb0, 64, 127);
  keys!(0x90, 64, 90);
  keys!(0x80, 64, 0);
  keys!(0xb0, 123, 0);
  assert.deepEqual(down(), [60, 62, 64], "the pedal is down");
  keys!(0xb0, 64, 0);
  assert.deepEqual(down(), [62]);
  keys!(0xb0, 64, 127);
  keys!(0x90, 60, 90);
  keys!(0xb0, 120, 0);
  assert.deepEqual(down(), [62], "nothing should sound, whatever holds it");
});

Deno.test("a tab you can't see doesn't play, but hears your keys come up", async () => {
  const { midi, says: [keys], down } = await plugged("Keys");
  await midi.connect();
  keys!(0x90, 60, 90);
  browser.page.hidden = true;
  keys!(0x90, 62, 90);
  assert.deepEqual(down(), [60]);
  keys!(0x80, 60, 0);
  assert.deepEqual(down(), []);
  browser.page.hidden = false;
});

Deno.test("a port nobody listens to any more lets go of its keys, whatever turned it off", async () => {
  const { midi, says: [din, one, two], plug, down } = await plugged("Interface DIN", "Keys", "Keys");
  await midi.connect();
  din!(0x90, 60, 90);
  one!(0x90, 62, 90);
  two!(0x90, 64, 90);
  assert.deepEqual(down(), [60, 62, 64]);
  plug("Interface MIDI");
  assert.deepEqual(down(), [62, 64], "the interface has one for its keys now");
  midi.turn(midi.ports.find(({ name }) => name === "Keys")!);
  assert.deepEqual(down(), [], "both are called that");
  one!(0x90, 62, 90);
  assert.deepEqual(down(), []);
});

Deno.test("if you've let Aster hear your keyboards before it does so by itself, and if you said no it can ask again", async () => {
  browser.asked = 0;
  const first = await plugged("Keys");
  assert.deepEqual([first.midi.state, browser.asked], ["off", 0]);
  browser.lets = false;
  assert.equal(await first.midi.connect(), false);
  assert.equal(first.midi.state, "off");
  browser.lets = true;
  assert.equal(await first.midi.connect(), true);
  assert.equal(first.midi.state, "on");
  browser.would = "granted";
  const next = await plugged("Keys");
  assert.equal(next.midi.state, "on");
  next.says[0]!(0x90, 60, 90);
  assert.deepEqual(next.down(), [60]);
  browser.would = "prompt";
});
