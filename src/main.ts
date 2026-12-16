import './style.css';
import { continueGame, createGame, moveWithTrace, status, undo, type Direction } from './engine';
import { BoardMotion } from './motion';
import { loadSave, saveGame } from './storage';
import {
  GOAL_LEVELS, createDailyRun, createGoalRun, dailyStreaks, dayKey, goalFor, goalStars,
  loadChallengeProgress, moveChallenge, moveLimitFor,
  objectiveFor, runFor, saveChallengeProgress, withRun,
  type ChallengeMode, type ChallengeRun,
} from './challenges';
import { mountCharacters } from './characters';
import { awardGamePoints, mountPointsPanel } from './points';
import { restartIcon, undoIcon } from './icons';

const saved = loadSave();
let game = saved.current ?? createGame();
let classicGame = game;
let best = saved.best;
let progress = loadChallengeProgress();
let challenge: ChallengeRun | null = null;
let dialogKind = '';
let savedFocus: HTMLElement | null = null;

const app = document.querySelector<HTMLDivElement>('#app')!;
app.innerHTML = `
  <div class="page-shell">
    <header class="masthead"><a class="wordmark" href="./" aria-label="陶土之间 首页"><span class="brand-mark" aria-hidden="true">◒</span> 陶土之间</a><span class="edition">数字小憩 / Nº 01</span></header>
    <main class="layout">
      <section class="introduction" aria-labelledby="title">
        <p class="eyebrow"><span></span> 合而为一，慢慢来。</p>
        <h1 id="title">2048<span class="title-dot">.</span></h1>
        <p class="subtitle">把相同的数字，<br>推向新的可能。</p>
        <p class="intro-copy">不必赶时间。让指尖找到方向，<br>在四乘四的小天地里，积木成诗。</p>
        <button class="text-button" id="help">玩法说明 <span aria-hidden="true">＋</span></button>
        <div class="character-host" id="characters"></div>
      </section>
      <section class="game" aria-label="2048 游戏区域">
        <nav class="mode-switch" aria-label="选择玩法">
          <button class="mode-button active" data-mode="classic" aria-pressed="true"><span>01</span> 经典</button>
          <button class="mode-button" data-mode="daily" aria-pressed="false"><span>02</span> 每日挑战</button>
          <button class="mode-button" data-mode="goals" aria-pressed="false"><span>03</span> 目标关卡</button>
          <button class="stats-button" id="stats" aria-label="查看成绩与成就">成绩 <span aria-hidden="true">↗</span></button>
        </nav>
        <section id="challenge-card" class="challenge-card" hidden aria-live="polite"></section>
        <div class="game-top"><p class="score-line">分数 <strong id="score">0</strong><span class="score-divider">/</span><span>经典最高 <b id="best">0</b></span></p><span class="target">目标 <b id="target">2048</b></span></div>
        <div id="board" class="board" tabindex="0" role="group" aria-label="2048 棋盘，使用方向键或触摸滑动" aria-describedby="board-hint"></div>
        <div class="below-board"><p id="game-status" role="status" aria-live="polite">新的开始，向任意方向试试。</p><span class="board-size">4 × 4</span></div>
        <div class="game-actions"><button id="undo" class="button secondary" disabled>${undoIcon} 撤销一步</button><button id="restart" class="button primary">${restartIcon} 重新开始</button></div>
        <div class="controls"><p id="board-hint"><span class="desktop-hint">点击棋盘后使用方向键<br></span>也可滑动棋盘，或轻点方向按钮</p><div class="direction-pad" role="group" aria-label="方向控制"><button data-direction="up" aria-label="向上移动">↑</button><button data-direction="left" aria-label="向左移动">←</button><button data-direction="down" aria-label="向下移动">↓</button><button data-direction="right" aria-label="向右移动">→</button></div></div>
        <p id="storage-note" class="storage-note" hidden>浏览器暂时无法保存，本局仍可正常游玩。</p>
      </section>
    </main>
    <footer><span>小小方寸 · 大大可能</span><span>没有倒计时，只有下一步。</span></footer>
  </div>
  <dialog id="dialog" aria-labelledby="dialog-title"><div class="dialog-inner" id="dialog-content"></div></dialog>
`;
document.body.append(mountPointsPanel('2048'));
const $ = <T extends HTMLElement>(selector: string) => document.querySelector<T>(selector)!;
const board = $<HTMLDivElement>('#board');
const dialog = $<HTMLDialogElement>('#dialog');
const content = $('#dialog-content');
const challengeCard = $('#challenge-card');
mountCharacters($('#characters'));

for (let i = 0; i < 16; i++) {
  const tile = document.createElement('div');
  tile.className = 'tile'; tile.dataset.cell = String(i);
  board.append(tile);
}
const cells = Array.from(board.querySelectorAll<HTMLDivElement>('[data-cell]'));
const motion = new BoardMotion(board, cells);

function challengeLabel(run: ChallengeRun): string {
  return run.mode === 'daily' ? `${run.id} · 每日挑战` : `第 ${run.id} 关 · ${goalFor(Number(run.id)).title}`;
}

function objectiveLabel(run: ChallengeRun) {
  return run.mode === 'goals' && goalFor(Number(run.id)).scoreGoal ? `获得 ${objectiveFor(run)} 分` : `合成 ${objectiveFor(run)}`;
}

function persist(merged: number[] = []) {
  const highest = challenge ? Math.max(0, ...merged.map(index => game.board[index])) : Math.max(...game.board);
  const newRecord = highest >= 4 && highest > progress.highestTile;
  if (newRecord) progress.highestTile = highest;
  if (!challenge) {
    best = Math.max(best, game.score);
    classicGame = game;
    $('#storage-note').hidden = saveGame(game, best) && (!newRecord || saveChallengeProgress(progress));
  } else {
    progress = withRun(progress, challenge);
    $('#storage-note').hidden = saveChallengeProgress(progress);
  }
}

function render(message?: string) {
  cells.forEach((tile, i) => {
    const value = game.board[i];
    tile.className = `tile ${value ? `filled tile-${Math.min(value, 4096)}` : 'empty'}${value >= 1024 ? ' small-number' : ''}${value >= 16384 ? ' tiny-number' : ''}`;
    tile.textContent = value ? String(value) : '';
    tile.dataset.value = String(value);
    tile.setAttribute('aria-label', `第 ${Math.floor(i / 4) + 1} 行，第 ${i % 4 + 1} 列，${value || '空'}`);
  });
  $('#score').textContent = String(game.score);
  $('#best').textContent = String(best);
  const run = challenge;
  const mode = run?.mode ?? 'classic';
  $('#target').textContent = run ? objectiveLabel(run) : '2048';
  $('#undo').toggleAttribute('disabled', !game.previous || !!run && run.outcome !== 'playing');
  const modeButtons = Array.from(document.querySelectorAll<HTMLButtonElement>('[data-mode]'));
  modeButtons.forEach(button => {
    const selected = button.dataset.mode === mode;
    button.classList.toggle('active', selected);
    button.setAttribute('aria-pressed', String(selected));
  });
  if (!run) {
    challengeCard.setAttribute('hidden', '');
    $('#game-status').textContent = message ?? (status(game) === 'playing' ? '寻找相同，留一点空白。' : status(game) === 'won' ? '2048 达成！新的可能还在继续。' : '棋盘已满，这一局也很精彩。');
    $('#restart').innerHTML = `${restartIcon} 重新开始`;
    board.setAttribute('aria-label', '2048 棋盘，使用方向键或触摸滑动');
  } else {
    challengeCard.removeAttribute('hidden');
    const limit = moveLimitFor(run.mode, run.id);
    const daily = run.mode === 'daily';
    const record = daily ? progress.dailyRecords[run.id] : progress.goalRecords[run.id];
    const detail = daily ? 'UTC+8 · 每天一题' : `★★★ ${goalFor(Number(run.id)).parMoves} 步内`;
    challengeCard.innerHTML = `<div><strong>${challengeLabel(run)}</strong>
      <span>${detail}${record ? ` · 最佳 ${record.moves} 步` : ''}</span></div>
      <div class="budget"><b>${run.moves} / ${limit} 步</b><progress max="${limit}" value="${run.moves}" aria-label="已用步数"></progress></div>
      <button class="challenge-pick">${daily ? '看成绩' : '选关'} <i aria-hidden="true">↗</i></button>`;
    const resultMessage = run.outcome === 'won' ? `目标达成！用了 ${run.moves} 步。` : run.outcome === 'failed' ? failureReason(run) : `还剩 ${limit - run.moves} 步，目标是${objectiveLabel(run)}。`;
    $('#game-status').textContent = message ?? resultMessage;
    $('#restart').innerHTML = run.outcome === 'playing' ? `${restartIcon} 放弃并重来` : `${restartIcon} 再试一次`;
    board.setAttribute('aria-label', `${challengeLabel(run)}，目标${objectiveLabel(run)}，已用 ${run.moves} 步，共限 ${limit} 步。使用方向键或触摸滑动`);
  }
}

function goalGrid() {
  return `<div class="goal-grid" role="group" aria-label="目标关卡列表">${GOAL_LEVELS.map(level => {
    const unlocked = level.id <= progress.goalUnlocked;
    const record = progress.goalRecords[String(level.id)];
    const targetLabel = level.scoreGoal ? `得分 ${level.target}` : `合成 ${level.target}`;
    const pending = runFor(progress, 'goals', String(level.id));
    const caption = record ? `${'★'.repeat(record.stars)} · ${record.moves} 步` : !unlocked ? '尚未解锁' : pending?.outcome === 'playing' && pending.moves ? '继续挑战 ↗' : '开始挑战 ↗';
    return `<button class="goal-option" data-action="goal-start" data-level="${level.id}" ${unlocked ? '' : 'disabled'}><span class="goal-number">${String(level.id).padStart(2, '0')}</span><strong>${level.title}</strong><span>${targetLabel} · ${level.moveLimit} 步</span><i>${caption}</i></button>`;
  }).join('')}</div>`;
}

function achievementCards() {
  const completed = Object.keys(progress.goalRecords).length;
  const stars = Object.values(progress.goalRecords).reduce((total, item) => total + item.stars, 0);
  const streak = dailyStreaks(progress).longest;
  const entries = [
    { title: '第一座里程碑', text: '完成任意目标关卡', earned: completed > 0, mark: '01' },
    { title: '满星收藏家', text: '任意关卡获得三颗星', earned: Object.values(progress.goalRecords).some(item => item.stars === 3), mark: '03' },
    { title: '每日相见', text: '完成一次每日挑战', earned: Object.keys(progress.dailyRecords).length > 0, mark: '日' },
    { title: '七日相伴', text: '连续七天完成每日挑战', earned: streak >= 7, mark: '7' },
    { title: '章节行者', text: '完成八个目标关卡', earned: completed >= 8, mark: '08' },
    { title: '星光满盘', text: '累计收集 24 颗星', earned: stars >= 24, mark: '24' },
  ];
  return entries.map(item => `<article class="achievement ${item.earned ? 'earned' : ''}"><span>${item.mark}</span><div><strong>${item.title}</strong><small>${item.text}</small></div><i>${item.earned ? '已达成' : '待解锁'}</i></article>`).join('');
}

function failureReason(run: ChallengeRun) {
  return run.moves >= moveLimitFor(run.mode, run.id) ? `${run.moves} 步已用完。` : '没有可移动的方向了。';
}

function statistics() {
  const streaks = dailyStreaks(progress);
  const records = Object.values(progress.goalRecords);
  const daily = Object.entries(progress.dailyRecords).sort(([first], [second]) => second.localeCompare(first));
  const summary = [
    ['经典最高分', best], ['最高合成数字', progress.highestTile || '—'], ['通关数', `${records.length} / ${GOAL_LEVELS.length}`],
    ['收集星星', `${records.reduce((total, record) => total + record.stars, 0)} / ${GOAL_LEVELS.length * 3}`],
    ['每日完成', daily.length], ['连续 / 最长天数', `${streaks.current} / ${streaks.longest}`],
  ];
  return `<p class="dialog-eyebrow">YOUR LITTLE ARCHIVE</p><h2 id="dialog-title">成绩与成就</h2>
    <div class="stats-summary">${summary.map(([label, value]) => `<article><strong>${value}</strong><span>${label}</span></article>`).join('')}</div>
    ${daily.length ? `<h3 class="achievement-heading">每日最佳 · 最近七次</h3>${daily.slice(0, 7).map(([day, record]) => `<p class="daily-record">${day} · 合成 ${record.target} · ${record.moves} 步 · ${record.score} 分</p>`).join('')}` : ''}
    <h3 class="achievement-heading">小小成就</h3><div class="achievement-list">${achievementCards()}</div><button class="button secondary full" data-dialog="close">回到棋盘</button>`;
}

function openDialog(kind: string) {
  motion.cancel();
  const run = challenge;
  if (!run && status(game) !== 'playing' && (kind === 'help' || kind === 'restart')) kind = status(game);
  savedFocus = document.activeElement as HTMLElement;
  dialogKind = kind;
  const views: Record<string, string> = {
    help: `<p class="dialog-eyebrow">HOW TO PLAY</p><h2 id="dialog-title">相遇，就合而为一。</h2><ol class="rules"><li>点击棋盘后按方向键，或滑动棋盘、轻点方向按钮。相同数字相遇会合并，每块在一个回合只合并一次。</li><li>有效移动才会出现一个 2 或 4，合并数字计入分数。经典模式合成 2048 后可以继续挑战，无法移动时结束。</li><li>每日挑战按 UTC+8 零点换题。所有人开局相同，走法相同就会出现相同的新块。</li><li>目标关卡限步合成数字或获得指定分数。达到三星步数得三颗星，在上限的 75%（向上取整）内得两颗星，其余通关得一颗星。</li><li>撤销只影响当前局面。成绩保存在本机；每局完成至少获得 10 乐园积分，每款游戏每天最多获得 100 分。</li><li>经典模式额外奖励：当天首次合成 64、128、256、512、1024、2048 等数字，各再得 10 分；每日挑战与目标关卡通关也各得 10 分。</li></ol><button class="button primary full" data-dialog="close">明白了，开始吧</button>`,
    restart: `<p class="dialog-eyebrow">A FRESH START</p><h2 id="dialog-title">重新摆一盘？</h2><p class="dialog-copy">当前局面会清空，最高分会保留。<br>每个新的开始，都有新的可能。</p><div class="dialog-actions"><button class="button secondary" data-dialog="close">继续本局</button><button class="button primary" data-dialog="new">确认重开</button></div>`,
    'challenge-restart': `<p class="dialog-eyebrow">A FRESH PUZZLE</p><h2 id="dialog-title">从头再试一次？</h2><p class="dialog-copy">${challenge?.mode === 'daily' ? '今日谜题布局保持不变，步数会重新计算。' : '当前关卡会回到最初的布局，步数会重新计算。'}</p><div class="dialog-actions"><button class="button secondary" data-dialog="close">继续本局</button><button class="button primary" data-dialog="challenge-restart">重新开始</button></div>`,
    won: `<p class="dialog-eyebrow">BEAUTIFULLY DONE</p><div class="result-seal" aria-hidden="true">2048</div><h2 id="dialog-title">每一步，都算数。</h2><p class="dialog-copy">你已合成 2048！本局 <strong>${game.score}</strong> 分。<br>继续往前，还会遇见更大的可能。</p><button class="button primary full" data-dialog="continue">继续挑战</button><div class="dialog-actions"><button class="button secondary" data-dialog="undo" ${game.previous ? '' : 'disabled'}>撤销一步</button><button class="button secondary" data-dialog="new">开启新局</button></div>`,
    over: `<p class="dialog-eyebrow">UNTIL THE NEXT MOVE</p><h2 id="dialog-title">这一盘，先到这里。</h2><p class="dialog-copy">没有可移动的方向了。<br>本局 <strong>${game.score}</strong> 分，最高 <strong>${best}</strong> 分。</p><button class="button primary full" data-dialog="new">再来一局</button><button class="button secondary full" data-dialog="undo" ${game.previous ? '' : 'disabled'}>撤销一步，再想想</button>`,
    goals: `<p class="dialog-eyebrow">TWELVE SMALL QUESTS</p><h2 id="dialog-title">目标关卡</h2><p class="dialog-copy compact-copy">在限步内合成数字或达到指定分数。过关解锁下一关，步数越少星级越高。</p>${goalGrid()}<button class="button secondary full" data-dialog="close">返回棋盘</button>`,
    stats: kind === 'stats' ? statistics() : '',
    'challenge-won': run ? victory(run) : '',
    'challenge-failed': run ? `<p class="dialog-eyebrow">ONE MORE TRY</p><h2 id="dialog-title">${failureReason(run)}</h2><p class="dialog-copy">目标是${objectiveLabel(run)}。重试会恢复相同开局。</p><button class="button primary full" data-dialog="retry">从头再来</button><button class="button secondary full" data-dialog="close">看看棋盘</button>` : '',
  };
  content.innerHTML = views[kind] ?? views.help;
  if (!dialog.open) dialog.showModal();
  dialog.scrollTop = 0;
}

function closeDialog() {
  dialog.close(); dialogKind = '';
  if (savedFocus?.isConnected && !(savedFocus as HTMLButtonElement).disabled) savedFocus.focus({ preventScroll: true });
  else board.focus({ preventScroll: true });
}

function victory(run: ChallengeRun) {
  const daily = run.mode === 'daily';
  const next = !daily && Number(run.id) < GOAL_LEVELS.length;
  const stars = daily ? '' : '★'.repeat(goalStars(run.moves, goalFor(Number(run.id))));
  return `<p class="dialog-eyebrow">WELL DONE</p><div class="result-seal">${daily ? '日' : '★'}</div>
    <h2 id="dialog-title">${daily ? '今日挑战完成' : next ? `第 ${run.id} 关完成` : '十二关全部完成！'}</h2>
    <p class="dialog-copy">${run.moves} 步 · ${run.game.score} 分 ${stars}</p>
    <button class="button primary full" data-dialog="${next ? 'next-goal' : 'retry'}">${next ? '继续下一关' : '再试一次'}</button>
    <button class="button secondary full" data-dialog="close">查看本局</button>`;
}

function checkResult() {
  const run = challenge;
  if (run) {
    if (run.outcome !== 'playing' && !dialog.open) {
      if (run.outcome === 'won') awardGamePoints('2048', `${run.mode}:${run.id}`);
      openDialog(run.outcome === 'won' ? 'challenge-won' : 'challenge-failed');
    }
    return;
  }
  const result = status(game);
  if (result !== 'playing' && !dialog.open) {
    openDialog(result);
  }
}

function play(direction: Direction) {
  if (dialog.open || refreshDay()) return;
  motion.cancel();
  const run = challenge;
  if (run ? run.outcome !== 'playing' : status(game) !== 'playing') { checkResult(); return; }
  const before = game;
  const next = run ? moveChallenge(run, direction) : moveWithTrace(game, direction);
  if (!next.trace) { render('这个方向暂时不行，换个方向试试。'); return; }
  if ('run' in next) {
    challenge = next.run;
    game = challenge.game;
  } else game = next.state;
  if (!run) {
    for (const index of next.trace.merged) {
      const mergedValue = game.board[index];
      if (mergedValue >= 64) awardGamePoints('2048', `classic-milestone:${dayKey()}:${mergedValue}`);
    }
    if (status(game) === 'won') awardGamePoints('2048', `classic:${Date.now()}:${Math.random().toString(36).slice(2)}`);
  }
  const gain = game.score - before.score;
  persist(next.trace.merged);
  render(challenge && challenge.outcome !== 'playing' ? undefined : gain ? `合而为一，获得 ${gain} 分。` : '挪出一点空间，等待新的相遇。');
  void motion.play(next.trace, checkResult);
}

function undoMove() {
  if (refreshDay() || !game.previous || (challenge && challenge.outcome !== 'playing')) return;
  motion.cancel();
  game = undo(game);
  if (challenge) challenge = { ...challenge, game, moves: challenge.moves - 1 };
  persist(); render('已撤销一步。换个方向，也许不同。');
}

function enterMode(mode: 'classic' | ChallengeMode, level = 1, retry = false) {
  motion.cancel();
  if (mode === 'classic') {
    challenge = null;
    game = classicGame;
  } else {
    const id = mode === 'daily' ? dayKey() : String(level);
    const previous = runFor(progress, mode, id);
    challenge = !retry && previous?.outcome === 'playing' ? previous : mode === 'daily' ? createDailyRun(id) : createGoalRun(level);
    game = challenge.game;
  }
  persist();
  render();
  board.focus({ preventScroll: true });
  checkResult();
}

function retryChallenge() {
  if (challenge) enterMode(challenge.mode, Number(challenge.id), true);
}

$('#help').addEventListener('click', () => openDialog('help'));
$('#restart').addEventListener('click', () => {
  if (!challenge) openDialog('restart');
  else if (challenge?.outcome === 'playing') openDialog('challenge-restart');
  else retryChallenge();
});
$('#undo').addEventListener('click', undoMove);
$('#stats').addEventListener('click', () => openDialog('stats'));
document.querySelector('.mode-switch')!.addEventListener('click', event => {
  const button = (event.target as HTMLElement).closest<HTMLButtonElement>('[data-mode]');
  if (!button) return;
  const requested = button.dataset.mode as 'classic' | ChallengeMode;
  if (requested === 'goals') { openDialog('goals'); return; }
  enterMode(requested);
});
$('.direction-pad').addEventListener('click', event => {
  const button = (event.target as HTMLElement).closest<HTMLButtonElement>('[data-direction]');
  if (button) play(button.dataset.direction as Direction);
});
content.addEventListener('click', event => {
  const target = (event.target as HTMLElement).closest<HTMLButtonElement>('[data-dialog], [data-action]');
  if (!target) return;
  const action = target.dataset.dialog ?? target.dataset.action;
  if (!action) return;
  if (action === 'close') { closeDialog(); render(); return; }
  if (action === 'goal-start') {
    const level = Number(target.dataset.level);
    if (level > progress.goalUnlocked) return;
    closeDialog(); enterMode('goals', level); return;
  }
  closeDialog();
  if (action === 'continue') { game = continueGame(game); persist(); render('2048 只是起点。继续，看看下一块。'); checkResult(); }
  if (action === 'new') { game = createGame(); persist(); render('新的开始，向任意方向试试。'); }
  if (action === 'undo') undoMove();
  if (action === 'retry' || action === 'challenge-restart') retryChallenge();
  if (action === 'next-goal' && challenge) enterMode('goals', Number(challenge.id) + 1);
  board.focus({ preventScroll: true });
});
challengeCard.addEventListener('click', event => {
  if ((event.target as HTMLElement).closest('.challenge-pick')) openDialog(challenge?.mode === 'daily' ? 'stats' : 'goals');
});
dialog.addEventListener('keydown', event => {
  if (event.key !== 'Tab') return;
  const controls = Array.from(dialog.querySelectorAll<HTMLButtonElement>('button:not(:disabled)'));
  const first = controls[0]; const last = controls.at(-1);
  if (!first || !last) return;
  if (event.shiftKey && (document.activeElement === first || !dialog.contains(document.activeElement))) { event.preventDefault(); last.focus(); }
  else if (!event.shiftKey && (document.activeElement === last || !dialog.contains(document.activeElement))) { event.preventDefault(); first.focus(); }
});
dialog.addEventListener('cancel', event => {
  if (['won', 'over', 'challenge-won', 'challenge-failed'].includes(dialogKind)) event.preventDefault();
  else { event.preventDefault(); closeDialog(); render(); }
});

document.addEventListener('keydown', event => {
  if (dialog.open || !(event.target instanceof HTMLElement) || !event.target.closest('.game') ||
    event.altKey || event.ctrlKey || event.metaKey || event.target.matches('input, textarea, select, [contenteditable]')) return;
  const map: Record<string, Direction> = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down' };
  if (map[event.key]) { event.preventDefault(); play(map[event.key]); }
});

let pointer: { id: number; x: number; y: number } | null = null;
board.addEventListener('pointerdown', event => {
  if (!event.isPrimary || event.button !== 0 || dialog.open) return;
  board.focus({ preventScroll: true }); pointer = { id: event.pointerId, x: event.clientX, y: event.clientY }; board.setPointerCapture(event.pointerId);
});
board.addEventListener('pointerup', event => {
  if (!pointer || pointer.id !== event.pointerId) return;
  const dx = event.clientX - pointer.x; const dy = event.clientY - pointer.y; pointer = null;
  if (Math.max(Math.abs(dx), Math.abs(dy)) < 24) return;
  if (Math.abs(dx) > Math.abs(dy) * 1.15) play(dx > 0 ? 'right' : 'left');
  else if (Math.abs(dy) > Math.abs(dx) * 1.15) play(dy > 0 ? 'down' : 'up');
});
board.addEventListener('pointercancel', () => { pointer = null; });
board.addEventListener('lostpointercapture', () => { pointer = null; });
function settlePresentation() { motion.cancel(); if (!refreshDay()) checkResult(); }
window.addEventListener('resize', settlePresentation);
document.addEventListener('visibilitychange', settlePresentation);
window.addEventListener('pagehide', () => motion.cancel());
motion.preference.addEventListener('change', settlePresentation);

function refreshDay() {
  if (challenge?.mode !== 'daily' || challenge.id === dayKey()) return false;
  if (dialog.open) closeDialog();
  enterMode('daily');
  return true;
}
window.setInterval(refreshDay, 1000);

persist(); render(saved.current ? '欢迎回来，接着上次的灵感。' : '新的开始，向任意方向试试。'); checkResult();
