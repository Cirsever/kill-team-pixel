import React, { useCallback, useEffect, useRef, useState } from 'react';
import { sfx } from '../../engine/sfx';

export interface SceneTransitionCurtainProps {
  active: boolean;
  mode?: 'enter_battle' | 'return_camp' | 'switch_scene';
  playerTeamName?: string;
  enemyTeamName?: string;
  killzoneName?: string;
  onMidpoint?: () => void;
  onComplete?: () => void;
}

type CurtainPhase = 'entering' | 'closing' | 'hold' | 'opening' | 'done';

const SLAM_START_MS = 16;
const CLOSE_MS = 160;
const HOLD_END_MS = 320;
const TOTAL_MS = 460;

interface ActiveCurtainProps {
  mode: 'enter_battle' | 'return_camp' | 'switch_scene';
  playerTeamName?: string;
  enemyTeamName?: string;
  killzoneName?: string;
  onMidpoint?: () => void;
  onComplete?: () => void;
}

const ActiveCurtain: React.FC<ActiveCurtainProps> = ({
  mode,
  playerTeamName,
  enemyTeamName,
  killzoneName,
  onMidpoint,
  onComplete,
}) => {
  const [phase, setPhase] = useState<CurtainPhase>('entering');
  const timersRef = useRef<Array<ReturnType<typeof globalThis.setTimeout>>>([]);
  const midpointFiredRef = useRef(false);
  const completeFiredRef = useRef(false);

  const onMidpointRef = useRef(onMidpoint);
  const onCompleteRef = useRef(onComplete);

  useEffect(() => {
    onMidpointRef.current = onMidpoint;
    onCompleteRef.current = onComplete;
  }, [onMidpoint, onComplete]);

  const clearAllTimers = useCallback(() => {
    for (const id of timersRef.current) {
      globalThis.clearTimeout(id);
    }
    timersRef.current = [];
  }, []);

  const fireMidpointOnce = useCallback(() => {
    if (midpointFiredRef.current) return;
    midpointFiredRef.current = true;
    onMidpointRef.current?.();
  }, []);

  const fireCompleteOnce = useCallback(() => {
    if (completeFiredRef.current) return;
    completeFiredRef.current = true;
    onCompleteRef.current?.();
  }, []);

  useEffect(() => {
    clearAllTimers();
    midpointFiredRef.current = false;
    completeFiredRef.current = false;

    // 1. Trigger slam-in transform on next tick so hardware-accelerated transition runs from off-screen
    const tSlam = globalThis.setTimeout(() => {
      setPhase('closing');
    }, SLAM_START_MS);

    // 2. Midpoint hold (160..320ms): swap underlying scene cleanly while shutters cover screen
    const tMid = globalThis.setTimeout(() => {
      setPhase('hold');
      fireMidpointOnce();
    }, CLOSE_MS);

    // 3. Retract shutters (320..460ms): immediately pointer-events: none so player can act
    const tOpen = globalThis.setTimeout(() => {
      setPhase('opening');
    }, HOLD_END_MS);

    // 4. Complete & unmount cleanly (460ms)
    const tDone = globalThis.setTimeout(() => {
      setPhase('done');
      fireCompleteOnce();
    }, TOTAL_MS);

    timersRef.current = [tSlam, tMid, tOpen, tDone];

    return () => {
      clearAllTimers();
    };
  }, [clearAllTimers, fireMidpointOnce, fireCompleteOnce]);

  const handleSkip = () => {
    if (phase === 'done' || phase === 'opening') return;
    clearAllTimers();
    sfx.playClick();
    fireMidpointOnce();
    setPhase('opening');
    const tFastDone = globalThis.setTimeout(() => {
      setPhase('done');
      fireCompleteOnce();
    }, 90);
    timersRef.current = [tFastDone];
  };

  if (phase === 'done') {
    return null;
  }

  const isClosed = phase === 'closing' || phase === 'hold';
  const showBanner = phase === 'hold' || phase === 'closing';
  const allowClick = phase === 'entering' || phase === 'closing' || phase === 'hold';

  const leftShutterTransform = isClosed
    ? 'translate3d(0%, 0, 0)'
    : 'translate3d(-108%, 0, 0)';
  const rightShutterTransform = isClosed
    ? 'translate3d(0%, 0, 0)'
    : 'translate3d(108%, 0, 0)';

  const transitionCss =
    phase === 'entering'
      ? 'none'
      : phase === 'closing'
      ? 'transform 145ms cubic-bezier(0.22, 1, 0.36, 1)'
      : 'transform 140ms cubic-bezier(0.4, 0, 0.2, 1)';

  const showVsBanner =
    mode === 'enter_battle' || Boolean(playerTeamName && enemyTeamName);

  return (
    <div
      className="scene-transition-curtain"
      role="presentation"
      onClick={allowClick ? handleSkip : undefined}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 2400,
        overflow: 'hidden',
        pointerEvents: allowClick ? 'auto' : 'none',
        cursor: allowClick ? 'pointer' : 'default',
        userSelect: 'none',
        WebkitUserSelect: 'none',
      }}
    >
      {/* Left Armored Diagonal Blast Shutter */}
      <div
        style={{
          position: 'absolute',
          top: 0,
          bottom: 0,
          left: 0,
          width: '58%',
          transform: leftShutterTransform,
          transition: transitionCss,
          willChange: 'transform',
          background:
            'linear-gradient(135deg, #0b111a 0%, #152233 65%, #1e334a 100%)',
          clipPath: 'polygon(0 0, 100% 0, 86% 100%, 0 100%)',
          borderRight: '3px solid rgba(56, 189, 248, 0.72)',
          boxShadow: '12px 0 32px rgba(0, 0, 0, 0.65)',
        }}
      >
        <div
          style={{
            position: 'absolute',
            inset: 0,
            backgroundImage:
              'repeating-linear-gradient(-45deg, rgba(255,255,255,0.03) 0 10px, transparent 10px 22px)',
          }}
        />
      </div>

      {/* Right Armored Diagonal Blast Shutter */}
      <div
        style={{
          position: 'absolute',
          top: 0,
          bottom: 0,
          right: 0,
          width: '58%',
          transform: rightShutterTransform,
          transition: transitionCss,
          willChange: 'transform',
          background:
            'linear-gradient(225deg, #160c10 0%, #2a141b 65%, #3d1b24 100%)',
          clipPath: 'polygon(14% 0, 100% 0, 100% 100%, 0 100%)',
          borderLeft: '3px solid rgba(248, 113, 113, 0.72)',
          boxShadow: '-12px 0 32px rgba(0, 0, 0, 0.65)',
        }}
      >
        <div
          style={{
            position: 'absolute',
            inset: 0,
            backgroundImage:
              'repeating-linear-gradient(45deg, rgba(255,255,255,0.03) 0 10px, transparent 10px 22px)',
          }}
        />
      </div>

      {/* Center Clash Seam & VS Emblem Flash */}
      <div
        style={{
          position: 'absolute',
          inset: 0,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          padding: '16px',
          opacity: showBanner ? 1 : 0,
          transform: showBanner ? 'scale(1)' : 'scale(1.08)',
          transition: 'opacity 120ms ease-out, transform 140ms ease-out',
          pointerEvents: 'none',
        }}
      >
        <div
          style={{
            background: 'rgba(10, 14, 22, 0.88)',
            border: '2px solid #f59e0b',
            borderRadius: '14px',
            padding: '12px 20px',
            boxShadow:
              '0 0 28px rgba(245, 158, 11, 0.35), 0 12px 28px rgba(0, 0, 0, 0.72)',
            textAlign: 'center',
            maxWidth: '92vw',
          }}
        >
          {showVsBanner ? (
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexWrap: 'wrap',
                gap: '8px',
                fontSize: 'clamp(14px, 3.6vw, 20px)',
                fontWeight: 900,
                letterSpacing: '0.03em',
                color: '#f8fafc',
              }}
            >
              <span style={{ color: '#7dd3fc' }}>
                🔵 {playerTeamName || '蓝方特战小队'}
              </span>
              <span style={{ color: '#fbbf24', fontSize: '1.08em' }}>
                ⚔️ VS ⚔️
              </span>
              <span style={{ color: '#fca5a5' }}>
                {enemyTeamName || '红方敌军小队'} 🔴
              </span>
            </div>
          ) : (
            <div
              style={{
                fontSize: 'clamp(15px, 3.8vw, 20px)',
                fontWeight: 900,
                color: '#fde68a',
                letterSpacing: '0.04em',
              }}
            >
              {mode === 'return_camp' ? '⛺ 返回战备营地' : '⚡ 战术战区切换'}
            </div>
          )}

          {killzoneName && (
            <div
              style={{
                marginTop: '6px',
                fontSize: '12px',
                fontWeight: 700,
                color: '#cbd5e1',
                letterSpacing: '0.04em',
              }}
            >
              📍 {killzoneName}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export const SceneTransitionCurtain: React.FC<SceneTransitionCurtainProps> = ({
  active,
  mode = 'enter_battle',
  playerTeamName,
  enemyTeamName,
  killzoneName,
  onMidpoint,
  onComplete,
}) => {
  if (!active) {
    return null;
  }

  return (
    <ActiveCurtain
      mode={mode}
      playerTeamName={playerTeamName}
      enemyTeamName={enemyTeamName}
      killzoneName={killzoneName}
      onMidpoint={onMidpoint}
      onComplete={onComplete}
    />
  );
};
