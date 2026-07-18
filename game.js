(() => {
  const canvas = document.getElementById('game');
  const ctx = canvas.getContext('2d');
  const TILE = 32;

  const scoreEl = document.getElementById('score');
  const coinsEl = document.getElementById('coins');
  const livesEl = document.getElementById('lives');
  const timeEl = document.getElementById('time');
  const messageEl = document.getElementById('message');

  // Legend:
  // '#' ground, 'B' brick, '?' question block (coin), 'P' pipe, 'X' flag pole, 'G' goomba spawn, 'C' loose coin, ' ' empty
  const levelRows = [
    '                                                                                                    ',
    '                                                                                                    ',
    '                        ?                     BB?BB                                                ',
    '                                                                                                    ',
    '              ?    ?               G          G                              X                     ',
    '                                                                       PP                           ',
    '        G          BBB       G           PP          G      G       PP        X                    ',
    '####################  ##########PP###########PP##############PP################X##################',
  ];

  const ROWS = levelRows.length;
  const COLS = levelRows[0].length;
  const LEVEL_WIDTH = COLS * TILE;
  const LEVEL_HEIGHT = ROWS * TILE;
  const GROUND_Y = (ROWS - 1) * TILE;

  const GRAVITY = 0.55;
  const MOVE_SPEED = 3.2;
  const RUN_SPEED = 5.2;
  const JUMP_FORCE = -11.5;
  const FRICTION = 0.82;

  let keys = {};
  window.addEventListener('keydown', (e) => {
    keys[e.code] = true;
    if (e.code === 'KeyR') restart();
    if (['Space', 'ArrowUp', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
  });
  window.addEventListener('keyup', (e) => { keys[e.code] = false; });

  // Touch controls for mobile
  function bindTouchButton(id, code, onPress) {
    const el = document.getElementById(id);
    if (!el) return;
    const press = (e) => {
      e.preventDefault();
      el.classList.add('active');
      if (onPress) onPress();
      else keys[code] = true;
    };
    const release = (e) => {
      e.preventDefault();
      el.classList.remove('active');
      if (!onPress) keys[code] = false;
    };
    el.addEventListener('touchstart', press, { passive: false });
    el.addEventListener('touchend', release, { passive: false });
    el.addEventListener('touchcancel', release, { passive: false });
    el.addEventListener('mousedown', press);
    el.addEventListener('mouseup', release);
    el.addEventListener('mouseleave', release);
  }

  bindTouchButton('btn-left', 'ArrowLeft');
  bindTouchButton('btn-right', 'ArrowRight');
  bindTouchButton('btn-jump', 'Space');
  bindTouchButton('btn-restart', null, () => restart());

  function rectsOverlap(a, b) {
    return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
  }

  class Solid {
    constructor(x, y, w, h, type) {
      this.x = x; this.y = y; this.w = w; this.h = h; this.type = type;
      this.hit = false;
    }
  }

  class Coin {
    constructor(x, y) {
      this.x = x; this.y = y; this.w = 16; this.h = 16; this.collected = false;
      this.bob = Math.random() * Math.PI * 2;
    }
  }

  class Goomba {
    constructor(x, y) {
      this.x = x; this.y = y; this.w = 28; this.h = 28;
      this.vx = -1.2; this.vy = 0;
      this.alive = true;
      this.squashTimer = 0;
    }
  }

  class Player {
    constructor(x, y) {
      this.x = x; this.y = y; this.w = 26; this.h = 30;
      this.vx = 0; this.vy = 0;
      this.onGround = false;
      this.facing = 1;
      this.dead = false;
      this.win = false;
      this.invincible = 0;
    }
  }

  let solids, coins, goombas, player, camX, score, coinCount, lives, timeLeft, gameState;
  let lastTime = 0, timerAccum = 0;

  function buildLevel() {
    solids = [];
    coins = [];
    goombas = [];
    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        const ch = levelRows[r][c];
        const x = c * TILE, y = r * TILE;
        if (ch === '#') solids.push(new Solid(x, y, TILE, TILE, 'ground'));
        else if (ch === 'B') solids.push(new Solid(x, y, TILE, TILE, 'brick'));
        else if (ch === '?') solids.push(new Solid(x, y, TILE, TILE, 'question'));
        else if (ch === 'P') solids.push(new Solid(x, y, TILE, TILE, 'pipe'));
        else if (ch === 'X') solids.push(new Solid(x, y, TILE, TILE * 4, 'flag'));
        else if (ch === 'C') coins.push(new Coin(x + 8, y + 8));
        else if (ch === 'G') goombas.push(new Goomba(x, y));
      }
    }
  }

  function restart() {
    buildLevel();
    player = new Player(48, GROUND_Y - 60);
    camX = 0;
    score = 0;
    coinCount = 0;
    lives = 3;
    timeLeft = 300;
    gameState = 'playing';
    messageEl.textContent = '';
    updateHUD();
  }

  function updateHUD() {
    scoreEl.textContent = 'SCORE: ' + score;
    coinsEl.textContent = 'COIN: ' + coinCount;
    livesEl.textContent = 'LIVES: ' + lives;
    timeEl.textContent = 'TIME: ' + Math.max(0, Math.ceil(timeLeft));
  }

  function killPlayer() {
    if (player.invincible > 0 || player.dead) return;
    player.dead = true;
    player.vy = -10;
    lives--;
    updateHUD();
    setTimeout(() => {
      if (lives > 0) {
        player = new Player(48, GROUND_Y - 60);
        camX = 0;
        gameState = 'playing';
      } else {
        gameState = 'gameover';
        messageEl.textContent = 'GAME OVER - Rを押してリスタート';
      }
    }, 900);
  }

  function updatePlayer(dt) {
    if (player.dead || player.win) {
      player.vy += GRAVITY;
      player.y += player.vy;
      return;
    }

    const speed = keys['ShiftLeft'] || keys['ShiftRight'] ? RUN_SPEED : MOVE_SPEED;
    if (keys['ArrowLeft']) {
      player.vx -= 0.6;
      player.facing = -1;
    } else if (keys['ArrowRight']) {
      player.vx += 0.6;
      player.facing = 1;
    } else {
      player.vx *= FRICTION;
      if (Math.abs(player.vx) < 0.05) player.vx = 0;
    }
    player.vx = Math.max(-speed, Math.min(speed, player.vx));

    if ((keys['Space'] || keys['ArrowUp']) && player.onGround) {
      player.vy = JUMP_FORCE;
      player.onGround = false;
    }

    player.vy += GRAVITY;
    if (player.vy > 14) player.vy = 14;

    // horizontal move & collide
    player.x += player.vx;
    player.x = Math.max(0, Math.min(LEVEL_WIDTH - player.w, player.x));
    for (const s of solids) {
      if (s.type === 'flag') continue;
      if (rectsOverlap(player, s)) {
        if (player.vx > 0) player.x = s.x - player.w;
        else if (player.vx < 0) player.x = s.x + s.w;
        player.vx = 0;
      }
    }

    // vertical move & collide
    player.onGround = false;
    player.y += player.vy;
    for (const s of solids) {
      if (s.type === 'flag') continue;
      if (rectsOverlap(player, s)) {
        if (player.vy > 0) {
          player.y = s.y - player.h;
          player.vy = 0;
          player.onGround = true;
        } else if (player.vy < 0) {
          player.y = s.y + s.h;
          player.vy = 0;
          if (s.type === 'question' && !s.hit) {
            s.hit = true;
            score += 100;
            coinCount++;
            updateHUD();
          } else if (s.type === 'brick' && !s.hit) {
            s.hit = true;
            score += 50;
            updateHUD();
          }
        }
      }
    }

    // coins
    for (const c of coins) {
      if (!c.collected && rectsOverlap(player, c)) {
        c.collected = true;
        coinCount++;
        score += 10;
        updateHUD();
      }
    }

    // goombas
    for (const g of goombas) {
      if (!g.alive) continue;
      if (rectsOverlap(player, g)) {
        if (player.vy > 0 && player.y + player.h - g.y < 16) {
          g.alive = false;
          g.squashTimer = 20;
          player.vy = -7;
          score += 100;
          updateHUD();
        } else {
          killPlayer();
        }
      }
    }

    // flag / goal
    for (const s of solids) {
      if (s.type === 'flag' && rectsOverlap(player, {x: s.x - 4, y: s.y, w: s.w + 8, h: s.h})) {
        if (!player.win) {
          player.win = true;
          player.vx = 0;
          score += 500;
          updateHUD();
          setTimeout(() => {
            gameState = 'win';
            messageEl.textContent = 'CLEAR! SCORE: ' + score + ' - Rでリスタート';
          }, 600);
        }
      }
    }

    // fell into pit
    if (player.y > LEVEL_HEIGHT) {
      killPlayer();
    }
  }

  function updateGoombas() {
    for (const g of goombas) {
      if (!g.alive) {
        if (g.squashTimer > 0) g.squashTimer--;
        continue;
      }
      g.vy += GRAVITY;
      g.x += g.vx;
      let onGroundTile = false;
      for (const s of solids) {
        if (s.type === 'flag') continue;
        if (rectsOverlap(g, s)) {
          if (g.vx > 0) { g.x = s.x - g.w; g.vx *= -1; }
          else if (g.vx < 0) { g.x = s.x + s.w; g.vx *= -1; }
        }
      }
      g.y += g.vy;
      for (const s of solids) {
        if (s.type === 'flag') continue;
        if (rectsOverlap(g, s)) {
          if (g.vy > 0) {
            g.y = s.y - g.h;
            g.vy = 0;
            onGroundTile = true;
          }
        }
      }
      // turn around at ledges
      const aheadX = g.vx > 0 ? g.x + g.w + 2 : g.x - 2;
      const footY = g.y + g.h + 2;
      let hasFloor = false;
      for (const s of solids) {
        if (s.type === 'flag') continue;
        if (aheadX >= s.x && aheadX <= s.x + s.w && footY >= s.y && footY <= s.y + s.h) {
          hasFloor = true;
          break;
        }
      }
      if (!hasFloor && onGroundTile) g.vx *= -1;
      if (g.y > LEVEL_HEIGHT) g.alive = false;
    }
    goombas.forEach((g, i) => {
      if (!g.alive && g.squashTimer <= 0 && g.squashTimer !== -1) {
        g.squashTimer = -1;
      }
    });
  }

  function updateCamera() {
    const targetCamX = player.x - canvas.width / 2 + player.w / 2;
    camX = Math.max(0, Math.min(LEVEL_WIDTH - canvas.width, targetCamX));
  }

  function drawBackground() {
    ctx.fillStyle = '#5c94fc';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    // clouds
    ctx.fillStyle = 'rgba(255,255,255,0.9)';
    for (let i = 0; i < 6; i++) {
      const cx = ((i * 260) - camX * 0.3) % (LEVEL_WIDTH + 260);
      const cy = 40 + (i % 3) * 20;
      drawCloud(cx, cy);
    }
    // hills
    ctx.fillStyle = '#3fa34d';
    for (let i = 0; i < 8; i++) {
      const hx = (i * 300 - camX * 0.6) % (LEVEL_WIDTH + 300);
      drawHill(hx, GROUND_Y);
    }
  }

  function drawCloud(x, y) {
    ctx.beginPath();
    ctx.arc(x, y, 14, 0, Math.PI * 2);
    ctx.arc(x + 16, y - 6, 16, 0, Math.PI * 2);
    ctx.arc(x + 32, y, 14, 0, Math.PI * 2);
    ctx.fill();
  }

  function drawHill(x, groundY) {
    ctx.beginPath();
    ctx.moveTo(x - 60, groundY);
    ctx.quadraticCurveTo(x, groundY - 70, x + 60, groundY);
    ctx.closePath();
    ctx.fill();
  }

  function drawSolids() {
    for (const s of solids) {
      const sx = s.x - camX;
      if (sx + s.w < 0 || sx > canvas.width) continue;
      if (s.type === 'ground') {
        ctx.fillStyle = '#c96f2b';
        ctx.fillRect(sx, s.y, s.w, s.h);
        ctx.fillStyle = '#3fa34d';
        ctx.fillRect(sx, s.y, s.w, 6);
      } else if (s.type === 'brick') {
        ctx.fillStyle = s.hit ? '#8a5a2b' : '#b96f3d';
        ctx.fillRect(sx, s.y, s.w, s.h);
        ctx.strokeStyle = '#6b3f1d';
        ctx.strokeRect(sx, s.y, s.w, s.h);
      } else if (s.type === 'question') {
        ctx.fillStyle = s.hit ? '#8a5a2b' : '#f2b90c';
        ctx.fillRect(sx, s.y, s.w, s.h);
        if (!s.hit) {
          ctx.fillStyle = '#fff';
          ctx.font = 'bold 18px sans-serif';
          ctx.textAlign = 'center';
          ctx.fillText('?', sx + s.w / 2, s.y + s.h / 2 + 6);
        }
      } else if (s.type === 'pipe') {
        ctx.fillStyle = '#2fae4e';
        ctx.fillRect(sx, s.y, s.w, s.h);
        ctx.strokeStyle = '#166b2c';
        ctx.strokeRect(sx, s.y, s.w, s.h);
      } else if (s.type === 'flag') {
        ctx.fillStyle = '#ccc';
        ctx.fillRect(sx + s.w / 2 - 2, s.y, 4, s.h);
        ctx.fillStyle = '#e63946';
        ctx.beginPath();
        ctx.moveTo(sx + s.w / 2 + 2, s.y + 8);
        ctx.lineTo(sx + s.w / 2 + 26, s.y + 18);
        ctx.lineTo(sx + s.w / 2 + 2, s.y + 28);
        ctx.closePath();
        ctx.fill();
      }
    }
  }

  function drawCoins(t) {
    for (const c of coins) {
      if (c.collected) continue;
      const sx = c.x - camX;
      if (sx < -20 || sx > canvas.width + 20) continue;
      const bob = Math.sin(t / 200 + c.bob) * 3;
      ctx.fillStyle = '#f2c40c';
      ctx.beginPath();
      ctx.ellipse(sx + c.w / 2, c.y + c.h / 2 + bob, 8, 8, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#a8830a';
      ctx.stroke();
    }
  }

  function drawGoombas() {
    for (const g of goombas) {
      const sx = g.x - camX;
      if (sx + g.w < 0 || sx > canvas.width) continue;
      if (!g.alive) {
        if (g.squashTimer <= -1) continue;
        ctx.fillStyle = '#8a4b2b';
        ctx.fillRect(sx, g.y + g.h - 10, g.w, 10);
        continue;
      }
      ctx.fillStyle = '#8a4b2b';
      ctx.fillRect(sx, g.y, g.w, g.h);
      ctx.fillStyle = '#fff';
      ctx.fillRect(sx + 4, g.y + 8, 6, 6);
      ctx.fillRect(sx + g.w - 10, g.y + 8, 6, 6);
      ctx.fillStyle = '#000';
      ctx.fillRect(sx + 6, g.y + 10, 3, 3);
      ctx.fillRect(sx + g.w - 8, g.y + 10, 3, 3);
      ctx.fillStyle = '#5c2e14';
      ctx.fillRect(sx, g.y + g.h - 8, 8, 8);
      ctx.fillRect(sx + g.w - 8, g.y + g.h - 8, 8, 8);
    }
  }

  function drawPlayer() {
    const sx = player.x - camX;
    ctx.save();
    if (player.invincible > 0 && Math.floor(player.invincible / 4) % 2 === 0) {
      ctx.globalAlpha = 0.4;
    }
    // body
    ctx.fillStyle = '#e63946';
    ctx.fillRect(sx, player.y + 10, player.w, player.h - 10);
    // head
    ctx.fillStyle = '#f2c9a0';
    ctx.fillRect(sx + 4, player.y, player.w - 8, 12);
    // cap
    ctx.fillStyle = '#e63946';
    ctx.fillRect(sx + 2, player.y - 4, player.w - 4, 8);
    // eyes / facing indicator
    ctx.fillStyle = '#000';
    const eyeX = player.facing > 0 ? sx + player.w - 8 : sx + 4;
    ctx.fillRect(eyeX, player.y + 4, 3, 3);
    ctx.restore();
  }

  function draw(t) {
    drawBackground();
    ctx.save();
    ctx.translate(0, 0);
    drawSolids();
    drawCoins(t);
    drawGoombas();
    if (!player.dead || Math.floor(t / 100) % 2 === 0) drawPlayer();
    ctx.restore();
  }

  function loop(t) {
    if (!lastTime) lastTime = t;
    const dt = Math.min(32, t - lastTime);
    lastTime = t;

    if (gameState === 'playing') {
      timerAccum += dt;
      if (timerAccum > 1000) {
        timerAccum -= 1000;
        timeLeft--;
        updateHUD();
        if (timeLeft <= 0) killPlayer();
      }
      updatePlayer(dt);
      updateGoombas();
      updateCamera();
    } else if (player.dead || player.win) {
      player.vy += GRAVITY;
      player.y += player.vy;
    }

    draw(t);
    requestAnimationFrame(loop);
  }

  restart();
  requestAnimationFrame(loop);
})();
