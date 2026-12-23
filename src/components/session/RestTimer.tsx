"use client";

import { useEffect, useRef, useState } from "react";
import { getRestStatus, REST_STEP_SECONDS } from "@/lib/rest-timer";
import { formatSessionTimer } from "@/lib/session-timer";

interface CountdownProps {
  startedAt: number;
  targetSeconds: number;
  controlsOpen: boolean;
  onToggleControls: () => void;
}

/** Time left to rest, shown beside the session clock. Tapping it opens `RestControls`. */
export function RestCountdown({ startedAt, targetSeconds, controlsOpen, onToggleControls }: CountdownProps) {
  const [now, setNow] = useState(() => Date.now());
  const wasResting = useRef(false);

  useEffect(() => {
    const interval = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(interval);
  }, []);

  // `now` can lag a fresh set by up to a second, which getRestStatus treats as no time passed.
  const status = getRestStatus(startedAt, targetSeconds, now);
  const done = status?.done ?? false;

  useEffect(() => {
    // Only when the countdown ends in front of the user, not when reopening an old one.
    if (done && wasResting.current) navigator.vibrate?.(200);
    wasResting.current = !done;
  }, [done]);

  if (!status) return null;

  const timeLeft = formatSessionTimer(status.remainingSeconds);
  return (
    <>
      <button
        type="button"
        onClick={onToggleControls}
        aria-expanded={controlsOpen}
        aria-label={done ? "Rest over. Rest options" : `Rest, ${timeLeft} left. Rest options`}
        // The negative margin keeps a full-size tap target without making the header taller.
        className="-my-3 inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap px-1"
      >
        {done ? (
          <span className="font-medium text-good">Rest over</span>
        ) : (
          <>
            <span>Rest</span>
            <span className="figure text-base text-accent">{timeLeft}</span>
          </>
        )}
      </button>
      <span role="status" className="sr-only">{done ? "Rest over" : ""}</span>
    </>
  );
}

export function RestControls({ targetSeconds, onChangeTarget, onSkip }: {
  targetSeconds: number;
  onChangeTarget: (seconds: number) => void;
  onSkip: () => void;
}) {
  return (
    <div role="group" aria-label="Rest options" className="flex items-center gap-2 border-b border-line px-4 py-2.5">
      <span className="flex-1 whitespace-nowrap text-sm text-soft">
        Rest for <span className="figure text-base text-white">{formatSessionTimer(targetSeconds)}</span>
      </span>
      <button type="button" onClick={() => onChangeTarget(targetSeconds - REST_STEP_SECONDS)} aria-label={`${REST_STEP_SECONDS} seconds less rest`} className="btn btn-sm">
        −{REST_STEP_SECONDS}s
      </button>
      <button type="button" onClick={() => onChangeTarget(targetSeconds + REST_STEP_SECONDS)} aria-label={`${REST_STEP_SECONDS} seconds more rest`} className="btn btn-sm">
        +{REST_STEP_SECONDS}s
      </button>
      <button type="button" onClick={onSkip} className="btn btn-sm">
        Skip
      </button>
    </div>
  );
}
