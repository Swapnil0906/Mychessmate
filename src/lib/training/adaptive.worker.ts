import { trainingStorage } from "./indexedDb.ts";
import { reconstruct } from "./adaptive.ts";

self.onmessage = async ({ data }: MessageEvent<string>) => {
  try {
    const rows = await trainingStorage.readAttemptHistory!();
    self.postMessage(reconstruct(rows, data));
  } catch {
    self.postMessage(null);
  }
};
