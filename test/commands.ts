// What tests say to the engine, in the words the page uses.
import type { Kits } from "../web/song/patch.ts";
import type { Plan } from "../web/song/plan.ts";
import type { Command, Ending } from "../web/sound/messages.ts";

export const follow = (plan: Plan, ending: Ending = "ring"): Command => ({ do: "follow", plan, ending });

/** Everything it takes to start playing something. */
export function begin(kits: Kits, plan: Plan, { from = 0, loop = true } = {}): Command[] {
  return [{ do: "tune", kits }, follow(plan), { do: "loop", loop }, { do: "play", from }];
}
