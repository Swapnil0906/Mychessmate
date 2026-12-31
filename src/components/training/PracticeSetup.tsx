"use client";

import { useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { Icon } from "@/components/ui/Icon";
import { trainingStorage, type TrainingSession, type TrainingMode } from "@/lib/storage";
import {
  counts, durations, formats, formatTime, parseCount, parseDuration, timeParts,
  strategies, strategyNames, type CoordinateConfig,
} from "@/lib/training/coordinate";
import styles from "./Training.module.css";

const descriptions = {
  standard: "Random questions using the original practice pools.",
  adaptive: "Balance weaker skills, reviews, exploration and variety.",
  weaknessFocus: "Spend more time on skills with repeated mistakes.",
  scheduledReview: "Prioritize skills that are due for review.",
};

export function Options<T extends string | number>({ label, items, value, change, format = String }: {
  label: string; items: readonly T[]; value: T; change: (value: T) => void; format?: (value: T) => string;
}) {
  return (
    <fieldset>
      <legend>{label}</legend>
      <div className={styles.options} style={{ gridTemplateColumns: `repeat(${label === "Selection strategy" ? 2 : items.length}, minmax(0, 1fr))` }}>
        {items.map(item => (
          <label key={item}>
            <input className="sr-only" type="radio" name={label} checked={value === item}
              onChange={() => change(item)} />
            {format(item)}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

interface SetupProps<C extends CoordinateConfig, R extends { id: string; config: C; phase: string; end(): void }> {
  mode: TrainingMode;
  defaults: C;
  preferences: { load(): Promise<C>; save(settings: C): Promise<void> };
  recovery: { current(): Promise<string | null>; forget(id: string): Promise<void> };
  startRun(settings: C, store: typeof trainingStorage): Promise<R>;
  restore(session: TrainingSession, store: typeof trainingStorage): Promise<R | null>;
  Session: React.ComponentType<{ run: R; again(): void; change(): void; busy: boolean; error: string }>;
  children: ReactNode;
  extra?: (config: C, update: (changes: Partial<C>) => void) => ReactNode;
}

export function PracticeSetup<C extends CoordinateConfig, R extends { id: string; config: C; phase: string; end(): void }>({
  mode, defaults, preferences, recovery, startRun, restore, Session, children, extra,
}: SetupProps<C, R>) {
  const [config, setConfig] = useState(defaults);
  const [run, setRun] = useState<R>();
  const [open, setOpen] = useState<TrainingSession[]>([]);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState("");
  const [reload, setReload] = useState(0);
  const [custom, setCustom] = useState<string[]>();
  const [count, setCount] = useState<string>();

  // Next can retain the page in an Activity. Discard only its terminal UI when
  // it leaves the screen, never the live controller or any stored history.
  useEffect(() => () => {
    setRun(previous => previous?.phase === "completed" ? undefined : previous);
  }, []);

  useEffect(() => {
    if (run) return;
    let current = true;
    Promise.all([preferences.load(), trainingStorage.activeSessions(), recovery.current()])
    .then(async ([saved, sessions, activeId]) => {
      if (!current) return;
      setConfig(saved);
      setCustom(undefined);
      setCount(undefined);
      const matching = sessions.filter(s => s.mode === mode);
      setOpen(matching);
      const active = matching.find(s => s.id === activeId);
      if (active) {
        try {
          const restored = await restore(active, trainingStorage);
          if (!current) return;
          if (restored) {
            setConfig(restored.config);
            setRun(restored);
          } else setError("Recovery settings are missing. Saved attempts are still available.");
        } catch {
          if (current) setError("Could not recover this session. Saved records have been kept.");
        }
      } else if (activeId) await recovery.forget(activeId);
      if (!current) return;
      setBusy(false);
    }).catch(() => {
      if (current) setError("Could not load local training data. Check browser storage and retry.");
    });
    return () => { current = false; };
  }, [reload, run, preferences, recovery, restore, mode]);

  function update(changes: Partial<CoordinateConfig>) {
    const next = { ...config, ...changes };
    setConfig(next);
    setError("");
    preferences.save(next).catch(() => setError("Could not save practice settings."));
  }

  async function start(settings: C) {
    setBusy(true);
    setError("");
    try {
      await preferences.save(settings);
      const next = await startRun(settings, trainingStorage);
      setConfig(settings);
      setRun(next);
    } catch {
      setError(settings.strategy && settings.strategy !== "standard"
        ? "Could not prepare adaptive practice. Retry or choose Standard. Saved answers have been kept."
        : "Could not start practice. Check local storage and try again.");
    } finally {
      setBusy(false);
    }
  }

  async function recover(session: TrainingSession, close: boolean) {
    setBusy(true);
    setError("");
    try {
      const restored = await restore(session, trainingStorage);
      if (!restored) {
        if (!close) {
          setError("No recovery settings found. End this session to keep its saved answers.");
          return;
        }
        await trainingStorage.abandonSession(session.id, new Date().toISOString());
        await recovery.forget(session.id);
      } else {
        if (close) restored.end();
        setConfig(restored.config);
        setRun(restored);
      }
      setOpen(current => current.filter(s => s.id !== session.id));
    } catch {
      setError("Could not restore this session. Your saved records have been kept.");
    } finally {
      setBusy(false);
    }
  }

  const parts = custom ?? timeParts(config.seconds);
  const total = parseDuration(parts[0], parts[1], parts[2]);
  const quantity = count ?? String(config.questions);
  const invalid = (config.format === "timed" && config.customTime && total === null) ||
    (config.format === "fixed" && config.customCount && parseCount(quantity) === null);

  if (run) return (
    <Session key={run.id} run={run} again={() => start(run.config)} busy={busy}
      change={() => {
        setOpen(current => current.filter(s => s.id !== run.id));
        setRun(undefined);
        setError("");
      }} error={error} />
  );

  return (
    <section className={styles.panel}>
      <Link href="/train" className={styles.back}>‹ Training</Link>
      {children}
      {busy && !error && <p role="status">Preparing practice and checking saved progress…</p>}
      {error && <p role="alert">{error}</p>}
      {error && busy && <button className="action" onClick={() => { setError(""); setReload(n => n + 1); }}>Retry</button>}
      {open.map(s => (
        <div key={s.id} className={styles.recovery}>
          <h2>Unfinished practice</h2>
          <p>{s.attempts} saved · {s.orientation} · {new Date(s.startedAt).toLocaleString()}</p>
          <button disabled={busy} onClick={() => recover(s, false)}>Resume</button>
          <button disabled={busy} onClick={() => recover(s, true)}>End session</button>
        </div>
      ))}
      <fieldset className={styles.setup} disabled={busy}>
        {extra?.(config, update)}
        <Options label="Selection strategy" items={strategies} value={config.strategy ?? "standard"}
          change={strategy => update({ strategy })} format={key => strategyNames[key]} />
        <p>{descriptions[config.strategy ?? "standard"]}</p>
        <Options label="Practice format" items={["free", "timed", "fixed"] as const}
          value={config.format} change={format => update({ format })} format={id => formats[id]} />
        {config.format === "timed" && <>
          <Options label="Time limit" items={[...durations, "Custom"] as const}
            value={config.customTime ? "Custom" : config.seconds} change={v => {
              setCustom(undefined);
              update({ customTime: v === "Custom", seconds: typeof v === "number" ? v : config.seconds });
            }} format={v => typeof v === "number" ? v + " s" : v} />
          {config.customTime && <>
            <div className={styles.inputs}>
              {["Hours", "Minutes", "Seconds"].map((name, i) => (
                <label key={name}>{name}
                  <input type="text" inputMode="numeric" pattern="[0-9]+" value={parts[i]}
                    aria-invalid={total === null} aria-describedby="duration" onFocus={e => e.target.select()}
                    onChange={e => {
                      const next = [...parts];
                      next[i] = e.target.value;
                      setCustom(next);
                      const seconds = parseDuration(next[0], next[1], next[2]);
                      if (seconds !== null) update({ seconds });
                    }} />
                </label>
              ))}
            </div>
            <p id="duration" aria-live="polite">{total === null
              ? "Enter whole numbers from 00:10 to 04:00:00. Minutes and seconds must be 0–59."
              : "Total · " + formatTime(total)}</p>
          </>}
        </>}
        {config.format === "fixed" && <>
          <Options label="Questions" items={[...counts, "Custom"] as const}
            value={config.customCount ? "Custom" : config.questions} change={v => {
              setCount(undefined);
              update({ customCount: v === "Custom", questions: typeof v === "number" ? v : config.questions });
            }} />
          {config.customCount && <div className={styles.inputs}>
            <label>Question count (1–1,000)
              <input type="text" inputMode="numeric" pattern="[0-9]+" value={quantity}
                aria-invalid={invalid} onFocus={e => e.target.select()} onChange={e => {
                  setCount(e.target.value);
                  const questions = parseCount(e.target.value);
                  if (questions !== null) update({ questions });
                }} />
            </label>
            {invalid && <p role="alert">Enter a whole number from 1 to 1,000.</p>}
          </div>}
        </>}
        <Options label="Board orientation" items={["white", "black", "mixed"] as const}
          value={config.orientation} change={orientation => update({ orientation })}
          format={id => id[0].toUpperCase() + id.slice(1)} />
        <label className={styles.labels}>
          Show coordinates
          <input type="checkbox" checked={config.labels} onChange={e => update({ labels: e.target.checked })} />
        </label>
        <button className="action" disabled={invalid} onClick={() => start(config)}>Start training <Icon name="arrow" size={19} /></button>
      </fieldset>
    </section>
  );
}
