import React from 'react';

interface WingedSkullCrestProps {
  variant?: 'skull' | 'wargear' | 'dice';
  compact?: boolean;
}

export const WingedSkullCrest: React.FC<WingedSkullCrestProps> = ({
  variant = 'skull',
  compact = false,
}) => {
  const h = compact ? 22 : 26;
  const w = compact ? 92 : 108;
  return (
    <div className={`kt-winged-skull ${compact ? 'compact' : ''}`} aria-hidden="true">
      <svg
        width={w}
        height={h}
        viewBox="0 0 120 28"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
      >
        {/* Left Imperial Wing */}
        <path
          d="M46 14 L8 6 L15 11 L6 12 L18 16 L12 18 L25 20 L46 18 Z"
          fill="#d9b44a"
          stroke="#181b22"
          strokeWidth="2"
          strokeLinejoin="round"
        />
        <path
          d="M45 15 L17 10.5 M45 16.8 L22 15.5"
          stroke="#fff0b5"
          strokeWidth="1.2"
          strokeLinecap="round"
        />
        {/* Right Imperial Wing */}
        <path
          d="M74 14 L112 6 L105 11 L114 12 L102 16 L108 18 L95 20 L74 18 Z"
          fill="#d9b44a"
          stroke="#181b22"
          strokeWidth="2"
          strokeLinejoin="round"
        />
        <path
          d="M75 15 L103 10.5 M75 16.8 L98 15.5"
          stroke="#fff0b5"
          strokeWidth="1.2"
          strokeLinecap="round"
        />
        {/* Center Emblem */}
        {variant === 'dice' ? (
          <g>
            <rect
              x="51"
              y="5"
              width="18"
              height="18"
              rx="3.5"
              fill="#f4ebd2"
              stroke="#181b22"
              strokeWidth="2.2"
            />
            <circle cx="56" cy="10" r="1.7" fill="#9d2224" />
            <circle cx="64" cy="10" r="1.7" fill="#9d2224" />
            <circle cx="60" cy="14" r="1.7" fill="#181b22" />
            <circle cx="56" cy="18" r="1.7" fill="#9d2224" />
            <circle cx="64" cy="18" r="1.7" fill="#9d2224" />
          </g>
        ) : variant === 'wargear' ? (
          <g>
            <circle
              cx="60"
              cy="14"
              r="9.5"
              fill="#2b3340"
              stroke="#181b22"
              strokeWidth="2.2"
            />
            <path
              d="M60 7 V21 M53 14 H67 M55 9 L65 19 M65 9 L55 19"
              stroke="#d9b44a"
              strokeWidth="2"
              strokeLinecap="round"
            />
            <circle cx="60" cy="14" r="4" fill="#f4ebd2" stroke="#181b22" strokeWidth="1.6" />
          </g>
        ) : (
          <g>
            <path
              d="M60 4 C53 4 49 8.5 49 14 C49 17.4 51 19.8 53.5 21 L54 24.5 H66 L66.5 21 C69 19.8 71 17.4 71 14 C71 8.5 67 4 60 4 Z"
              fill="#f1e6cc"
              stroke="#181b22"
              strokeWidth="2.2"
              strokeLinejoin="round"
            />
            <circle cx="55.8" cy="13.5" r="2.2" fill="#181b22" />
            <circle cx="64.2" cy="13.5" r="2.2" fill="#181b22" />
            <path d="M59 17.5 L60 15.5 L61 17.5 Z" fill="#181b22" />
            <path
              d="M56.5 21.5 V24.5 M60 21.5 V24.5 M63.5 21.5 V24.5"
              stroke="#181b22"
              strokeWidth="1.6"
              strokeLinecap="round"
            />
          </g>
        )}
      </svg>
    </div>
  );
};

export const PurityWaxSeal: React.FC<{ title?: string }> = ({
  title = '帝皇纯洁印记 · Purity Seal',
}) => (
  <span className="kt-purity-seal" title={title} aria-label={title}>
    <svg width="26" height="34" viewBox="0 0 26 34" fill="none" xmlns="http://www.w3.org/2000/svg">
      {/* Dual Parchment Oath Ribbons */}
      <path
        d="M8 15 L5 31 L10 27.5 L12.5 32 L13.5 16 Z"
        fill="#efe2bd"
        stroke="#221916"
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
      <path
        d="M13 15 L15.5 32 L18 27.5 L22.5 31 L18.5 15 Z"
        fill="#e3d1a0"
        stroke="#221916"
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
      {/* Crimson Wax Stamp */}
      <path
        d="M13 2 C15.2 2 16.5 3.4 18.4 3.8 C20.4 4.2 22 6.2 21.8 8.3 C22.8 10 22.4 12.6 20.8 14 C20.4 16 18.4 17.5 16.3 17.3 C14.6 18.4 11.4 18.4 9.7 17.3 C7.6 17.5 5.6 16 5.2 14 C3.6 12.6 3.2 10 4.2 8.3 C4 6.2 5.6 4.2 7.6 3.8 C9.5 3.4 10.8 2 13 2 Z"
        fill="#9e1c20"
        stroke="#1b1416"
        strokeWidth="1.6"
      />
      <circle cx="13" cy="10" r="4.6" fill="#be282d" stroke="#5c0d10" strokeWidth="1.2" />
      <circle cx="13" cy="9.6" r="2.1" fill="#f2dfc4" />
    </svg>
  </span>
);
