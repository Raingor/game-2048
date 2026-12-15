import { describe, expect, it } from 'vitest';
import {
  CHALLENGE_STORAGE_KEY, GOAL_LEVELS, completeDaily, completeGoal, createChallengeProgress,
  createDailyRun, createGoalRun, dailyStreaks, dailyTarget, dayKey, goalStars,
  hasReachedObjective, moveChallenge, outcomeFor, parseChallengeProgress, saveChallengeProgress, withRun,
} from './challenges';
import type { StoragePort } from './storage';

class MemoryStorage implements StoragePort {
  values = new Map<string, string>();
  getItem(key: string) { return this.values.get(key) ?? null; }
  setItem(key: string, value: string) { this.values.set(key, value); }
}

describe('daily and goal challenges', () => {
  it('uses UTC+8 calendar days and deterministic daily starting boards', () => {
    expect(dayKey(new Date('2026-12-14T15:59:59.000Z'))).toBe('2026-12-14');
    expect(dayKey(new Date('2026-12-14T16:00:00.000Z'))).toBe('2026-12-15');
    expect(new Set(['2026-12-14','2026-12-15','2026-12-16'].map(dailyTarget))).toEqual(new Set([128, 256, 512]));
    expect(createDailyRun('2026-12-15').game.board).toEqual(createDailyRun('2026-12-15').game.board);
    expect(createDailyRun('2026-12-15').game.board).not.toEqual(createDailyRun('2026-12-16').game.board);
  });

  it('builds repeatable authored layouts for every goal and fits within the board', () => {
    expect(GOAL_LEVELS).toHaveLength(12);
    for (const level of GOAL_LEVELS) {
      const first = createGoalRun(level.id);
      const retry = createGoalRun(level.id);
      expect(first.game.board).toEqual(retry.game.board);
      expect(first.game.board.filter(Boolean)).toHaveLength(level.tiles?.length ?? 2);
      expect(first.game.board.reduce((sum, tile) => sum + tile, 0)).toBeLessThanOrEqual(4096);
      expect(level.parMoves).toBeLessThanOrEqual(level.moveLimit);
    }
  });

  it('tracks objective wins, star boundaries and ordered unlocking', () => {
    const first = GOAL_LEVELS[0];
    expect(goalStars(first.parMoves, first)).toBe(3);
    expect(goalStars(Math.ceil(first.moveLimit * 0.75), first)).toBe(2);
    expect(goalStars(first.moveLimit, first)).toBe(1);
    const progress = completeGoal(createChallengeProgress(), 1, first.parMoves, 24);
    expect(progress.goalUnlocked).toBe(2);
    expect(progress.goalRecords['1'].stars).toBe(3);
    expect(completeGoal(progress, 3, 10, 100)).toBe(progress);
  });

  it('requires the score target for score goals and a tile for merge goals', () => {
    const scoreRun = createGoalRun(3);
    const mergeRun = createGoalRun(4);
    expect(hasReachedObjective(scoreRun)).toBe(false);
    scoreRun.game.score = GOAL_LEVELS[2].target;
    expect(hasReachedObjective(scoreRun)).toBe(true);
    mergeRun.game.board[0] = GOAL_LEVELS[3].target;
    expect(hasReachedObjective(mergeRun)).toBe(true);
    expect(outcomeFor({ ...scoreRun, moves: GOAL_LEVELS[2].moveLimit })).toBe('won');
  });

  it('stores validated progress independently under the challenge key', () => {
    const storage = new MemoryStorage();
    const day = '2026-12-15';
    let progress = completeDaily(createChallengeProgress(), day, 12, 64);
    progress = completeDaily(progress, '2026-12-14', 8, 32);
    expect(dailyStreaks(progress, day)).toEqual({ current: 2, longest: 2 });
    expect(dailyStreaks(progress, '2026-12-16').current).toBe(2);
    expect(dailyStreaks(progress, '2026-12-17')).toEqual({ current: 0, longest: 2 });
    expect(saveChallengeProgress(progress, storage)).toBe(true);
    expect(storage.getItem(CHALLENGE_STORAGE_KEY)).not.toBeNull();
    expect(parseChallengeProgress(storage.getItem(CHALLENGE_STORAGE_KEY))).toEqual(progress);
    const corrupted = JSON.parse(storage.getItem(CHALLENGE_STORAGE_KEY)!);
    corrupted.goalUnlocked = 12;
    corrupted.goalRecords['12'] = { moves: 1, score: 4, stars: 3 };
    expect(parseChallengeProgress(JSON.stringify(corrupted)).goalUnlocked).toBe(1);
    expect(parseChallengeProgress('{broken').goalUnlocked).toBe(1);
  });

  it('does not spend steps on blocked moves and locks a finished run', () => {
    const run = createGoalRun(1);
    run.game.board = [2, 4, ...Array(14).fill(0)];
    expect(moveChallenge(run, 'left').run).toBe(run);
    const last = moveChallenge({ ...run, moves: 17 }, 'right').run;
    expect(last.outcome).toBe('failed');
    expect(moveChallenge(last, 'up').run).toBe(last);
    run.game.board = [8, 8, ...Array(14).fill(0)];
    expect(moveChallenge({ ...run, moves: 17 }, 'left').run.outcome).toBe('won');
    const blocked = createGoalRun(4);
    blocked.game.board = [2, 2, 8, 16, 8, 16, 32, 8, 16, 32, 8, 16, 32, 8, 16, 32];
    expect(moveChallenge(blocked, 'left').run.outcome).toBe('failed');
  });

  it('replays the same spawns after reloading and prunes only obsolete daily boards', () => {
    const run = createDailyRun('2026-12-14');
    const first = moveChallenge(run, 'right').run;
    const progress = withRun(withRun(createChallengeProgress(), createGoalRun(1)), first);
    const restored = parseChallengeProgress(JSON.stringify(progress));
    expect(restored).toEqual(progress);
    expect(moveChallenge(restored.runs['daily:2026-12-14'], 'down')).toEqual(moveChallenge(first, 'down'));
    const next = withRun(restored, createDailyRun('2026-12-15'));
    expect(Object.keys(next.runs)).toEqual(['goals:1', 'daily:2026-12-15']);
  });

  it('keeps the best result across retries and degrades when storage is blocked', () => {
    const saved = completeGoal(createChallengeProgress(), 1, 10, 40);
    expect(completeGoal(saved, 1, 11, 60)).toEqual(saved);
    expect(completeGoal(saved, 1, 10, 56).goalRecords[1].score).toBe(56);
    const daily = completeDaily(saved, '2026-12-14', 50, 1000);
    expect(completeDaily(daily, '2026-12-14', 52, 1200)).toEqual(daily);
    expect(saveChallengeProgress(daily, { getItem: () => null, setItem() { throw Error(); } })).toBe(false);
  });
});
