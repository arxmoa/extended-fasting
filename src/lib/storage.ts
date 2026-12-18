import { createSeedSessions } from './fastingLogic';
import { GH_CONFIG_STORAGE_KEY, PAT_STORAGE_KEY } from './ghSync';
import { DEFAULT_PIDAS_ORIGIN, MODULE_ID } from './pidasBridge';
import type { FastSession, GhSyncConfig } from './types';

export const SESSIONS_STORAGE_KEY = `pidas_spoke_${MODULE_ID}_sessions_v1`;

export function loadSessions(): FastSession[] {
  try {
    const raw = window.localStorage.getItem(SESSIONS_STORAGE_KEY);
    if (!raw) {
      const seed = createSeedSessions();
      window.localStorage.setItem(SESSIONS_STORAGE_KEY, JSON.stringify(seed));
      return seed;
    }
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return parsed as FastSession[];
    }
  } catch {
    // Fall back to deterministic seed data on storage corruption
  }
  return createSeedSessions();
}

export function saveSessions(sessions: FastSession[]): void {
  try {
    window.localStorage.setItem(SESSIONS_STORAGE_KEY, JSON.stringify(sessions));
  } catch {
    // Ignore storage quota errors gracefully
  }
}

export function loadGhConfig(): GhSyncConfig {
  const defaults: GhSyncConfig = {
    owner: '',
    repo: '',
    branch: 'main',
    pidasOrigin: DEFAULT_PIDAS_ORIGIN,
  };
  try {
    const raw = window.localStorage.getItem(GH_CONFIG_STORAGE_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as Partial<GhSyncConfig>;
    return {
      owner: typeof parsed.owner === 'string' ? parsed.owner : '',
      repo: typeof parsed.repo === 'string' ? parsed.repo : '',
      branch: typeof parsed.branch === 'string' && parsed.branch.trim() ? parsed.branch : 'main',
      pidasOrigin:
        typeof parsed.pidasOrigin === 'string' && parsed.pidasOrigin.trim()
          ? parsed.pidasOrigin
          : DEFAULT_PIDAS_ORIGIN,
    };
  } catch {
    return defaults;
  }
}

export function saveGhConfig(config: GhSyncConfig): void {
  try {
    window.localStorage.setItem(GH_CONFIG_STORAGE_KEY, JSON.stringify(config));
  } catch {
    // Ignore storage errors
  }
}

export function loadGhPat(): string {
  try {
    return window.localStorage.getItem(PAT_STORAGE_KEY) ?? '';
  } catch {
    return '';
  }
}

export function saveGhPat(pat: string): void {
  try {
    const clean = pat.trim();
    if (!clean) {
      window.localStorage.removeItem(PAT_STORAGE_KEY);
    } else {
      window.localStorage.setItem(PAT_STORAGE_KEY, clean);
    }
  } catch {
    // Ignore storage errors
  }
}

export function clearGhPat(): void {
  try {
    window.localStorage.removeItem(PAT_STORAGE_KEY);
  } catch {
    // Ignore storage errors
  }
}
