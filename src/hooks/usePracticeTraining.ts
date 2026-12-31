"use client";

import { useEffect, useLayoutEffect, useState, useSyncExternalStore } from "react";
import type { CoordinateRun } from "@/lib/training/coordinateRun";
import type { NotationRun } from "@/lib/training/notation/trainer";

export function usePracticeTraining(run: CoordinateRun | NotationRun) {
  const revision = useSyncExternalStore(run.subscribe, run.snapshot, run.snapshot);
  const [seconds, setSeconds] = useState(() => Math.ceil(run.remaining() / 1000));
  const question = run.question;

  useEffect(() => {
    const visibility = () => {
      if (document.hidden) run.pause();
      else run.resume();
      setSeconds(Math.ceil(run.remaining() / 1000));
    };
    document.addEventListener("visibilitychange", visibility);
    window.addEventListener("pagehide", run.pause);
    window.addEventListener("pageshow", visibility);
    window.addEventListener("focus", visibility);
    visibility();
    return () => {
      document.removeEventListener("visibilitychange", visibility);
      window.removeEventListener("pagehide", run.pause);
      window.removeEventListener("pageshow", visibility);
      window.removeEventListener("focus", visibility);
      run.pause();
    };
  }, [run]);

  useLayoutEffect(() => {
    if (question && run.question === question && !document.hidden) run.readyCurrent();
  }, [run, question]);

  useEffect(() => {
    if (run.phase !== "active" && run.phase !== "feedback" && run.phase !== "paused") return;
    const prepare = run.phase === "feedback" ? setTimeout(() => run.prepare(), 32) : undefined;
    let timer: ReturnType<typeof setTimeout>;
    function schedule() {
      const delay = run.nextDelay();
      if (!Number.isFinite(delay)) return;
      timer = setTimeout(() => {
        if (document.hidden) run.pause();
        run.tick();
        if (run.config.format === "timed") {
          setSeconds(Math.ceil(run.remaining() / 1000));
        }
        if (run.snapshot() === revision) schedule();
      }, document.hidden ? delay : Math.min(delay, 100));
    }
    schedule();
    return () => { clearTimeout(timer); clearTimeout(prepare); };
  }, [run, revision]);

  return seconds;
}
