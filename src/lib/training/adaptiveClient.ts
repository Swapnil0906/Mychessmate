import type { TrainingStorage } from "../storage.ts";
import { trainingStorage } from "./indexedDb.ts";
import { reconstruct, type AdaptiveState } from "./adaptive.ts";
import type { Projection, ProjectionRequest } from "./masteryProjection.ts";

export async function loadAdaptive(store: TrainingStorage, id: string): Promise<AdaptiveState> {
  if (!store.readAttemptHistory) throw new Error("Training history unavailable");
  if (store !== trainingStorage || typeof window === "undefined") {
    return reconstruct(await store.readAttemptHistory(), id);
  }
  return requestWorker(id);
}

export function loadProjection(request: ProjectionRequest, signal: AbortSignal): Promise<Projection> {
  return requestWorker(request, signal);
}

async function requestWorker<T>(request: string | ProjectionRequest, signal?: AbortSignal): Promise<T> {
  signal?.throwIfAborted();
  const worker = new Worker(new URL("./adaptive.worker.ts", import.meta.url), { type: "module" });
  let cancel: (() => void) | undefined;
  try {
    return await new Promise<T>((resolve, reject) => {
      const fail = () => reject(new Error("Could not reconstruct training history"));
      cancel = () => reject(signal?.reason);
      signal?.addEventListener("abort", cancel, { once: true });
      worker.onerror = worker.onmessageerror = fail;
      worker.onmessage = ({ data }) => {
        if (data && !signal?.aborted) resolve(data);
        else fail();
      };
      worker.postMessage(request);
    });
  } finally {
    if (cancel) signal?.removeEventListener("abort", cancel);
    worker.terminate();
  }
}
