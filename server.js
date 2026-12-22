const express = require('express');
const http = require('http');
const path = require('path');
const { Server } = require('socket.io');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

app.use(express.static(__dirname));

app.get(['/apple-touch-icon.png', '/apple-touch-icon-precomposed.png'], (req, res) => {
  res.sendFile(path.join(__dirname, 'icons', 'apple-touch-icon.png'));
});

app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'index.html'));
});

// roomCode -> { state, players: { A: socketId|null, B: socketId|null }, aiTimer: Timeout|null }
const rooms = new Map();

function makeRoomCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 6; i++) {
    code += chars[Math.floor(Math.random() * chars.length)];
  }
  return code;
}

function defaultState(mode = 'online', aiDifficulty = 'normal') {
  const blocks = Array.from({ length: 9 }, () => [
    [null, null, null],
    [null, null, null],
    [null, null, null]
  ]);
  blocks[8][2][2] = 'A';
  blocks[0][0][0] = 'B';
  return {
    metaGrid: [
      [0, 1, 2],
      [3, 4, 5],
      [6, 7, 8]
    ],
    blockPos: {
      0: { mr: 0, mc: 0 }, 1: { mr: 0, mc: 1 }, 2: { mr: 0, mc: 2 },
      3: { mr: 1, mc: 0 }, 4: { mr: 1, mc: 1 }, 5: { mr: 1, mc: 2 },
      6: { mr: 2, mc: 0 }, 7: { mr: 2, mc: 1 }, 8: { mr: 2, mc: 2 }
    },
    blocks,
    playerA: { blockId: 8, lr: 2, lc: 2 },
    playerB: { blockId: 0, lr: 0, lc: 0 },
    currentPlayer: 'A',
    turnCount: 1,
    gameOver: false,
    winner: null,
    mode, // 'online' | 'local' | 'ai'
    localMode: mode === 'local',
    aiDifficulty, // 'easy' | 'normal' | 'hard'
    playerCount: mode === 'online' ? 1 : 2
  };
}

function cloneState(state) {
  return {
    metaGrid: state.metaGrid.map(row => [...row]),
    blockPos: Object.fromEntries(
      Object.entries(state.blockPos).map(([k, v]) => [k, { mr: v.mr, mc: v.mc }])
    ),
    blocks: state.blocks.map(b => b.map(r => [...r])),
    playerA: { ...state.playerA },
    playerB: { ...state.playerB },
    currentPlayer: state.currentPlayer,
    turnCount: state.turnCount,
    gameOver: state.gameOver,
    winner: state.winner,
    mode: state.mode,
    localMode: state.localMode,
    aiDifficulty: state.aiDifficulty,
    playerCount: state.playerCount
  };
}

function getPlayer(state, p) {
  return p === 'A' ? state.playerA : state.playerB;
}

function absPos(state, p) {
  const info = getPlayer(state, p);
  const meta = state.blockPos[info.blockId];
  return { r: meta.mr * 3 + info.lr, c: meta.mc * 3 + info.lc };
}

function getBoundaryBlocked(state, p) {
  const cur = getPlayer(state, p);
  const { mr, mc } = state.blockPos[cur.blockId];
  const blocked = new Set();
  if (mr === 0) blocked.add('up');
  if (mr === 2) blocked.add('down');
  if (mc === 0) blocked.add('left');
  if (mc === 2) blocked.add('right');
  return blocked;
}

function rotMat(mat, cw) {
  const r = [
    [null, null, null],
    [null, null, null],
    [null, null, null]
  ];
  for (let i = 0; i < 3; i++) {
    for (let j = 0; j < 3; j++) {
      r[cw ? j : 2 - j][cw ? 2 - i : i] = mat[i][j];
    }
  }
  return r;
}

function pushLine(arr, startIdx, step) {
  const res = [...arr];
  const edgeIdx = step === -1 ? 0 : 2;
  const pushedOff = arr[edgeIdx];

  if (step === -1) {
    for (let i = 0; i < startIdx; i++) {
      res[i] = arr[i + 1];
    }
  } else {
    for (let i = 2; i > startIdx; i--) {
      res[i] = arr[i - 1];
    }
  }
  res[startIdx] = pushedOff;
  return res;
}

// Fixed: updates BOTH players if both reside in the rotated block
function applyRotate(state, cw, p) {
  const cur = getPlayer(state, p);
  const bid = cur.blockId;
  const nm = rotMat(state.blocks[bid], cw);
  state.blocks[bid] = nm;

  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 3; c++) {
      if (nm[r][c] === 'A') {
        state.playerA.blockId = bid;
        state.playerA.lr = r;
        state.playerA.lc = c;
      } else if (nm[r][c] === 'B') {
        state.playerB.blockId = bid;
        state.playerB.lr = r;
        state.playerB.lc = c;
      }
    }
  }
}

function applyShift(state, dir, p) {
  const cur = getPlayer(state, p);
  const { mr, mc } = state.blockPos[cur.blockId];

  if (dir === 'up' || dir === 'down') {
    const col = [state.metaGrid[0][mc], state.metaGrid[1][mc], state.metaGrid[2][mc]];
    const sh = pushLine(col, mr, dir === 'up' ? -1 : 1);
    for (let i = 0; i < 3; i++) {
      state.metaGrid[i][mc] = sh[i];
      state.blockPos[sh[i]] = { mr: i, mc };
    }
  } else {
    const row = [...state.metaGrid[mr]];
    const sh = pushLine(row, mc, dir === 'left' ? -1 : 1);
    for (let i = 0; i < 3; i++) {
      state.metaGrid[mr][i] = sh[i];
      state.blockPos[sh[i]] = { mr, mc: i };
    }
  }
}

// Fixed: avoids overwriting the other player if home cell happens to be occupied
function resetPlayer(state, p) {
  const playerObj = getPlayer(state, p);
  if (state.blocks[playerObj.blockId][playerObj.lr][playerObj.lc] === p) {
    state.blocks[playerObj.blockId][playerObj.lr][playerObj.lc] = null;
  }

  const targetBid = p === 'A' ? state.metaGrid[2][2] : state.metaGrid[0][0];
  const preferredOrder =
    p === 'A'
      ? [[2, 2], [2, 1], [1, 2], [1, 1], [2, 0], [0, 2], [1, 0], [0, 1], [0, 0]]
      : [[0, 0], [0, 1], [1, 0], [1, 1], [0, 2], [2, 0], [1, 2], [2, 1], [2, 2]];

  let placed = false;
  for (const [lr, lc] of preferredOrder) {
    if (!state.blocks[targetBid][lr][lc]) {
      state.blocks[targetBid][lr][lc] = p;
      if (p === 'A') state.playerA = { blockId: targetBid, lr, lc };
      else state.playerB = { blockId: targetBid, lr, lc };
      placed = true;
      break;
    }
  }
  if (!placed) {
    const [lr, lc] = p === 'A' ? [2, 2] : [0, 0];
    state.blocks[targetBid][lr][lc] = p;
    if (p === 'A') state.playerA = { blockId: targetBid, lr, lc };
    else state.playerB = { blockId: targetBid, lr, lc };
  }
}

function afterMove(state, mover) {
  const pa = absPos(state, 'A');
  const pb = absPos(state, 'B');

  const aWins = pa.r === 0 && pa.c === 0;
  const bWins = pb.r === 8 && pb.c === 8;

  if (aWins || bWins) {
    let winner = null;
    if (aWins && bWins) winner = mover;
    else winner = aWins ? 'A' : 'B';
    state.gameOver = true;
    state.winner = winner;
    return { winner, crashInfo: null };
  }

  let crashInfo = null;
  const dist = Math.abs(pa.r - pb.r) + Math.abs(pa.c - pb.c);
  if (dist === 1) {
    const passive = mover === 'A' ? 'B' : 'A';
    crashInfo = {
      victim: passive,
      mover,
      posA: { ...pa },
      posB: { ...pb }
    };
    resetPlayer(state, passive);
  }

  state.currentPlayer = state.currentPlayer === 'A' ? 'B' : 'A';
  if (state.currentPlayer === 'A') state.turnCount += 1;
  return { winner: null, crashInfo };
}

function executeMove(state, type, value, activePlayer) {
  if (type === 'rotate') {
    if (typeof value !== 'boolean') return null;
    applyRotate(state, value, activePlayer);
  } else if (type === 'shift') {
    if (!['up', 'down', 'left', 'right'].includes(value)) return null;
    const blocked = getBoundaryBlocked(state, activePlayer);
    if (blocked.has(value)) return null;
    applyShift(state, value, activePlayer);
  } else {
    return null;
  }
  return afterMove(state, activePlayer);
}

// --- AI Engine (Player B) ---

function getLegalMoves(state, p) {
  const moves = [
    { type: 'rotate', value: true },
    { type: 'rotate', value: false }
  ];
  const blocked = getBoundaryBlocked(state, p);
  for (const dir of ['up', 'down', 'left', 'right']) {
    if (!blocked.has(dir)) moves.push({ type: 'shift', value: dir });
  }
  return moves;
}

function evaluateState(state) {
  if (state.gameOver) {
    if (state.winner === 'B') return 10000;
    if (state.winner === 'A') return -10000;
  }
  const pa = absPos(state, 'A');
  const pb = absPos(state, 'B');

  const distB = (8 - pb.r) + (8 - pb.c); // B wants (8,8)
  const distA = pa.r + pa.c;             // A wants (0,0)

  // Encourage B to approach (8,8) and keep A far from (0,0)
  let score = (16 - distB) * 32 - (16 - distA) * 30;

  // Bonus for being inside the target meta-row/col
  const metaB = state.blockPos[state.playerB.blockId];
  const metaA = state.blockPos[state.playerA.blockId];
  if (metaB.mr === 2 && metaB.mc === 2) score += 25;
  if (metaA.mr === 0 && metaA.mc === 0) score -= 28;

  return score;
}

function minimax(state, depth, alpha, beta, maximizing) {
  if (depth === 0 || state.gameOver) {
    return evaluateState(state);
  }
  const player = maximizing ? 'B' : 'A';
  const moves = getLegalMoves(state, player);

  if (maximizing) {
    let best = -Infinity;
    for (const m of moves) {
      const next = cloneState(state);
      executeMove(next, m.type, m.value, player);
      const val = minimax(next, depth - 1, alpha, beta, false);
      if (val > best) best = val;
      if (val > alpha) alpha = val;
      if (beta <= alpha) break;
    }
    return best;
  } else {
    let best = Infinity;
    for (const m of moves) {
      const next = cloneState(state);
      executeMove(next, m.type, m.value, player);
      const val = minimax(next, depth - 1, alpha, beta, true);
      if (val < best) best = val;
      if (val < beta) beta = val;
      if (beta <= alpha) break;
    }
    return best;
  }
}

function chooseAIMove(state) {
  const moves = getLegalMoves(state, 'B');
  if (moves.length === 0) return null;

  const difficulty = state.aiDifficulty || 'normal';

  // Easy: 45% random legal move, 55% 1-ply greedy
  if (difficulty === 'easy' && Math.random() < 0.45) {
    return moves[Math.floor(Math.random() * moves.length)];
  }

  const depth = difficulty === 'hard' ? 3 : difficulty === 'normal' ? 2 : 1;

  let bestScore = -Infinity;
  let bestMoves = [];

  for (const m of moves) {
    const next = cloneState(state);
    executeMove(next, m.type, m.value, 'B');
    // Immediate win shortcut
    if (next.gameOver && next.winner === 'B') return m;

    const score = minimax(next, depth - 1, -Infinity, Infinity, false);
    if (score > bestScore) {
      bestScore = score;
      bestMoves = [m];
    } else if (score === bestScore) {
      bestMoves.push(m);
    }
  }

  return bestMoves[Math.floor(Math.random() * bestMoves.length)];
}

function clearAITimer(room) {
  if (room?.aiTimer) {
    clearTimeout(room.aiTimer);
    room.aiTimer = null;
  }
}

function scheduleAIMove(roomCode, hadCrash) {
  const room = rooms.get(roomCode);
  if (!room) return;
  const { state } = room;
  if (state.mode !== 'ai' || state.gameOver || state.currentPlayer !== 'B') return;

  clearAITimer(room);
  const delay = hadCrash ? 1450 : 850;

  room.aiTimer = setTimeout(() => {
    const activeRoom = rooms.get(roomCode);
    if (!activeRoom) return;
    activeRoom.aiTimer = null;
    const st = activeRoom.state;
    if (st.gameOver || st.currentPlayer !== 'B') return;

    const move = chooseAIMove(st);
    if (!move) return;

    const result = executeMove(st, move.type, move.value, 'B');
    if (!result) return;

    io.to(roomCode).emit('room-data', {
      roomCode,
      state: st,
      lastMove: {
        type: move.type,
        value: move.value,
        player: 'B',
        crashInfo: result.crashInfo
      }
    });
  }, delay);
}

function leaveCurrentRoom(socket) {
  const roomCode = socket.data.room;
  if (!roomCode) return;

  const room = rooms.get(roomCode);
  socket.leave(roomCode);
  socket.data.room = null;
  socket.data.player = null;

  if (!room) return;

  if (room.players.A === socket.id) room.players.A = null;
  if (room.players.B === socket.id) room.players.B = null;

  const remaining = [room.players.A, room.players.B].filter(Boolean).length;
  if (remaining === 0) {
    clearAITimer(room);
    rooms.delete(roomCode);
  } else {
    room.state.playerCount = remaining;
    io.to(roomCode).emit('opponent-left', { roomCode, playerCount: remaining });
  }
}

io.on('connection', socket => {
  socket.on('create-room', ({ local, mode, aiDifficulty } = {}, cb) => {
    leaveCurrentRoom(socket);

    const resolvedMode = mode || (local ? 'local' : 'online');
    const validDifficulty = ['easy', 'normal', 'hard'].includes(aiDifficulty)
      ? aiDifficulty
      : 'normal';

    let code = makeRoomCode();
    while (rooms.has(code)) code = makeRoomCode();

    const state = defaultState(resolvedMode, validDifficulty);
    rooms.set(code, {
      state,
      players: { A: socket.id, B: null },
      aiTimer: null
    });

    socket.join(code);
    socket.data.room = code;
    socket.data.player = 'A';

    cb?.({ ok: true, roomCode: code, player: 'A', state });
    io.to(code).emit('room-data', { roomCode: code, state, lastMove: null });
  });

  socket.on('join-room', ({ roomCode } = {}, cb) => {
    const code = String(roomCode || '').toUpperCase().trim();
    const room = rooms.get(code);

    if (!room) {
      return cb?.({ ok: false, error: 'Room not found. Check the code and try again.' });
    }
    if (room.state.mode !== 'online') {
      return cb?.({ ok: false, error: 'That room is not an online multiplayer room.' });
    }
    if (room.players.A && room.players.B) {
      return cb?.({ ok: false, error: 'Room is already full (2/2 players).' });
    }

    leaveCurrentRoom(socket);

    const assignedPlayer = !room.players.A ? 'A' : 'B';
    room.players[assignedPlayer] = socket.id;
    room.state.playerCount = [room.players.A, room.players.B].filter(Boolean).length;

    socket.join(code);
    socket.data.room = code;
    socket.data.player = assignedPlayer;

    cb?.({ ok: true, roomCode: code, player: assignedPlayer, state: room.state });
    io.to(code).emit('room-data', { roomCode: code, state: room.state, lastMove: null });
  });

  socket.on('move', ({ type, value } = {}, cb) => {
    const roomCode = socket.data.room;
    const player = socket.data.player;
    const room = rooms.get(roomCode);

    if (!room || room.state.gameOver) return cb?.({ ok: false, error: 'Game is not active.' });
    const { state } = room;

    if (state.mode === 'online' && state.playerCount < 2) {
      return cb?.({ ok: false, error: 'Waiting for opponent to join.' });
    }
    if (state.mode === 'online' && state.currentPlayer !== player) {
      return cb?.({ ok: false, error: 'Not your turn.' });
    }
    if (state.mode === 'ai' && state.currentPlayer !== 'A') {
      return cb?.({ ok: false, error: 'AI is thinking...' });
    }

    const activePlayer = state.mode === 'local' ? state.currentPlayer : player;
    const result = executeMove(state, type, value, activePlayer);
    if (!result) {
      return cb?.({ ok: false, error: 'Invalid move.' });
    }

    io.to(roomCode).emit('room-data', {
      roomCode,
      state,
      lastMove: {
        type,
        value,
        player: activePlayer,
        crashInfo: result.crashInfo
      }
    });

    cb?.({ ok: true, state, win: result.winner });

    if (state.mode === 'ai' && !state.gameOver) {
      scheduleAIMove(roomCode, Boolean(result.crashInfo));
    }
  });

  socket.on('restart', () => {
    const roomCode = socket.data.room;
    if (!roomCode) return;
    const room = rooms.get(roomCode);
    if (!room) return;

    clearAITimer(room);
    const { mode, aiDifficulty } = room.state;
    const newState = defaultState(mode, aiDifficulty);
    if (mode === 'online') {
      newState.playerCount = [room.players.A, room.players.B].filter(Boolean).length;
    }
    room.state = newState;

    io.to(roomCode).emit('room-data', {
      roomCode,
      state: newState,
      lastMove: { type: 'restart' }
    });
  });

  socket.on('leave-room', () => {
    leaveCurrentRoom(socket);
  });

  socket.on('disconnect', () => {
    leaveCurrentRoom(socket);
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  console.log(`Block Shift server running on http://localhost:${PORT}`);
});
