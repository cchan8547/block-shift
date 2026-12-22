# Block Shift v2.0

A minimalist tabletop strategy game built with Node.js, Express, Socket.io, and vanilla JavaScript — playable solo against an AI strategist, locally with a friend, or online in real time.

### 🎮 Play Online Now
👉 **[https://block-shift.onrender.com](https://block-shift.onrender.com)**

*(Hosted on Render's free tier — if the server has been idle, the first load may take ~30–50 seconds to wake up.)*

---

## What's New in Version 2.0

- 🎨 **Modern Minimalist Tabletop Redesign** — Warm tactile board tray, 9 distinct rounded 3×3 block tiles, ceramic-style tokens, goal flags (`⚑`), hover row/column shift previews, and full mobile responsiveness.
- 🤖 **Single-Player vs AI Mode** — Built-in Minimax AI opponent with **Easy**, **Normal**, and **Hard** difficulty levels.
- 🔊 **Web Audio Sound Effects** — Synthesized tactile tabletop audio for block shifts, rotations, collisions, and victory (with one-click mute toggle).
- ⌨️ **Keyboard Controls** — Play effortlessly with `W A S D` / Arrow keys to shift and `Q` / `E` to rotate.
- 🛠️ **Major Bug Fixes & Stability** — Fixed same-block dual-player rotation sync, accurate collision impact animations, seamless 90° rotation animations, room capacity limits (2 players max), room code validation, one-click room code copy, and disconnect cleanup.

---

## Game Rules

- The 9×9 board is divided into **nine 3×3 blocks**.
- **Player A** starts at the bottom-right corner `(8, 8)` and wins by reaching the **top-left corner `(0, 0)`**.
- **Player B / AI** starts at the top-left corner `(0, 0)` and wins by reaching the **bottom-right corner `(8, 8)`**.
- On your turn, choose one action:
  1. **Push / Shift** your active 3×3 block in a direction (`↑ ↓ ← →` or `W A S D`). Only blocks ahead of you get pushed; blocks behind you stay still, and the block pushed off the edge fills the space you just left behind.
  2. **Rotate** your current 3×3 block 90° clockwise (`↻` / `E`) or counter-clockwise (`↺` / `Q`).
- **Knockback (Crash)**: If your move lands you directly adjacent (Manhattan distance = 1) to your opponent, your opponent is knocked back to their starting corner!

---

## Game Modes

1. **Solo vs AI Bot** — Pick Easy, Normal, or Hard and start immediately.
2. **Local 2-Player** — Pass & play on the same device.
3. **Online Multiplayer** —
   - Player 1 clicks **Create Online Room** and copies the 6-character room code.
   - Player 2 opens [https://block-shift.onrender.com](https://block-shift.onrender.com), enters the room code, and clicks **Join**.

---

## Tech Stack

| Layer | Technology |
|---|---|
| Runtime | Node.js |
| Server | Express.js |
| Real-time Multiplayer | Socket.io (WebSockets) |
| Frontend | Vanilla JavaScript, HTML5, CSS3, Web Audio API |
| Deployment | Render (auto-deployed from GitHub `main`) |

---

## Run Locally

```bash
git clone https://github.com/HC1125-git/block-shift.git
cd block-shift
npm install
npm start
```

Open `http://localhost:3000` in your browser.

---

## License

MIT
