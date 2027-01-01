// A song gives everything an id of its own. A test that makes things up can give them any name instead.
import type { Id, PartId, VisitId } from "../web/song/model.ts";

export const thingId = (name: string) => name as Id;
export const partId = (name: string) => name as PartId;
export const visitId = (name: string) => name as VisitId;
