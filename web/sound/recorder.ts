// Records a song on a thread of its own, so you can carry on while it works.
import { whyOf } from "../why.ts";
import { record, type Recorded, type ToRecord } from "./recording.ts";

/** How it's going, or why it can't go on. */
export type News = Recorded | { readonly wrong: string };

declare const self: {
  onmessage: (event: MessageEvent<ToRecord>) => void;
  postMessage(news: News): void;
};

self.onmessage = ({ data }) => {
  try {
    for (const news of record(data)) self.postMessage(news);
  } catch (error) {
    self.postMessage({ wrong: whyOf(error) });
  }
};
