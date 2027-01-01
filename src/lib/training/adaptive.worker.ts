import { trainingStorage } from "./indexedDb.ts";
import { reconstruct } from "./adaptive.ts";
import { projectMastery, type ProjectionRequest } from "./masteryProjection.ts";

self.onmessage = async ({ data }: MessageEvent<string | ProjectionRequest>) => {
  try {
    if (typeof data !== "string") {
      self.postMessage(projectMastery(data));
      return;
    }
    const rows = await trainingStorage.readAttemptHistory!();
    self.postMessage(reconstruct(rows, data));
  } catch {
    self.postMessage(null);
  }
};
