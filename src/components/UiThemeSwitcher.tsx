import React, { useCallback, useEffect, useState } from 'react';
import { platformStorage } from '../platform';
import { sfx } from '../engine/sfx';

export type UiThemeVariant = 'arcade' | 'glass';

export const UI_THEME_STORAGE_KEY = 'kt_ui_theme_v3';
export const UI_THEME_CHANGE_EVENT = 'kt-ui-theme-change';

function parseThemeFromQuery(search: string | undefined): UiThemeVariant | null {
  if (!search) return null;
  try {
    const params = new URLSearchParams(search);
    const raw = params.get('ui')?.trim().toLowerCase();
    if (raw === 'b' || raw === 'glass') return 'glass';
    if (raw === 'a' || raw === 'arcade') return 'arcade';
  } catch {
    // Ignore malformed query string
  }
  return null;
}

function resolveInitialUiTheme(): UiThemeVariant {
  const queryTheme = parseThemeFromQuery(globalThis.location?.search);
  if (queryTheme) return queryTheme;
  const stored = platformStorage.getItem(UI_THEME_STORAGE_KEY);
  return stored === 'glass' ? 'glass' : 'arcade';
}

function syncUiThemeQueryParam(theme: UiThemeVariant): void {
  try {
    const loc = globalThis.location;
    const hist = globalThis.history;
    if (!loc?.search || typeof hist?.replaceState !== 'function') return;
    const params = new URLSearchParams(loc.search);
    if (!params.has('ui')) return;
    const nextCode = theme === 'glass' ? 'b' : 'a';
    if (params.get('ui') === nextCode) return;
    params.set('ui', nextCode);
    const query = params.toString();
    const nextUrl = `${loc.pathname}${query ? `?${query}` : ''}${loc.hash ?? ''}`;
    hist.replaceState(hist.state, '', nextUrl);
  } catch {
    // Ignore restricted history APIs (e.g. file://, MiniGame, sandboxed frames)
  }
}

function applyUiThemeToDocument(theme: UiThemeVariant): void {
  if (typeof document !== 'undefined' && document.documentElement) {
    document.documentElement.setAttribute('data-ui-theme', theme);
    document.documentElement.setAttribute('data-kt-ui', theme);
  }
  platformStorage.setItem(UI_THEME_STORAGE_KEY, theme);
}

function useUiTheme(): [UiThemeVariant, (next: UiThemeVariant) => void] {
  const [theme, setThemeState] = useState<UiThemeVariant>(() => {
    const initial = resolveInitialUiTheme();
    applyUiThemeToDocument(initial);
    return initial;
  });

  useEffect(() => {
    applyUiThemeToDocument(theme);
  }, [theme]);

  useEffect(() => {
    const onExternalThemeChange = (event: Event) => {
      const detail = (event as CustomEvent<unknown>).detail;
      if (detail === 'arcade' || detail === 'glass') {
        setThemeState((prev) => (prev === detail ? prev : detail));
      }
    };
    globalThis.addEventListener?.(UI_THEME_CHANGE_EVENT, onExternalThemeChange);
    return () => {
      globalThis.removeEventListener?.(
        UI_THEME_CHANGE_EVENT,
        onExternalThemeChange
      );
    };
  }, []);

  const setUiTheme = useCallback((next: UiThemeVariant) => {
    setThemeState(next);
    applyUiThemeToDocument(next);
    syncUiThemeQueryParam(next);
    if (typeof CustomEvent !== 'undefined') {
      globalThis.dispatchEvent?.(
        new CustomEvent<UiThemeVariant>(UI_THEME_CHANGE_EVENT, { detail: next })
      );
    }
  }, []);

  return [theme, setUiTheme];
}

export interface UiThemeSwitcherProps {
  compact?: boolean;
  className?: string;
}

export const UiThemeSwitcher: React.FC<UiThemeSwitcherProps> = ({
  compact = false,
  className = '',
}) => {
  const [theme, setTheme] = useUiTheme();

  const handleSelect = (next: UiThemeVariant) => {
    if (next === theme) return;
    sfx.playClick();
    setTheme(next);
  };

  return (
    <div
      className={`ui-theme-switcher ${compact ? 'compact' : ''} ${className}`.trim()}
      role="group"
      aria-label="界面视觉风格切换"
    >
      {!compact && <span className="ui-theme-kicker">🎨 风格切换</span>}
      <div className="ui-theme-pill-track">
        <button
          id="ui-theme-arcade-btn"
          type="button"
          className={`ui-theme-pill-btn ${theme === 'arcade' ? 'active' : ''}`}
          aria-pressed={theme === 'arcade'}
          onClick={() => handleSelect('arcade')}
        >
          {compact ? '☀️ 方案A·明快' : '☀️ 方案A · 明快手游'}
        </button>
        <button
          id="ui-theme-glass-btn"
          type="button"
          className={`ui-theme-pill-btn ${theme === 'glass' ? 'active' : ''}`}
          aria-pressed={theme === 'glass'}
          onClick={() => handleSelect('glass')}
        >
          {compact ? '🌙 方案B·极简' : '🌙 方案B · 极简悬浮'}
        </button>
      </div>
    </div>
  );
};
