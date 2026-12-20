import React, { useEffect, useRef, useState } from 'react';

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
  onClockTickEvent: (action: 'burn_reserve' | 'enter_blitz' | 'blitz_timeout') => void;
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
  const initialStep = activeReserveSeconds > 0 ? stepSeconds : blitzSeconds;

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
    stepRef.current = activeReserveRef.current > 0 ? stepSeconds : blitzSeconds;
  }, [clockTurnKey, stepSeconds, blitzSeconds]);

  useEffect(() => {
    if (!enabled || !active || stepSeconds <= 0) return;

    const timer = setInterval(() => {
      if (prevTurnKeyRef.current !== clockTurnKey) {
        prevTurnKeyRef.current = clockTurnKey;
        stepRef.current = activeReserveRef.current > 0 ? stepSeconds : blitzSeconds;
      }

      if (stepRef.current > 1) {
        const next = stepRef.current - 1;
        stepRef.current = next;
        setTickState({ turnKey: clockTurnKey, stepLeft: next });
        return;
      }

      const curReserve = activeReserveRef.current;

      // Case A: Step clock hit 0 while Reserve > 0 -> transition smoothly to Reserve countdown
      if (stepRef.current === 1 && curReserve > 0) {
        stepRef.current = 0;
        setTickState({ turnKey: clockTurnKey, stepLeft: 0 });
        return;
      }

      // Case B: Already burning Reserve Time
      if (curReserve > 1) {
        onTickEventRef.current('burn_reserve');
        return;
      }

      // Case C: Reserve exhausted -> enter 10s Blitz countdown
      if (curReserve === 1) {
        stepRef.current = blitzSeconds;
        setTickState({ turnKey: clockTurnKey, stepLeft: blitzSeconds });
        onTickEventRef.current('enter_blitz');
        return;
      }

      // Case D: Reserve is 0 and Blitz hit 0 -> auto-pass current operative
      stepRef.current = blitzSeconds;
      setTickState({ turnKey: clockTurnKey, stepLeft: blitzSeconds });
      onTickEventRef.current('blitz_timeout');
    }, 1000);

    return () => clearInterval(timer);
  }, [enabled, active, stepSeconds, blitzSeconds, clockTurnKey]);

  if (!enabled || stepSeconds <= 0) {
    return null;
  }

  const displayedStepLeft =
    tickState.turnKey === clockTurnKey ? tickState.stepLeft : initialStep;
  const isBlitz = activeReserveSeconds <= 0;
  const isBurningReserve = activeReserveSeconds > 0 && displayedStepLeft === 0;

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
      title="三段式竞技棋钟：单步时间耗尽后自动扣减备用时间；一旦备用时间归零，后续每一步强制进入 10 秒快棋倒计时！"
    >
      {isBlitz
        ? `⚡ 快棋读秒 ${displayedStepLeft}s (备用耗尽!)`
        : isBurningReserve
        ? `⏳ 消耗备用时 ${formatClockMmSs(activeReserveSeconds)}`
        : `⏱️ 步时 ${formatClockMmSs(displayedStepLeft)} · 🔋备 ${formatClockMmSs(
            activeReserveSeconds
          )}`}
    </span>
  );
});
