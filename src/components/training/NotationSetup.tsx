"use client";

import {
  notationDefaults, notationPreferences, notationRecovery, restoreNotationRun, startNotationRun,
} from "@/lib/training/notation/trainer";
import { levels, type DifficultyChoice } from "@/lib/training/notation/moves";
import { NotationSession } from "./NotationSession";
import { Options, PracticeSetup } from "./PracticeSetup";
import styles from "./Training.module.css";

export function NotationSetup() {
  return (
    <PracticeSetup mode="notation" defaults={notationDefaults} preferences={notationPreferences}
      recovery={notationRecovery} restore={restoreNotationRun} startRun={startNotationRun}
      Session={NotationSession} extra={(config, update) => <>
        <Options label="Exercise" items={["readExecute", "observeWrite"] as const}
          value={config.direction ?? "readExecute"} change={direction => update({ direction })}
          format={value => value === "observeWrite" ? "Observe & Write" : "Read & Execute"} />
        <p>{config.direction === "observeWrite"
          ? "Watch the move, then enter its standard algebraic notation (SAN). Include captures, checks and checkmates."
          : "Read the move in standard algebraic notation (SAN) and play it on the board."}</p>
        <label className={styles.labels}>Difficulty
          <select value={config.difficulty} onChange={event => update({ difficulty: event.target.value as DifficultyChoice })}>
            {[...levels, "mixed"].map(level => <option key={level} value={level}>{level[0].toUpperCase() + level.slice(1)}</option>)}
          </select>
        </label>
        {config.direction === "observeWrite" ? <label className={styles.labels}>Notation keyboard
          <input type="checkbox" checked={config.keyboard ?? true} onChange={e => update({ keyboard: e.target.checked })} />
        </label> : <label className={styles.labels}>Legal move indicators
          <input type="checkbox" checked={config.indicators} onChange={e => update({ indicators: e.target.checked })} />
        </label>}
        <label className={styles.labels}>Notation explanations
          <input type="checkbox" checked={config.explanations} onChange={e => update({ explanations: e.target.checked })} />
        </label>
      </>}>
      <h1>Algebraic Notation</h1>
    </PracticeSetup>
  );
}
