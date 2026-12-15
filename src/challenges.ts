import { canMove, createSeededGame, seededRandom, moveWithTrace, type Direction, type GameState } from './engine';
import { parseGameState, type StoragePort } from './storage';

export type ChallengeMode = 'daily' | 'goals';
export type ChallengeOutcome = 'playing' | 'won' | 'failed';

export interface GoalLevel {
  id: number;
  title: string;
  target: number;
  moveLimit: number;
  parMoves: number;
  seed: number;
  tiles?: number[];
  scoreGoal?: boolean;
}

export interface ChallengeRun {
  mode: ChallengeMode;
  id: string;
  game: GameState;
  moves: number;
  outcome: ChallengeOutcome;
}

export interface GoalRecord { moves: number; score: number; stars: number }
export interface DailyRecord { moves: number; score: number; target: number }
export interface ChallengeProgress {
  version: 1;
  highestTile: number;
  goalUnlocked: number;
  goalRecords: Record<string, GoalRecord>;
  dailyRecords: Record<string, DailyRecord>;
  runs: Record<string, ChallengeRun>;
}

export const CHALLENGE_STORAGE_KEY = 'puzzle-2048-challenges-v1';
export const GOAL_LEVELS: GoalLevel[] = [
  { id: 1, title: '小小相遇', target: 16, moveLimit: 18, parMoves: 10, seed: 204801 },
  { id: 2, title: '循序渐进', target: 32, moveLimit: 30, parMoves: 17, seed: 204802 },
  { id: 3, title: '积少成多', target: 100, scoreGoal: true, moveLimit: 26, parMoves: 14, seed: 204803, tiles: [8, 8, 4, 4, 2, 2] },
  { id: 4, title: '留出余地', target: 64, moveLimit: 38, parMoves: 22, seed: 204804, tiles: [16, 8, 4, 4, 2, 2] },
  { id: 5, title: '稳稳向上', target: 128, moveLimit: 48, parMoves: 28, seed: 204805, tiles: [32, 16, 16, 8, 8, 4, 2, 2] },
  { id: 6, title: '连锁合流', target: 344, scoreGoal: true, moveLimit: 48, parMoves: 29, seed: 204806, tiles: [32, 32, 16, 16, 8, 8, 4, 2] },
  { id: 7, title: '空间管理', target: 256, moveLimit: 54, parMoves: 32, seed: 204807, tiles: [64, 64, 32, 16, 16, 8, 8, 4, 4] },
  { id: 8, title: '大数收束', target: 512, moveLimit: 52, parMoves: 29, seed: 204808, tiles: [128, 64, 64, 64, 64, 32, 32, 16, 8, 4] },
  { id: 9, title: '回看节奏', target: 64, moveLimit: 18, parMoves: 10, seed: 204809, tiles: [16, 8, 8, 8, 4, 4, 2, 2, 2] },
  { id: 10, title: '紧凑布局', target: 1024, moveLimit: 38, parMoves: 20, seed: 204810, tiles: [256, 128, 128, 128, 64, 64, 64, 64, 32, 32, 32, 16] },
  { id: 11, title: '高阶合流', target: 1152, scoreGoal: true, moveLimit: 26, parMoves: 14, seed: 204811, tiles: [256, 128, 128, 64, 64, 64, 32, 32, 16, 8, 4] },
  { id: 12, title: '方寸大师', target: 2048, moveLimit: 32, parMoves: 16, seed: 204812, tiles: [512, 256, 256, 256, 128, 128, 128, 128, 64, 64, 64, 64, 16] },
];

const record = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const whole = (value: unknown, min = 0, max = Number.MAX_SAFE_INTEGER): value is number =>
  Number.isSafeInteger(value) && (value as number) >= min && (value as number) <= max;
const dateKey = (value: string) => /^\d{4}-\d{2}-\d{2}$/.test(value) &&
  Number.isFinite(Date.parse(`${value}T00:00:00Z`)) && new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value;

export function createChallengeProgress(): ChallengeProgress {
  return { version: 1, highestTile: 0, goalUnlocked: 1, goalRecords: {}, dailyRecords: {}, runs: {} };
}

function parseGoalRecords(value: unknown): Record<string, GoalRecord> {
  const result: Record<string, GoalRecord> = {};
  if (!record(value)) return result;
  for (const [key, raw] of Object.entries(value)) {
    const level = GOAL_LEVELS.find(item => String(item.id) === key);
    if (!level || !record(raw) || !whole(raw.moves, 1, level.moveLimit) || !whole(raw.score) ||
      raw.score % 4 || raw.stars !== goalStars(raw.moves, level)) continue;
    result[key] = { moves: raw.moves, score: raw.score, stars: raw.stars };
  }
  return result;
}

function parseDailyRecords(value: unknown): Record<string, DailyRecord> {
  const result: Record<string, DailyRecord> = {};
  if (!record(value)) return result;
  for (const [key, raw] of Object.entries(value)) {
    if (!dateKey(key) || !record(raw) || !whole(raw.moves, 1, moveLimitFor('daily', key)) ||
      !whole(raw.score) || raw.score % 4 || raw.target !== dailyTarget(key)) continue;
    result[key] = { moves: raw.moves, score: raw.score, target: raw.target };
  }
  return result;
}

function runKey(mode: ChallengeMode, id: string): string { return `${mode}:${id}`; }

function parseRuns(value: unknown): Record<string, ChallengeRun> {
  const result: Record<string, ChallengeRun> = {};
  if (!record(value)) return result;
  for (const [key, raw] of Object.entries(value)) {
    if (!record(raw) || (raw.mode !== 'daily' && raw.mode !== 'goals') || typeof raw.id !== 'string' ||
      key !== runKey(raw.mode, raw.id) || !whole(raw.moves, 0, moveLimitFor(raw.mode, raw.id))) continue;
    const validId = raw.mode === 'daily' ? dateKey(raw.id) : GOAL_LEVELS.some(level => String(level.id) === raw.id);
    const game = parseGameState(raw.game);
    if (!validId || !game || (game.previous && !raw.moves)) continue;
    const run: ChallengeRun = { mode: raw.mode, id: raw.id, game, moves: raw.moves, outcome: 'playing' };
    run.outcome = outcomeFor(run);
    if (raw.outcome === run.outcome) result[key] = run;
  }
  return result;
}

export function parseChallengeProgress(raw: string | null): ChallengeProgress {
  if (!raw) return createChallengeProgress();
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!record(parsed) || parsed.version !== 1) return createChallengeProgress();
    const goalRecords = parseGoalRecords(parsed.goalRecords);
    let goalUnlocked = 1;
    while (goalUnlocked < GOAL_LEVELS.length && goalRecords[goalUnlocked]) goalUnlocked++;
    for (const key of Object.keys(goalRecords)) if (Number(key) > goalUnlocked) delete goalRecords[key];
    return {
      version: 1,
      highestTile: whole(parsed.highestTile, 4) && Number.isInteger(Math.log2(parsed.highestTile)) ? parsed.highestTile : 0,
      goalUnlocked,
      goalRecords,
      dailyRecords: parseDailyRecords(parsed.dailyRecords),
      runs: parseRuns(parsed.runs),
    };
  } catch { return createChallengeProgress(); }
}

export function loadChallengeProgress(storage?: StoragePort): ChallengeProgress {
  try { return parseChallengeProgress((storage ?? window.localStorage).getItem(CHALLENGE_STORAGE_KEY)); }
  catch { return createChallengeProgress(); }
}

export function saveChallengeProgress(progress: ChallengeProgress, storage?: StoragePort): boolean {
  try {
    (storage ?? window.localStorage).setItem(CHALLENGE_STORAGE_KEY, JSON.stringify(progress));
    return true;
  } catch { return false; }
}

export function dayKey(now = new Date()): string {
  return new Date(now.getTime() + 8 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

export function outcomeFor(run: Pick<ChallengeRun, 'mode' | 'id' | 'game' | 'moves'>): ChallengeOutcome {
  if (hasReachedObjective(run)) return 'won';
  return !canMove(run.game.board) || run.moves >= moveLimitFor(run.mode, run.id) ? 'failed' : 'playing';
}

export function dailyTarget(day: string): number {
  const date = Date.parse(`${day}T00:00:00Z`);
  const index = Math.floor(date / 86_400_000);
  return [128, 256, 512][((index % 3) + 3) % 3];
}

export function createDailyRun(day = dayKey()): ChallengeRun {
  const seed = hashSeed(`terracotta-2048:daily:${day}`);
  const target = dailyTarget(day);
  const tiles = [32, 16, 16, 8, 8, 8, 4, 4];
  for (let value = 128; value < target; value *= 2) tiles.push(value / 2, value / 2);
  const game = createTileLayout(seed, tiles);
  return { mode: 'daily', id: day, game, moves: 0, outcome: 'playing' };
}

export function createGoalRun(level: number): ChallengeRun {
  const definition = goalFor(level);
  const tiles = definition.tiles;
  const game = tiles ? createTileLayout(definition.seed, tiles) : createSeededGame(definition.seed);
  return { mode: 'goals', id: String(definition.id), game, moves: 0, outcome: 'playing' };
}

function createTileLayout(seed: number, tiles: number[]): GameState {
  const random = seededRandom(seed);
  const indexes = Array.from({ length: 16 }, (_, index) => index);
  for (let index = indexes.length - 1; index > 0; index--) {
    const swap = Math.floor(random() * (index + 1));
    [indexes[index], indexes[swap]] = [indexes[swap], indexes[index]];
  }
  const board = Array(16).fill(0);
  tiles.forEach((value, index) => { board[indexes[index]] = value; });
  return { board, score: 0, won: false, continued: false, previous: null };
}

export function goalFor(level: number): GoalLevel {
  return GOAL_LEVELS[Math.max(1, Math.min(GOAL_LEVELS.length, Math.floor(level) || 1)) - 1];
}

export function moveLimitFor(mode: ChallengeMode, id: string): number {
  return mode === 'daily' ? 80 : goalFor(Number(id)).moveLimit;
}

export function objectiveFor(run: Pick<ChallengeRun, 'mode' | 'id'>): number {
  return run.mode === 'daily' ? dailyTarget(run.id) : goalFor(Number(run.id)).target;
}

export function hasReachedObjective(run: Pick<ChallengeRun, 'mode' | 'id' | 'game'>): boolean {
  const target = objectiveFor(run);
  if (run.mode === 'goals' && goalFor(Number(run.id)).scoreGoal) return run.game.score >= target;
  return run.game.board.some(value => value >= target);
}

export function moveChallenge(run: ChallengeRun, direction: Direction) {
  if (run.outcome !== 'playing') return { run, trace: null };
  const random = seededRandom(hashSeed(`${challengeKey(run)}:${run.moves}`));
  const { state, trace } = moveWithTrace(run.game, direction, random);
  if (!trace) return { run, trace: null };
  const next = { ...run, game: state, moves: run.moves + 1 };
  next.outcome = outcomeFor(next);
  return { run: next, trace };
}

export function challengeKey(run: Pick<ChallengeRun, 'mode' | 'id'>): string { return runKey(run.mode, run.id); }
export function withRun(progress: ChallengeProgress, run: ChallengeRun): ChallengeProgress {
  const runs = { ...progress.runs, [challengeKey(run)]: run };
  if (run.mode === 'daily') {
    for (const key of Object.keys(runs)) if (runs[key].mode === 'daily' && runs[key].id !== run.id) delete runs[key];
  }
  if (run.outcome !== 'won') return { ...progress, runs };
  const updated = run.mode === 'daily'
    ? completeDaily(progress, run.id, run.moves, run.game.score)
    : completeGoal(progress, Number(run.id), run.moves, run.game.score);
  return { ...updated, runs };
}
export function runFor(progress: ChallengeProgress, mode: ChallengeMode, id: string): ChallengeRun | null {
  return progress.runs[runKey(mode, id)] ?? null;
}

export function goalStars(moves: number, level: GoalLevel): number {
  if (moves <= level.parMoves) return 3;
  if (moves <= Math.ceil(level.moveLimit * 0.75)) return 2;
  return 1;
}

export function completeGoal(progress: ChallengeProgress, level: number, moves: number, score: number): ChallengeProgress {
  const definition = goalFor(level);
  if (level > progress.goalUnlocked || moves < 1 || moves > definition.moveLimit || score < 0 || score % 4) return progress;
  const id = String(definition.id);
  const stars = goalStars(moves, definition);
  const previous = progress.goalRecords[id];
  const next = !previous || moves < previous.moves || (moves === previous.moves && score > previous.score)
    ? { moves, score, stars: Math.max(stars, previous?.stars ?? 0) }
    : { ...previous, stars: Math.max(previous.stars, stars) };
  return {
    ...progress,
    goalUnlocked: Math.max(progress.goalUnlocked, Math.min(GOAL_LEVELS.length, level + 1)),
    goalRecords: { ...progress.goalRecords, [id]: next },
  };
}

export function completeDaily(progress: ChallengeProgress, day: string, moves: number, score: number): ChallengeProgress {
  const candidate = { moves, score, target: dailyTarget(day) };
  const previous = progress.dailyRecords[day];
  if (previous && (candidate.moves > previous.moves || (candidate.moves === previous.moves && candidate.score <= previous.score))) return progress;
  return { ...progress, dailyRecords: { ...progress.dailyRecords, [day]: candidate } };
}

export function dailyStreaks(progress: ChallengeProgress, today = dayKey()) {
  let last = -Infinity;
  let current = 0;
  let longest = 0;
  for (const day of Object.keys(progress.dailyRecords).sort()) {
    if (day > today) break;
    const time = Date.parse(day);
    current = time - last === 86_400_000 ? current + 1 : 1;
    longest = Math.max(longest, current);
    last = time;
  }
  return { current: Date.parse(today) - last <= 86_400_000 ? current : 0, longest };
}

function hashSeed(value: string): number {
  let hash = 2166136261;
  for (const char of value) hash = Math.imul(hash ^ char.charCodeAt(0), 16777619);
  return hash >>> 0;
}
