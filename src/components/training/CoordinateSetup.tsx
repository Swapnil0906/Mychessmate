"use client";

import { coordinatePreferences, coordinateRecovery } from "@/lib/storage";
import { defaultConfig } from "@/lib/training/coordinate";
import { restoreCoordinateRun, startCoordinateRun } from "@/lib/training/coordinateRun";
import { CoordinateSession } from "./CoordinateSession";
import { PracticeSetup } from "./PracticeSetup";

export function CoordinateSetup() {
  return (
    <PracticeSetup mode="coordinate" defaults={defaultConfig} preferences={coordinatePreferences}
      recovery={coordinateRecovery} restore={restoreCoordinateRun} startRun={startCoordinateRun}
      Session={CoordinateSession}>
      <h1>Coordinate Recognition</h1>
      <p>Find the named square and tap it on the board.</p>
    </PracticeSetup>
  );
}
