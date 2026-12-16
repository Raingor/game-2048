import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { awardGamePoints, currentPoints, POINTS_STORAGE_KEY } from './points';

let storage: Map<string, string>;

beforeEach(() => {
  storage = new Map();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => { storage.set(key, value); },
  });
  vi.stubGlobal('window', { dispatchEvent: () => true });
  vi.stubGlobal('CustomEvent', class { constructor(public type: string, public init?: unknown) {} });
});

afterEach(() => vi.unstubAllGlobals());

describe('shared game-point rewards', () => {
  it('awards at least ten points for each unique completed run', () => {
    expect(awardGamePoints('2048', 'daily:2026-12-16')).toBe(true);
    expect(currentPoints()).toBe(10);
    expect(JSON.parse(storage.get(POINTS_STORAGE_KEY)!).awards[0].points).toBe(10);
  });

  it('rejects duplicate run ids and caps one game at one hundred points per UTC+8 day', () => {
    expect(awardGamePoints('2048', 'classic:one')).toBe(true);
    expect(awardGamePoints('2048', 'classic:one')).toBe(false);
    for (let i = 2; i <= 10; i++) expect(awardGamePoints('2048', `classic:${i}`)).toBe(true);
    expect(currentPoints()).toBe(100);
    expect(awardGamePoints('2048', 'classic:eleven')).toBe(false);
    expect(currentPoints()).toBe(100);
  });

  it('keeps existing points and counts their historical award amounts toward the new cap', () => {
    const today = new Date().toISOString();
    storage.set(POINTS_STORAGE_KEY, JSON.stringify({
      version: 1, points: 17,
      awards: [{ key: '2048:legacy', game: '2048', points: 1, at: today }], updatedAt: today,
    }));
    expect(awardGamePoints('2048', 'classic:new')).toBe(true);
    expect(currentPoints()).toBe(27);
  });
});
