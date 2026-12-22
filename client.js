const isStaticHost = window.location.hostname.endsWith('.github.io') || typeof io !== 'function';
const socket = isStaticHost ? null : io();
let localAiTimer = null;

function clearLocalAiTimer() {
  if (localAiTimer) {
    clearTimeout(localAiTimer);
    localAiTimer = null;
  }
}

function scheduleLocalAiMove(hadCrash) {
  if (!state || state.mode !== 'ai' || state.gameOver || state.currentPlayer !== 'B') return;
  clearLocalAiTimer();
  const delay = hadCrash ? 1450 : 850;
  localAiTimer = setTimeout(() => {
    localAiTimer = null;
    if (!state || state.gameOver || state.currentPlayer !== 'B') return;
    const next = window.BlockShiftEngine.cloneState(state);
    const move = window.BlockShiftEngine.chooseAIMove(next);
    if (!move) return;
    const result = window.BlockShiftEngine.executeMove(next, move.type, move.value, 'B');
    if (!result) return;
    render(next, {
      type: move.type,
      value: move.value,
      player: 'B',
      crashInfo: result.crashInfo
    });
  }, delay);
}

function startLocalGame(mode, aiDifficulty = 'normal') {
  clearLocalAiTimer();
  const st = window.BlockShiftEngine.defaultState(mode, aiDifficulty);
  enterGame({
    roomCode: mode === 'ai' ? 'AI' : 'LOCAL',
    player: 'A',
    state: st
  });
}

function restartLocalGame() {
  if (!state) return;
  startLocalGame(state.mode, state.aiDifficulty || 'normal');
}

// DOM elements
const lobby = document.getElementById('lobby');
const game = document.getElementById('game');
const board = document.getElementById('board');
const roomLabel = document.getElementById('roomLabel');
const roomBadge = document.getElementById('roomBadge');
const copyHint = document.getElementById('copyHint');
const turnLabel = document.getElementById('turnLabel');
const statusEl = document.getElementById('status');
const lobbyInfo = document.getElementById('lobbyInfo');

const cardA = document.getElementById('cardA');
const cardB = document.getElementById('cardB');
const nameA = document.getElementById('nameA');
const nameB = document.getElementById('nameB');

const aiModeBtn = document.getElementById('aiMode');
const localModeBtn = document.getElementById('localMode');
const createRoomBtn = document.getElementById('createRoom');
const joinRoomBtn = document.getElementById('joinRoom');
const roomCodeInput = document.getElementById('roomCode');

const backToLobbyBtn = document.getElementById('backToLobby');
const restartBtn = document.getElementById('restartBtn');
const soundToggleBtn = document.getElementById('soundToggle');
const lobbySoundBtn = document.getElementById('lobbySoundBtn');
const rulesBtn = document.getElementById('rulesBtn');
const lobbyRulesBtn = document.getElementById('lobbyRulesBtn');
const rulesOverlay = document.getElementById('rulesOverlay');
const closeRulesBtn = document.getElementById('closeRules');
const rulesGotItBtn = document.getElementById('rulesGotIt');

const gameOverOverlay = document.getElementById('gameOverOverlay');
const gameOverBadge = document.getElementById('gameOverBadge');
const gameOverTitle = document.getElementById('gameOverTitle');
const gameOverSub = document.getElementById('gameOverSub');
const gameOverRestartBtn = document.getElementById('gameOverRestart');
const gameOverLobbyBtn = document.getElementById('gameOverLobby');

// Game state
let myPlayer = null;
let currentRoom = null;
let state = null;
let isAnimating = false;
let selectedDifficulty = 'normal';

// Board geometry (responsive)
let CELL = 46;
let CELL_GAP = 4;
let BLOCK_PAD = 5;
let BLOCK_GAP = 10;
let BOARD_PAD = 4;
let BLOCK_SIZE = 0;
let TOTAL_BOARD = 0;

const SHIFT_MS = 360;
const ROT_LIFT_MS = 130;
const ROT_TURN_MS = 260;
const ROT_SETTLE_MS = 110;

function computeBoardMetrics() {
  const vw = window.innerWidth;
  if (vw <= 420) {
    CELL = 30;
    CELL_GAP = 3;
    BLOCK_PAD = 4;
    BLOCK_GAP = 6;
    BOARD_PAD = 2;
  } else if (vw <= 540) {
    CELL = 36;
    CELL_GAP = 3;
    BLOCK_PAD = 4;
    BLOCK_GAP = 8;
    BOARD_PAD = 3;
  } else {
    CELL = 46;
    CELL_GAP = 4;
    BLOCK_PAD = 5;
    BLOCK_GAP = 10;
    BOARD_PAD = 4;
  }
  BLOCK_SIZE = BLOCK_PAD * 2 + CELL * 3 + CELL_GAP * 2;
  TOTAL_BOARD = BOARD_PAD * 2 + BLOCK_SIZE * 3 + BLOCK_GAP * 2;
}

computeBoardMetrics();

function blockPx(metaIdx) {
  return BOARD_PAD + metaIdx * (BLOCK_SIZE + BLOCK_GAP);
}

function cellCenterPx(absR, absC) {
  const mr = Math.floor(absR / 3);
  const mc = Math.floor(absC / 3);
  const lr = absR % 3;
  const lc = absC % 3;
  return {
    x: blockPx(mc) + BLOCK_PAD + lc * (CELL + CELL_GAP) + CELL / 2,
    y: blockPx(mr) + BLOCK_PAD + lr * (CELL + CELL_GAP) + CELL / 2
  };
}

// --- Web Audio Tabletop Sound Synthesizer ---
class SoundEngine {
  constructor() {
    this.muted = localStorage.getItem('blockshift_muted') === 'true';
    this.ctx = null;
    this.syncButtons();
  }

  ensureCtx() {
    if (this.muted) return null;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  toggle() {
    this.muted = !this.muted;
    localStorage.setItem('blockshift_muted', String(this.muted));
    this.syncButtons();
    if (!this.muted) this.click();
  }

  syncButtons() {
    soundToggleBtn.textContent = this.muted ? '🔇' : '🔊';
    lobbySoundBtn.textContent = `Sound: ${this.muted ? 'Off' : 'On'}`;
  }

  click() {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(640, now);
    osc.frequency.exponentialRampToValueAtTime(320, now + 0.045);
    gain.gain.setValueAtTime(0.08, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.05);
    osc.connect(gain).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.055);
  }

  shift() {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime;

    // Soft wooden slide resonance
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(210, now);
    osc.frequency.exponentialRampToValueAtTime(125, now + 0.14);
    gain.gain.setValueAtTime(0.11, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.15);
    osc.connect(gain).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.16);

    // Subtle tile settle click
    const tap = ctx.createOscillator();
    const tapGain = ctx.createGain();
    tap.type = 'triangle';
    tap.frequency.setValueAtTime(480, now + 0.16);
    tap.frequency.exponentialRampToValueAtTime(240, now + 0.21);
    tapGain.gain.setValueAtTime(0.001, now);
    tapGain.gain.setValueAtTime(0.07, now + 0.16);
    tapGain.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
    tap.connect(tapGain).connect(ctx.destination);
    tap.start(now + 0.16);
    tap.stop(now + 0.23);
  }

  rotate() {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime;

    const notes = [390, 520];
    notes.forEach((freq, idx) => {
      const t = now + idx * 0.09;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, t);
      osc.frequency.exponentialRampToValueAtTime(freq * 0.72, t + 0.07);
      gain.gain.setValueAtTime(0.09, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.08);
      osc.connect(gain).connect(ctx.destination);
      osc.start(t);
      osc.stop(t + 0.085);
    });
  }

  crash() {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime;

    // Low knock impact
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(170, now);
    osc.frequency.exponentialRampToValueAtTime(46, now + 0.22);
    gain.gain.setValueAtTime(0.24, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
    osc.connect(gain).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.25);

    // Ceramic clack overtone
    const ping = ctx.createOscillator();
    const pingGain = ctx.createGain();
    ping.type = 'triangle';
    ping.frequency.setValueAtTime(920, now);
    ping.frequency.exponentialRampToValueAtTime(340, now + 0.12);
    pingGain.gain.setValueAtTime(0.1, now);
    pingGain.gain.exponentialRampToValueAtTime(0.001, now + 0.13);
    ping.connect(pingGain).connect(ctx.destination);
    ping.start(now);
    ping.stop(now + 0.14);
  }

  invalid() {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(150, now);
    osc.frequency.exponentialRampToValueAtTime(110, now + 0.09);
    gain.gain.setValueAtTime(0.09, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
    osc.connect(gain).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.11);
  }

  win() {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    const chord = [523.25, 659.25, 783.99, 987.77, 1046.5];
    chord.forEach((freq, i) => {
      const t = now + i * 0.085;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(0.11, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.36);
      osc.connect(gain).connect(ctx.destination);
      osc.start(t);
      osc.stop(t + 0.38);
    });
  }
}

const sound = new SoundEngine();

// --- Helpers ---
function getBoundaryBlocked(st, p) {
  const cur = p === 'A' ? st.playerA : st.playerB;
  const { mr, mc } = st.blockPos[cur.blockId];
  const blocked = new Set();
  if (mr === 0) blocked.add('up');
  if (mr === 2) blocked.add('down');
  if (mc === 0) blocked.add('left');
  if (mc === 2) blocked.add('right');
  return blocked;
}

function canControl(st) {
  if (!st || st.gameOver || isAnimating) return false;
  if (st.mode === 'online') {
    return st.playerCount >= 2 && st.currentPlayer === myPlayer;
  }
  if (st.mode === 'ai') {
    return st.currentPlayer === 'A';
  }
  return true; // local mode
}

function findTokenEl(st, p) {
  const info = p === 'A' ? st.playerA : st.playerB;
  const blockEl = document.getElementById(`block-${info.blockId}`);
  if (!blockEl) return null;
  const cells = blockEl.querySelectorAll('.cell');
  const cell = cells[info.lr * 3 + info.lc];
  return cell ? cell.querySelector('.token') : null;
}

// Build a temporary state showing the victim still at their pre-reset collision spot
function makePreCrashState(newSt, crashInfo) {
  const pre = {
    ...newSt,
    blocks: newSt.blocks.map(b => b.map(r => [...r])),
    playerA: { ...newSt.playerA },
    playerB: { ...newSt.playerB }
  };
  const victim = crashInfo.victim;
  const vInfo = victim === 'A' ? pre.playerA : pre.playerB;
  // Remove victim from reset corner
  if (pre.blocks[vInfo.blockId][vInfo.lr][vInfo.lc] === victim) {
    pre.blocks[vInfo.blockId][vInfo.lr][vInfo.lc] = null;
  }
  // Place victim at collision abs position
  const colPos = victim === 'A' ? crashInfo.posA : crashInfo.posB;
  const mr = Math.floor(colPos.r / 3);
  const mc = Math.floor(colPos.c / 3);
  const lr = colPos.r % 3;
  const lc = colPos.c % 3;
  const bid = pre.metaGrid[mr][mc];
  pre.blocks[bid][lr][lc] = victim;
  if (victim === 'A') pre.playerA = { blockId: bid, lr, lc };
  else pre.playerB = { blockId: bid, lr, lc };
  return pre;
}

// --- Rendering ---
function renderStatic(st, popInPlayer = null) {
  board.innerHTML = '';
  board.style.width = TOTAL_BOARD + 'px';
  board.style.height = TOTAL_BOARD + 'px';

  const activeObj = st.currentPlayer === 'A' ? st.playerA : st.playerB;
  const activeMeta = st.blockPos[activeObj.blockId];

  for (let bid = 0; bid < 9; bid++) {
    const { mr, mc } = st.blockPos[bid];
    const blockEl = document.createElement('div');
    const isActive = !st.gameOver && mr === activeMeta.mr && mc === activeMeta.mc;

    blockEl.className = 'block-group';
    if (isActive) {
      blockEl.classList.add(st.currentPlayer === 'A' ? 'active-a' : 'active-b');
    }
    blockEl.id = `block-${bid}`;
    blockEl.dataset.mr = mr;
    blockEl.dataset.mc = mc;
    blockEl.style.left = blockPx(mc) + 'px';
    blockEl.style.top = blockPx(mr) + 'px';
    blockEl.style.width = BLOCK_SIZE + 'px';
    blockEl.style.height = BLOCK_SIZE + 'px';
    blockEl.style.transition = `left ${SHIFT_MS}ms cubic-bezier(0.22, 1, 0.36, 1), top ${SHIFT_MS}ms cubic-bezier(0.22, 1, 0.36, 1)`;

    for (let lr = 0; lr < 3; lr++) {
      for (let lc = 0; lc < 3; lc++) {
        const absR = mr * 3 + lr;
        const absC = mc * 3 + lc;

        const cell = document.createElement('div');
        cell.className = 'cell';
        cell.style.left = (BLOCK_PAD + lc * (CELL + CELL_GAP)) + 'px';
        cell.style.top = (BLOCK_PAD + lr * (CELL + CELL_GAP)) + 'px';
        cell.style.width = CELL + 'px';
        cell.style.height = CELL + 'px';

        // Mark opposite goal corners clearly
        if (absR === 0 && absC === 0) {
          cell.classList.add('goal-a');
          const marker = document.createElement('span');
          marker.className = 'goal-marker';
          marker.textContent = '⚑';
          cell.appendChild(marker);
        } else if (absR === 8 && absC === 8) {
          cell.classList.add('goal-b');
          const marker = document.createElement('span');
          marker.className = 'goal-marker';
          marker.textContent = '⚑';
          cell.appendChild(marker);
        }

        const who = st.blocks[bid][lr][lc];
        if (who) {
          const t = document.createElement('div');
          t.className = `token ${who.toLowerCase()}`;
          if (popInPlayer === who) t.classList.add('teleport-in');
          t.textContent = who === 'B' && st.mode === 'ai' ? 'AI' : who;
          cell.appendChild(t);
        }
        blockEl.appendChild(cell);
      }
    }
    board.appendChild(blockEl);
  }
}

function animateCrashSequence(newSt, crashInfo, done) {
  const preSt = makePreCrashState(newSt, crashInfo);
  renderStatic(preSt);
  sound.crash();

  const tokenA = findTokenEl(preSt, 'A');
  const tokenB = findTokenEl(preSt, 'B');
  const victimToken = crashInfo.victim === 'A' ? tokenA : tokenB;

  const dr = crashInfo.posB.r - crashInfo.posA.r;
  const dc = crashInfo.posB.c - crashInfo.posA.c;
  const SHAKE = 8;

  if (tokenA && tokenB) {
    tokenA.style.transition = 'transform 90ms ease';
    tokenB.style.transition = 'transform 90ms ease';
    tokenA.style.transform = `translate(${dc * SHAKE}px, ${dr * SHAKE}px) scale(1.18)`;
    tokenB.style.transform = `translate(${-dc * SHAKE}px, ${-dr * SHAKE}px) scale(1.18)`;
  }

  // Spawn burst at exact collision midpoint
  const pA = cellCenterPx(crashInfo.posA.r, crashInfo.posA.c);
  const pB = cellCenterPx(crashInfo.posB.r, crashInfo.posB.c);
  const burst = document.createElement('div');
  burst.className = 'crash-burst';
  burst.textContent = '💥';
  burst.style.left = ((pA.x + pB.x) / 2) + 'px';
  burst.style.top = ((pA.y + pB.y) / 2) + 'px';
  board.appendChild(burst);

  setTimeout(() => {
    if (tokenA) tokenA.style.transform = 'translate(0, 0) scale(1)';
    if (tokenB) tokenB.style.transform = 'translate(0, 0) scale(1)';
    if (victimToken) victimToken.classList.add('teleport-out');
  }, 150);

  setTimeout(() => {
    burst.remove();
    renderStatic(newSt, crashInfo.victim);
    isAnimating = false;
    updateUI(newSt);
    done?.();
  }, 480);
}

function animateShift(oldSt, newSt, lastMove) {
  isAnimating = true;
  updateControlStates(oldSt);
  renderStatic(oldSt);
  sound.shift();

  let hasWrap = false;

  const moverInfo = lastMove.player === 'A' ? oldSt.playerA : oldSt.playerB;
  const moverBid = moverInfo.blockId;

  requestAnimationFrame(() => {
    for (let bid = 0; bid < 9; bid++) {
      const oldPos = oldSt.blockPos[bid];
      const newPos = newSt.blockPos[bid];
      if (oldPos.mr === newPos.mr && oldPos.mc === newPos.mc) continue;

      const blockEl = document.getElementById(`block-${bid}`);
      if (!blockEl) continue;

      if (bid === moverBid) {
        blockEl.style.zIndex = '8';
      }

      const dc = newPos.mc - oldPos.mc;
      const dr = newPos.mr - oldPos.mr;

      if (Math.abs(dc) > 1) {
        hasWrap = true;
        const goLeft = dc > 0 ? false : true;
        blockEl.style.left = (goLeft ? -BLOCK_SIZE : TOTAL_BOARD) + 'px';
        setTimeout(() => {
          blockEl.style.transition = 'none';
          blockEl.style.left = (goLeft ? TOTAL_BOARD : -BLOCK_SIZE) + 'px';
          requestAnimationFrame(() => {
            blockEl.style.transition = `left ${SHIFT_MS}ms cubic-bezier(0.22, 1, 0.36, 1)`;
            blockEl.style.left = blockPx(newPos.mc) + 'px';
          });
        }, SHIFT_MS * 0.65);
      } else if (Math.abs(dr) > 1) {
        hasWrap = true;
        const goUp = dr > 0 ? false : true;
        blockEl.style.top = (goUp ? -BLOCK_SIZE : TOTAL_BOARD) + 'px';
        setTimeout(() => {
          blockEl.style.transition = 'none';
          blockEl.style.top = (goUp ? TOTAL_BOARD : -BLOCK_SIZE) + 'px';
          requestAnimationFrame(() => {
            blockEl.style.transition = `top ${SHIFT_MS}ms cubic-bezier(0.22, 1, 0.36, 1)`;
            blockEl.style.top = blockPx(newPos.mr) + 'px';
          });
        }, SHIFT_MS * 0.65);
      } else {
        blockEl.style.left = blockPx(newPos.mc) + 'px';
        blockEl.style.top = blockPx(newPos.mr) + 'px';
      }
    }

    const waitMs = hasWrap ? SHIFT_MS * 1.7 + 40 : SHIFT_MS + 40;
    setTimeout(() => {
      if (lastMove.crashInfo) {
        animateCrashSequence(newSt, lastMove.crashInfo);
      } else {
        renderStatic(newSt);
        isAnimating = false;
        updateUI(newSt);
      }
    }, waitMs);
  });
}

function animateRotate(oldSt, newSt, lastMove) {
  isAnimating = true;
  updateControlStates(oldSt);
  renderStatic(oldSt);
  sound.rotate();

  const info = lastMove.player === 'A' ? oldSt.playerA : oldSt.playerB;
  const blockEl = document.getElementById(`block-${info.blockId}`);
  const angle = lastMove.value ? 90 : -90;

  if (!blockEl) {
    renderStatic(newSt);
    isAnimating = false;
    updateUI(newSt);
    return;
  }

  blockEl.classList.add('rotating');
  blockEl.style.transformOrigin = 'center center';
  blockEl.style.transition = `transform ${ROT_LIFT_MS}ms cubic-bezier(0.22, 1, 0.36, 1)`;

  requestAnimationFrame(() => {
    blockEl.style.transform = 'scale(1.07)';

    setTimeout(() => {
      blockEl.style.transition = `transform ${ROT_TURN_MS}ms cubic-bezier(0.34, 1.2, 0.64, 1)`;
      blockEl.style.transform = `scale(1.07) rotate(${angle}deg)`;

      setTimeout(() => {
        blockEl.style.transition = `transform ${ROT_SETTLE_MS}ms ease-out`;
        blockEl.style.transform = `scale(1) rotate(${angle}deg)`;

        // Seamlessly swap to rotated static state at 0deg (no reverse jump!)
        setTimeout(() => {
          if (lastMove.crashInfo) {
            animateCrashSequence(newSt, lastMove.crashInfo);
          } else {
            renderStatic(newSt);
            isAnimating = false;
            updateUI(newSt);
          }
        }, ROT_SETTLE_MS + 15);
      }, ROT_TURN_MS + 10);
    }, ROT_LIFT_MS + 10);
  });
}

// --- UI State Updates ---
function updateControlStates(st) {
  const allowed = canControl(st);
  const blocked = st ? getBoundaryBlocked(st, st.currentPlayer) : new Set();

  document.querySelectorAll('[data-dir]').forEach(btn => {
    btn.disabled = !allowed || blocked.has(btn.dataset.dir);
  });
  document.querySelectorAll('[data-rot]').forEach(btn => {
    btn.disabled = !allowed;
  });
}

function updateUI(st) {
  if (!st) return;

  // Top bar room badge
  if (st.mode === 'online') {
    roomBadge.classList.remove('hidden');
    roomLabel.textContent = currentRoom || '-';
  } else {
    roomBadge.classList.add('hidden');
  }

  turnLabel.textContent = st.turnCount;

  // Player cards
  if (st.mode === 'ai') {
    nameA.textContent = 'You (A)';
    const diffLabel = st.aiDifficulty.charAt(0).toUpperCase() + st.aiDifficulty.slice(1);
    nameB.textContent = `AI Bot · ${diffLabel}`;
  } else if (st.mode === 'local') {
    nameA.textContent = 'Player A';
    nameB.textContent = 'Player B';
  } else {
    nameA.textContent = myPlayer === 'A' ? 'Player A (You)' : 'Player A';
    nameB.textContent = myPlayer === 'B' ? 'Player B (You)' : 'Player B';
  }

  cardA.classList.toggle('active-a', !st.gameOver && st.currentPlayer === 'A');
  cardB.classList.toggle('active-b', !st.gameOver && st.currentPlayer === 'B');

  // Status banner
  if (st.gameOver) {
    const w = st.winner || st.currentPlayer;
    const winnerText =
      st.mode === 'ai'
        ? (w === 'A' ? 'You win!' : 'AI Bot wins!')
        : `Player ${w} wins!`;
    statusEl.textContent = `🏆 ${winnerText}`;

    gameOverBadge.textContent = st.mode === 'ai' && w === 'B' ? '🤖' : '🏆';
    gameOverTitle.textContent =
      st.mode === 'ai'
        ? (w === 'A' ? 'You Win!' : 'AI Wins!')
        : `Player ${w} Wins!`;
    gameOverSub.textContent = `Reached the target corner in ${st.turnCount} turns.`;
    gameOverOverlay.classList.remove('hidden');
    sound.win();
  } else {
    gameOverOverlay.classList.add('hidden');
    if (st.mode === 'online' && st.playerCount < 2) {
      statusEl.textContent = `Waiting for opponent to join (${st.playerCount}/2)...`;
    } else if (st.mode === 'ai') {
      statusEl.textContent = st.currentPlayer === 'A' ? 'Your turn — Shift or Rotate' : 'AI is thinking...';
    } else if (st.mode === 'local') {
      statusEl.textContent = `Player ${st.currentPlayer}'s turn`;
    } else {
      statusEl.textContent =
        st.currentPlayer === myPlayer
          ? `Your turn (Player ${myPlayer})`
          : `Waiting for Player ${st.currentPlayer}...`;
    }
  }

  updateControlStates(st);
}

function render(newSt, lastMove) {
  if (!newSt) return;
  const oldSt = state;
  state = newSt;

  if (lastMove?.type === 'restart') {
    isAnimating = false;
    gameOverOverlay.classList.add('hidden');
    renderStatic(newSt);
    updateUI(newSt);
    return;
  }

  if (lastMove?.type === 'shift' && oldSt) {
    animateShift(oldSt, newSt, lastMove);
  } else if (lastMove?.type === 'rotate' && oldSt) {
    animateRotate(oldSt, newSt, lastMove);
  } else {
    isAnimating = false;
    renderStatic(newSt);
    updateUI(newSt);
  }
}

function enterGame(res) {
  currentRoom = res.roomCode;
  myPlayer = res.player;
  state = res.state;
  isAnimating = false;
  lobbyInfo.textContent = '';
  lobby.classList.add('hidden');
  game.classList.remove('hidden');
  gameOverOverlay.classList.add('hidden');
  renderStatic(state);
  updateUI(state);
}

function returnToLobby() {
  sound.click();
  clearLocalAiTimer();
  if (socket) socket.emit('leave-room');
  currentRoom = null;
  myPlayer = null;
  state = null;
  isAnimating = false;
  gameOverOverlay.classList.add('hidden');
  game.classList.add('hidden');
  lobby.classList.remove('hidden');
  lobbyInfo.textContent = '';
}

// --- Hover Previews ---
function clearPreview() {
  document.querySelectorAll('.block-group.preview-highlight').forEach(el => {
    el.classList.remove('preview-highlight');
  });
}

function previewShift(dir) {
  clearPreview();
  if (!canControl(state)) return;
  const cur = state.currentPlayer === 'A' ? state.playerA : state.playerB;
  const { mr, mc } = state.blockPos[cur.blockId];

  document.querySelectorAll('.block-group').forEach(el => {
    const emr = Number(el.dataset.mr);
    const emc = Number(el.dataset.mc);
    if (dir === 'up' && emc === mc && emr <= mr) {
      el.classList.add('preview-highlight');
    } else if (dir === 'down' && emc === mc && emr >= mr) {
      el.classList.add('preview-highlight');
    } else if (dir === 'left' && emr === mr && emc <= mc) {
      el.classList.add('preview-highlight');
    } else if (dir === 'right' && emr === mr && emc >= mc) {
      el.classList.add('preview-highlight');
    }
  });
}

// --- Actions ---
function sendMove(type, value) {
  if (!canControl(state)) return;
  clearPreview();
  if (!socket) {
    const activePlayer = state.mode === 'local' ? state.currentPlayer : myPlayer;
    const next = window.BlockShiftEngine.cloneState(state);
    const result = window.BlockShiftEngine.executeMove(next, type, value, activePlayer);
    if (!result) {
      sound.invalid();
      statusEl.textContent = 'Cannot push past board edge.';
      return;
    }
    render(next, {
      type,
      value,
      player: activePlayer,
      crashInfo: result.crashInfo
    });
    if (next.mode === 'ai' && !next.gameOver) {
      scheduleLocalAiMove(Boolean(result.crashInfo));
    }
    return;
  }
  socket.emit('move', { type, value }, res => {
    if (!res?.ok) {
      sound.invalid();
      if (res?.error) statusEl.textContent = res.error;
    }
  });
}

// --- Event Listeners ---
document.querySelectorAll('.pill[data-diff]').forEach(pill => {
  pill.addEventListener('click', () => {
    sound.click();
    selectedDifficulty = pill.dataset.diff;
    document.querySelectorAll('.pill[data-diff]').forEach(p => p.classList.remove('active'));
    pill.classList.add('active');
  });
});

aiModeBtn.addEventListener('click', () => {
  sound.click();
  if (!socket) {
    startLocalGame('ai', selectedDifficulty);
    return;
  }
  socket.emit('create-room', { mode: 'ai', aiDifficulty: selectedDifficulty }, res => {
    if (!res?.ok) return;
    enterGame(res);
  });
});

localModeBtn.addEventListener('click', () => {
  sound.click();
  if (!socket) {
    startLocalGame('local');
    return;
  }
  socket.emit('create-room', { mode: 'local' }, res => {
    if (!res?.ok) return;
    enterGame(res);
  });
});

if (isStaticHost) {
  const divider = document.querySelector('.divider');
  const onlinePanel = document.querySelector('.online-panel');
  if (divider) divider.classList.add('hidden');
  if (onlinePanel) onlinePanel.classList.add('hidden');
}

createRoomBtn.addEventListener('click', () => {
  if (!socket) return;
  sound.click();
  socket.emit('create-room', { mode: 'online' }, res => {
    if (!res?.ok) return;
    enterGame(res);
  });
});

function attemptJoin() {
  if (!socket) return;
  const code = roomCodeInput.value.trim().toUpperCase();
  if (!code) {
    lobbyInfo.textContent = 'Please enter a 6-character room code.';
    sound.invalid();
    return;
  }
  sound.click();
  socket.emit('join-room', { roomCode: code }, res => {
    if (!res?.ok) {
      lobbyInfo.textContent = res?.error || 'Unable to join room.';
      sound.invalid();
      return;
    }
    enterGame(res);
  });
}

joinRoomBtn.addEventListener('click', attemptJoin);
roomCodeInput.addEventListener('keydown', e => {
  if (e.key === 'Enter') attemptJoin();
});

roomBadge.addEventListener('click', () => {
  if (!currentRoom) return;
  sound.click();
  navigator.clipboard?.writeText(currentRoom).then(() => {
    copyHint.textContent = 'Copied!';
    setTimeout(() => { copyHint.textContent = 'Copy'; }, 1500);
  }).catch(() => {});
});

document.querySelectorAll('[data-dir]').forEach(btn => {
  btn.addEventListener('click', () => sendMove('shift', btn.dataset.dir));
  btn.addEventListener('mouseenter', () => previewShift(btn.dataset.dir));
  btn.addEventListener('mouseleave', clearPreview);
});

document.querySelectorAll('[data-rot]').forEach(btn => {
  btn.addEventListener('click', () => sendMove('rotate', btn.dataset.rot === 'cw'));
});

restartBtn.addEventListener('click', () => {
  sound.click();
  if (!socket) restartLocalGame();
  else socket.emit('restart');
});

gameOverRestartBtn.addEventListener('click', () => {
  sound.click();
  if (!socket) restartLocalGame();
  else socket.emit('restart');
});

backToLobbyBtn.addEventListener('click', returnToLobby);
gameOverLobbyBtn.addEventListener('click', returnToLobby);

// Sound & Rules modals
soundToggleBtn.addEventListener('click', () => sound.toggle());
lobbySoundBtn.addEventListener('click', () => sound.toggle());

function openRules() {
  sound.click();
  rulesOverlay.classList.remove('hidden');
}
function closeRules() {
  sound.click();
  rulesOverlay.classList.add('hidden');
}

rulesBtn.addEventListener('click', openRules);
lobbyRulesBtn.addEventListener('click', openRules);
closeRulesBtn.addEventListener('click', closeRules);
rulesGotItBtn.addEventListener('click', closeRules);
rulesOverlay.addEventListener('click', e => {
  if (e.target === rulesOverlay) closeRules();
});

// Keyboard shortcuts
window.addEventListener('keydown', e => {
  if (game.classList.contains('hidden')) return;
  if (!rulesOverlay.classList.contains('hidden')) {
    if (e.key === 'Escape') closeRules();
    return;
  }
  if (document.activeElement && ['INPUT', 'TEXTAREA'].includes(document.activeElement.tagName)) {
    return;
  }

  const key = e.key.toLowerCase();
  if (key === 'arrowup' || key === 'w') { e.preventDefault(); sendMove('shift', 'up'); }
  else if (key === 'arrowdown' || key === 's') { e.preventDefault(); sendMove('shift', 'down'); }
  else if (key === 'arrowleft' || key === 'a') { e.preventDefault(); sendMove('shift', 'left'); }
  else if (key === 'arrowright' || key === 'd') { e.preventDefault(); sendMove('shift', 'right'); }
  else if (key === 'q') { e.preventDefault(); sendMove('rotate', false); }
  else if (key === 'e') { e.preventDefault(); sendMove('rotate', true); }
});

// Responsive resize re-render
let resizeTimer = null;
window.addEventListener('resize', () => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => {
    computeBoardMetrics();
    if (state && !isAnimating && !game.classList.contains('hidden')) {
      renderStatic(state);
    }
  }, 120);
});

// Socket listeners (only when running on Node.js multiplayer server)
if (socket) {
  socket.on('room-data', payload => {
    if (!payload || payload.roomCode !== currentRoom) return;
    render(payload.state, payload.lastMove);
  });

  socket.on('opponent-left', payload => {
    if (!payload || payload.roomCode !== currentRoom || !state) return;
    state.playerCount = payload.playerCount;
    updateUI(state);
    statusEl.textContent = 'Opponent disconnected. Waiting for someone to rejoin...';
  });
}
