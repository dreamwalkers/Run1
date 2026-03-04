// ============================================
// MATHRUN MULTIPLAYER - Serveur WebSocket
// Hébergement : Railway / Render (gratuit)
// ============================================

const WebSocket = require('ws');
const http = require('http');
const fs = require('fs');
const path = require('path');

const PORT = process.env.PORT || 3000;

// Serveur HTTP statique simple (sert `index.html` + assets)
const PUBLIC_ROOT = __dirname;
const server = http.createServer((req, res) => {
  try {
    // Normalize and prevent directory traversal
    const safePath = path.normalize(decodeURIComponent(req.url.split('?')[0] || '/'));
    let filePath = path.join(PUBLIC_ROOT, safePath);

    // If request is directory or root, serve index.html
    if (safePath === '/' || safePath === '' || fs.existsSync(filePath) && fs.statSync(filePath).isDirectory()) {
      filePath = path.join(PUBLIC_ROOT, 'index.html');
    }

    // Ensure file is inside PUBLIC_ROOT
    if (!filePath.startsWith(PUBLIC_ROOT)) {
      res.writeHead(403);
      res.end('Forbidden');
      return;
    }

    if (!fs.existsSync(filePath)) {
      // Fallback to index.html for SPA routes
      filePath = path.join(PUBLIC_ROOT, 'index.html');
      if (!fs.existsSync(filePath)) {
        res.writeHead(404);
        res.end('Not found');
        return;
      }
    }

    const ext = path.extname(filePath).toLowerCase();
    const mime = {
      '.html': 'text/html; charset=utf-8',
      '.js': 'application/javascript; charset=utf-8',
      '.css': 'text/css; charset=utf-8',
      '.png': 'image/png',
      '.jpg': 'image/jpeg',
      '.jpeg': 'image/jpeg',
      '.svg': 'image/svg+xml',
      '.json': 'application/json; charset=utf-8',
      '.ico': 'image/x-icon',
      '.woff2': 'font/woff2',
      '.woff': 'font/woff',
      '.ttf': 'font/ttf'
    }[ext] || 'application/octet-stream';

    const stream = fs.createReadStream(filePath);
    res.writeHead(200, { 'Content-Type': mime });
    stream.pipe(res);
  } catch (err) {
    res.writeHead(500);
    res.end('Server error');
  }
});

const wss = new WebSocket.Server({ server });

// ============================================
// ÉTAT DU JEU
// ============================================

const GAME_DURATION = 120; // 2 minutes en secondes
const OBSTACLE_INTERVAL = 2000; // ms entre obstacles
const MATH_EVERY = 5; // défi maths tous les X obstacles passés

let gameState = {
  status: 'waiting', // waiting | playing | finished
  timeLeft: GAME_DURATION,
  obstacles: [],
  nextObstacleId: 0,
};

let players = new Map(); // id -> playerData
let gameTimer = null;
let obstacleTimer = null;
let nextPlayerId = 1;

// Terrain (vue du dessus) : grille de tuiles
// 0 = sol, 1 = mur, 2 = départ, 3 = checkpoint
const MAP_W = 30;
const MAP_H = 20;
const TILE = 40;

// Génération de la carte avec un chemin sinueux
function generateMap() {
  const map = Array.from({ length: MAP_H }, () => Array(MAP_W).fill(1));

  // Chemin principal horizontal avec virages
  const path = [];
  let x = 1, y = Math.floor(MAP_H / 2);
  path.push({ x, y });

  while (x < MAP_W - 2) {
    const dir = Math.random();
    if (dir < 0.6 || x < 3) {
      x++;
    } else if (dir < 0.8 && y > 2) {
      y--;
    } else if (y < MAP_H - 3) {
      y++;
    } else {
      x++;
    }
    path.push({ x, y });
    // Élargir le chemin (2 tuiles de large)
    if (y + 1 < MAP_H - 1) path.push({ x, y: y + 1 });
    if (y - 1 > 0) path.push({ x, y: y - 1 });
  }

  // Appliquer le chemin
  path.forEach(p => { map[p.y][p.x] = 0; });

  // Zone de départ
  for (let dy = -2; dy <= 2; dy++) {
    const sy = Math.floor(MAP_H / 2) + dy;
    if (sy >= 0 && sy < MAP_H) {
      map[sy][1] = 0;
      map[sy][2] = 0;
    }
  }
  map[Math.floor(MAP_H / 2)][1] = 2; // spawn

  // Checkpoints tous les ~8 cases
  let checkCount = 0;
  for (let cx = 8; cx < MAP_W - 2; cx += 8) {
    for (let cy = 0; cy < MAP_H; cy++) {
      if (map[cy][cx] === 0) { map[cy][cx] = 3; checkCount++; break; }
    }
  }

  return map;
}

const MAP = generateMap();

// Position de spawn
let spawnX = 1 * TILE + TILE / 2;
let spawnY = Math.floor(MAP_H / 2) * TILE + TILE / 2;

// Obstacles dynamiques sur le chemin
const OBSTACLE_POSITIONS = [];
for (let x = 5; x < MAP_W - 2; x += 5) {
  for (let y = 0; y < MAP_H; y++) {
    if (MAP[y][x] === 0) {
      OBSTACLE_POSITIONS.push({ x: x * TILE + TILE / 2, y: y * TILE + TILE / 2 });
      break;
    }
  }
}

// ============================================
// GESTION DES JOUEURS
// ============================================

function createPlayer(ws, pseudo) {
  const colors = ['#f5a623', '#4ecdc4', '#ff6b6b', '#a855f7', '#22d3ee', '#f472b6', '#34d399', '#fb923c'];
  const id = nextPlayerId++;
  return {
    id,
    ws,
    pseudo: pseudo.substring(0, 16),
    x: spawnX + (Math.random() - 0.5) * 30,
    y: spawnY + (Math.random() - 0.5) * 30,
    color: colors[id % colors.length],
    score: 0,
    obstaclesPassed: 0,
    alive: true,
    direction: 0, // angle en radians
    speed: 0,
  };
}

function broadcast(data, excludeId = null) {
  const msg = JSON.stringify(data);
  players.forEach((p, id) => {
    if (id !== excludeId && p.ws.readyState === WebSocket.OPEN) {
      p.ws.send(msg);
    }
  });
}

function broadcastAll(data) {
  broadcast(data, null);
}

function getLeaderboard() {
  return Array.from(players.values())
    .sort((a, b) => b.score - a.score)
    .map(p => ({ id: p.id, pseudo: p.pseudo, score: p.score, color: p.color }));
}

// ============================================
// GESTION DU JEU
// ============================================

function startGame() {
  if (gameState.status === 'playing') return;

  gameState.status = 'playing';
  gameState.timeLeft = GAME_DURATION;
  gameState.obstacles = [];

  // Reset scores
  players.forEach(p => {
    p.score = 0;
    p.obstaclesPassed = 0;
    p.alive = true;
    p.x = spawnX + (Math.random() - 0.5) * 40;
    p.y = spawnY + (Math.random() - 0.5) * 40;
  });

  broadcastAll({
    type: 'game_start',
    map: MAP,
    mapW: MAP_W,
    mapH: MAP_H,
    tile: TILE,
  });

  // Timer compte à rebours
  gameTimer = setInterval(() => {
    gameState.timeLeft--;
    broadcastAll({ type: 'timer', timeLeft: gameState.timeLeft });

    if (gameState.timeLeft <= 0) {
      endGame();
    }
  }, 1000);

  // Spawn obstacles
  obstacleTimer = setInterval(() => {
    spawnObstacle();
  }, OBSTACLE_INTERVAL);
}

function spawnObstacle() {
  if (OBSTACLE_POSITIONS.length === 0) return;
  const pos = OBSTACLE_POSITIONS[Math.floor(Math.random() * OBSTACLE_POSITIONS.length)];
  const obs = {
    id: gameState.nextObstacleId++,
    x: pos.x,
    y: pos.y,
    radius: 18,
    duration: 3000 + Math.random() * 2000,
  };
  gameState.obstacles.push(obs);
  broadcastAll({ type: 'obstacle_spawn', obstacle: obs });

  setTimeout(() => {
    gameState.obstacles = gameState.obstacles.filter(o => o.id !== obs.id);
    broadcastAll({ type: 'obstacle_remove', id: obs.id });
  }, obs.duration);
}

function endGame() {
  clearInterval(gameTimer);
  clearInterval(obstacleTimer);
  gameState.status = 'finished';

  const leaderboard = getLeaderboard();
  broadcastAll({ type: 'game_over', leaderboard });

  // Nouvelle partie après 10s
  setTimeout(() => {
    gameState.status = 'waiting';
    broadcastAll({ type: 'lobby', message: 'Prêt pour une nouvelle partie !' });
  }, 10000);
}

// ============================================
// DÉFI MATHÉMATIQUE
// ============================================

function generateMath(level) {
  let a, b, op, answer;
  if (level <= 1) {
    a = Math.floor(Math.random() * 9) + 1;
    b = Math.floor(Math.random() * 9) + 1;
    op = Math.random() < 0.5 ? '+' : '×';
  } else if (level === 2) {
    a = Math.floor(Math.random() * 12) + 2;
    b = Math.floor(Math.random() * 12) + 2;
    op = ['+', '×', '-'][Math.floor(Math.random() * 3)];
  } else {
    a = Math.floor(Math.random() * 15) + 3;
    b = Math.floor(Math.random() * 10) + 2;
    op = ['+', '×', '-'][Math.floor(Math.random() * 3)];
  }
  if (op === '+') answer = a + b;
  else if (op === '-') { if (a < b) [a, b] = [b, a]; answer = a - b; }
  else answer = a * b;
  return { question: `${a} ${op} ${b}`, answer };
}

// ============================================
// WEBSOCKET : CONNEXIONS
// ============================================

wss.on('connection', (ws) => {
  let playerId = null;

  ws.on('message', (raw) => {
    let msg;
    try { msg = JSON.parse(raw); } catch { return; }

    switch (msg.type) {

      case 'join': {
        const pseudo = msg.pseudo?.trim() || `Joueur${nextPlayerId}`;
        const player = createPlayer(ws, pseudo);
        playerId = player.id;
        players.set(playerId, player);

        // Envoyer l'état actuel au nouveau joueur
        ws.send(JSON.stringify({
          type: 'welcome',
          id: playerId,
          color: player.color,
          pseudo: player.pseudo,
          map: MAP,
          mapW: MAP_W,
          mapH: MAP_H,
          tile: TILE,
          gameStatus: gameState.status,
          timeLeft: gameState.timeLeft,
          obstacles: gameState.obstacles,
          players: Array.from(players.values()).map(p => ({
            id: p.id, pseudo: p.pseudo, x: p.x, y: p.y,
            color: p.color, score: p.score,
          })),
          leaderboard: getLeaderboard(),
        }));

        // Informer les autres
        broadcast({
          type: 'player_joined',
          player: { id: playerId, pseudo: player.pseudo, x: player.x, y: player.y, color: player.color, score: 0 }
        }, playerId);

        console.log(`✅ ${player.pseudo} connecté (${players.size} joueurs)`);

        // Démarrer si 2+ joueurs et pas encore commencé
        if (players.size >= 2 && gameState.status === 'waiting') {
          setTimeout(startGame, 3000);
          broadcastAll({ type: 'countdown', message: 'La partie commence dans 3 secondes !', seconds: 3 });
        } else if (players.size === 1 && gameState.status === 'waiting') {
          ws.send(JSON.stringify({ type: 'waiting', message: 'En attente d\'autres joueurs...' }));
        }
        break;
      }

      case 'move': {
        const p = players.get(playerId);
        if (!p || !p.alive) return;

        // Valider la position (anti-cheat basique)
        const dx = msg.x - p.x;
        const dy = msg.y - p.y;
        const dist = Math.sqrt(dx * dx + dy * dy);
        if (dist > 20) return; // ignore les téléportations

        p.x = msg.x;
        p.y = msg.y;
        p.direction = msg.direction || 0;

        broadcast({
          type: 'player_move',
          id: playerId,
          x: p.x,
          y: p.y,
          direction: p.direction,
        }, playerId);
        break;
      }

      case 'obstacle_passed': {
        const p = players.get(playerId);
        if (!p || gameState.status !== 'playing') return;
        p.obstaclesPassed++;
        p.score += 10;

        // Défi maths tous les 5 obstacles
        if (p.obstaclesPassed % MATH_EVERY === 0) {
          const level = Math.floor(p.obstaclesPassed / 15) + 1;
          const math = generateMath(level);
          ws.send(JSON.stringify({
            type: 'math_challenge',
            question: math.question,
            answer: math.answer,
            timeLimit: 5000,
          }));
        }

        broadcastAll({ type: 'leaderboard', leaderboard: getLeaderboard() });
        break;
      }

      case 'math_answer': {
        const p = players.get(playerId);
        if (!p || gameState.status !== 'playing') return;
        const correct = msg.answer === msg.expected;
        const timeBonus = correct ? Math.ceil(msg.timeLeft / 1000) * 20 : 0;
        if (correct) {
          p.score += 100 + timeBonus;
          ws.send(JSON.stringify({ type: 'math_result', correct: true, bonus: 100 + timeBonus }));
          broadcastAll({ type: 'leaderboard', leaderboard: getLeaderboard() });
        } else {
          ws.send(JSON.stringify({ type: 'math_result', correct: false, answer: msg.expected }));
        }
        break;
      }

      case 'start_game': {
        if (gameState.status === 'waiting' && players.size >= 1) {
          startGame();
        }
        break;
      }
    }
  });

  ws.on('close', () => {
    if (playerId) {
      const p = players.get(playerId);
      console.log(`❌ ${p?.pseudo || playerId} déconnecté`);
      players.delete(playerId);
      broadcastAll({ type: 'player_left', id: playerId });
      broadcastAll({ type: 'leaderboard', leaderboard: getLeaderboard() });
    }
  });
});

server.listen(PORT, () => {
  console.log(`🚀 MathRun Server démarré sur le port ${PORT}`);
});
