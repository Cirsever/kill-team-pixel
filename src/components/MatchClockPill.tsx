import React, { useEffect, useRef, useState } from 'react';
import {
  advanceChessClockOneSecond,
  createTurnClockState,
  type ChessClockEvent,
} from '../engine/chessClock';
import { sfx } from '../engine/sfx';

function formatClockMmSs(totalSeconds: number): string {
  const clean = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(clean / 60);
  const secs = clean % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export interface MatchClockPillProps {
  enabled: boolean;
  active: boolean;
  stepSeconds: number;
  blitzSeconds: number;
  activeReserveSeconds: number;
  clockTurnKey: string;
  onClockTickEvent: (action: Exclude<ChessClockEvent, 'none'>) => void;
}

export const MatchClockPill = React.memo(function MatchClockPill({
  enabled,
  active,
  stepSeconds,
  blitzSeconds,
  activeReserveSeconds,
  clockTurnKey,
  onClockTickEvent,
}: MatchClockPillProps) {
  const clockConfig = {
    enabled,
    stepSeconds,
    reserveSeconds: activeReserveSeconds,
    blitzSeconds,
  };
  const initialStep = createTurnClockState(clockConfig, activeReserveSeconds).stepLeft;

  const [tickState, setTickState] = useState<{ turnKey: string; stepLeft: number }>(() => ({
    turnKey: clockTurnKey,
    stepLeft: initialStep,
  }));

  const stepRef = useRef<number>(initialStep);
  const prevTurnKeyRef = useRef<string>(clockTurnKey);
  const activeReserveRef = useRef<number>(activeReserveSeconds);
  const onTickEventRef = useRef(onClockTickEvent);

  useEffect(() => {
    activeReserveRef.current = activeReserveSeconds;
  }, [activeReserveSeconds]);

  useEffect(() => {
    onTickEventRef.current = onClockTickEvent;
  }, [onClockTickEvent]);

  useEffect(() => {
    prevTurnKeyRef.current = clockTurnKey;
    stepRef.current = createTurnClockState(
      { enabled, stepSeconds, reserveSeconds: activeReserveRef.current, blitzSeconds },
      activeReserveRef.current
    ).stepLeft;
  }, [clockTurnKey, enabled, stepSeconds, blitzSeconds]);

  useEffect(() => {
    if (!enabled || !active || stepSeconds <= 0) return;

    const timer = globalThis.setInterval(() => {
      const cfg = {
        enabled,
        stepSeconds,
        reserveSeconds: activeReserveRef.current,
        blitzSeconds,
      };
      if (prevTurnKeyRef.current !== clockTurnKey) {
        prevTurnKeyRef.current = clockTurnKey;
        stepRef.current = createTurnClockState(cfg, activeReserveRef.current).stepLeft;
      }

      const curReserve = activeReserveRef.current;
      const currentState = {
        stepLeft: stepRef.current,
        reserveLeft: curReserve,
        phase:
          curReserve <= 0
            ? ('blitz' as const)
            : stepRef.current === 0
            ? ('reserve' as const)
            : ('step' as const),
      };
      const { next, event } = advanceChessClockOneSecond(currentState, cfg);
      if (
        event !== 'blitz_timeout' &&
        next.stepLeft !== stepRef.current &&
        ((next.phase === 'blitz' && next.stepLeft > 0 && next.stepLeft <= 10) ||
          (next.phase === 'step' && next.stepLeft > 0 && next.stepLeft <= 5))
      ) {
        sfx.playClockWarningTick(next.stepLeft <= 3);
      }
      if (next.stepLeft !== stepRef.current) {
        stepRef.current = next.stepLeft;
        setTickState({ turnKey: clockTurnKey, stepLeft: next.stepLeft });
      }
      if (event !== 'none') {
        onTickEventRef.current(event);
      }
    }, 1000);

    return () => globalThis.clearInterval(timer);
  }, [enabled, active, stepSeconds, blitzSeconds, clockTurnKey]);

  if (!enabled || stepSeconds <= 0) {
    return null;
  }

  const displayedStepLeft =
    tickState.turnKey === clockTurnKey ? tickState.stepLeft : initialStep;
  const isBlitz = activeReserveSeconds <= 0;
  const isBurningReserve = activeReserveSeconds > 0 && displayedStepLeft === 0;
  const stepText = formatClockMmSs(displayedStepLeft);
  const reserveText = formatClockMmSs(activeReserveSeconds);
  const tooltip = isBlitz
    ? `快棋读秒 ${displayedStepLeft}s（备用时间已耗尽）· 三段式竞技棋钟：每步限时 ${blitzSeconds}s`
    : isBurningReserve
    ? `消耗备用时 ${reserveText}（本步 ${stepSeconds}s 已耗尽）· 备用归零后进入 ${blitzSeconds}s 快棋读秒`
    : `步时 ${stepText} · 备用时 ${reserveText}（单步耗尽后自动扣减备用时；备用归零后强制 ${blitzSeconds}s 快棋读秒）`;

  return (
    <span
      className={`byoyomi-clock-pill ${
        isBlitz
          ? 'urgent blitz-mode'
          : isBurningReserve
          ? 'reserve-burning'
          : displayedStepLeft <= 12
          ? 'urgent'
          : ''
      }`}
      title={tooltip}
    >
      {isBlitz ? (
        `🔥${displayedStepLeft}s`
      ) : isBurningReserve ? (
        `⏳${reserveText}`
      ) : (
        <>
          {`⏱${stepText}`}
          <span className="clock-reserve-desktop">{` · 备${reserveText}`}</span>
        </>
      )}
    </span>
  );
});
