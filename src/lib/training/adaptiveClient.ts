import type { TrainingStorage } from "../storage.ts";
import { trainingStorage } from "./indexedDb.ts";
import { reconstruct, type AdaptiveState } from "./adaptive.ts";

export async function loadAdaptive(store: TrainingStorage, id: string): Promise<AdaptiveState> {
  if (!store.readAttemptHistory) throw new Error("Training history unavailable");
  if (store !== trainingStorage || typeof window === "undefined") {
    return reconstruct(await store.readAttemptHistory(), id);
  }
  const worker = new Worker(new URL("./adaptive.worker.ts", import.meta.url), { type: "module" });
  try {
    return await new Promise<AdaptiveState>((resolve, reject) => {
      const fail = () => reject(new Error("Could not reconstruct training history"));
      worker.onerror = worker.onmessageerror = fail;
      worker.onmessage = ({ data }) => data ? resolve(data) : fail();
      worker.postMessage(id);
    });
  } finally {
    worker.terminate();
  }
}
