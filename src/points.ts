export const POINTS_STORAGE_KEY = ['cc-playground', 'points-v1'].join('-');
const DAILY_LIMIT = 100;

interface Award { key: string; game: string; points: number; at: string }
interface Ledger { version: 1; points: number; awards: Award[]; updatedAt: string }

function dayKey(date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit' }).format(date);
}

function readLedger(): Ledger {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(POINTS_STORAGE_KEY) ?? 'null');
    if (typeof value !== 'object' || value === null || !('version' in value) || value.version !== 1 ||
      !('points' in value) || !Number.isSafeInteger(value.points) || (value.points as number) < 0 ||
      !('awards' in value) || !Array.isArray(value.awards)) return { version: 1, points: 0, awards: [], updatedAt: '' };
    const awards = value.awards.filter((award): award is Award => typeof award === 'object' && award !== null &&
      'key' in award && typeof award.key === 'string' && 'game' in award && typeof award.game === 'string' &&
      'points' in award && Number.isSafeInteger(award.points) && (award.points as number) > 0 &&
      'at' in award && typeof award.at === 'string');
    return { version: 1, points: value.points as number, awards, updatedAt: 'updatedAt' in value && typeof value.updatedAt === 'string' ? value.updatedAt : '' };
  } catch { return { version: 1, points: 0, awards: [], updatedAt: '' }; }
}

export function currentPoints(): number { return readLedger().points; }

export function awardGamePoints(gameId: string, runId: string): boolean {
  const ledger = readLedger();
  const key = `${gameId}:${runId}`;
  if (ledger.awards.some(award => award.key === key)) return false;
  const today = dayKey();
  const earnedToday = ledger.awards.filter(award => award.game === gameId && dayKey(new Date(award.at)) === today)
    .reduce((sum, award) => sum + award.points, 0);
  if (earnedToday >= DAILY_LIMIT) return false;
  const award = { key, game: gameId, points: 10, at: new Date().toISOString() };
  const next = { version: 1 as const, points: ledger.points + 10, awards: [...ledger.awards, award].slice(-5000), updatedAt: award.at };
  try { localStorage.setItem(POINTS_STORAGE_KEY, JSON.stringify(next)); return true; } catch { return false; }
}

export function mountPointsPanel(gameId: string): HTMLElement {
  const panel = document.createElement('aside');
  panel.className = 'cc-points-panel';
  panel.setAttribute('aria-label', '乐园积分');
  panel.innerHTML = `<div><span class="cc-points-label">乐园积分</span><strong class="cc-points-value">${currentPoints()}</strong><span class="cc-points-unit">分</span></div><details><summary>积分规则</summary><p>每局完成至少得 10 分；每款游戏每天最多 100 分。累计 100 积分记为 1 元价值。积分仅保存在此浏览器中，不代表已开通现金兑付。</p></details>`;
  const styleId = 'cc-points-style';
  if (!document.getElementById(styleId)) {
    const style = document.createElement('style');
    style.id = styleId;
    style.textContent = `.cc-points-panel{position:fixed;right:max(12px,env(safe-area-inset-right));bottom:max(12px,env(safe-area-inset-bottom));z-index:10000;display:flex;align-items:center;gap:14px;padding:9px 13px;border:1px solid #d7d9cb;border-radius:14px;background:rgba(255,253,246,.96);color:#203e34;box-shadow:0 4px 18px #1c34221a;font:14px/1.4 system-ui,sans-serif;backdrop-filter:blur(8px)}.cc-points-panel>div{white-space:nowrap}.cc-points-label{font-size:12px;opacity:.72;margin-right:8px}.cc-points-value{font-size:20px}.cc-points-unit{font-size:12px;margin-left:3px}.cc-points-panel details{max-width:min(260px,45vw);font-size:12px}.cc-points-panel summary{cursor:pointer;white-space:nowrap}.cc-points-panel details p{position:absolute;right:8px;bottom:44px;width:min(270px,80vw);margin:0;padding:12px;border-radius:10px;background:#fffdf6;border:1px solid #d7d9cb;box-shadow:0 4px 18px #1c342220}@media(max-width:480px){.cc-points-panel{gap:9px;padding:7px 10px}.cc-points-label{font-size:11px}.cc-points-value{font-size:18px}}`;
    document.head.append(style);
  }
  const value = panel.querySelector<HTMLElement>('.cc-points-value')!;
  window.addEventListener('storage', event => { if (!event.key || event.key === POINTS_STORAGE_KEY) value.textContent = String(currentPoints()); });
  window.addEventListener('focus', () => { value.textContent = String(currentPoints()); });
  panel.dataset.game = gameId;
  return panel;
}
