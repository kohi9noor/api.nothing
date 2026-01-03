import WebSocket, { WebSocketServer } from "ws";
import { logger } from "./logger.js";
import { db } from "./db.js";
import generateAlias from "./get-alias.js";
import http from "http";

const server = http.createServer();

server.on("request", (req, res) => {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");

  if (req.method === "OPTIONS") {
    res.writeHead(204);
    res.end();
    return;
  }

  if (req.url === "/leaderboard") {
    const data = getLeaderboard();
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify(data));
    return;
  }

  res.writeHead(404);
  res.end();
});

db.prepare(
  `CREATE TABLE IF NOT EXISTS leaderboard (
  id INTEGER PRIMARY KEY,
  stare_ms INTEGER NOT NULL,
  alias TEXT NOT NULL,
  createdAt DATETIME DEFAULT CURRENT_TIMESTAMP
  )`
).run();

const wss = new WebSocketServer({
  server,
  perMessageDeflate: {
    zlibDeflateOptions: {
      chunkSize: 1024,
      memLevel: 7,
      level: 3,
    },
    zlibInflateOptions: {
      chunkSize: 10 * 1024,
    },
    // CLIENT SETTINGS
    clientNoContextTakeover: true,

    serverNoContextTakeover: true,
    // reduces memory usage
    clientMaxWindowBits: 10,

    // LIMITS zlib concurrency for performance
    // what is zlib? https://nodejs.org/api/zlib.html
    concurrencyLimit: 10,
  },
});

const PULSE_TIMEOUT = 3 * 1000; // 3 seconds

const TICK = 1000;
const client = new Map<string, ClientState>();
const allConnections = new Set<WebSocket>();

const LEADERBOARD_THRESHOLD = 30 * 60 * 1000;

function save(stareTime: number, alias: string) {
  const stmt = db.prepare(
    "INSERT INTO leaderboard (stare_ms, alias) VALUES (?, ?)"
  );

  const info = stmt.run(stareTime, alias);
  logger.info(`Saved leaderboard entry with id ${info.lastInsertRowid}`);
}

function getLeaderboard() {
  const stmt = db.prepare(
    "SELECT alias, stare_ms, createdAt FROM leaderboard ORDER BY stare_ms DESC LIMIT 5"
  );
  return stmt.all();
}

setInterval(() => {
  const now = Date.now();
  for (const [id, c] of client.entries()) {
    // Reaper loop: server-authoritative liveness check
    // Silence for > PULSE_TIMEOUT = death

    const stareTime = now - c.startedAt;

    if (now - c.lastPulseAt >= PULSE_TIMEOUT) {
      if (stareTime >= LEADERBOARD_THRESHOLD) {
        save(stareTime, generateAlias());
      }

      logger.death(
        `Death: Client ${id} timed out after ${now - c.lastPulseAt} ms`
      );

      if (c.ws.readyState === WebSocket.OPEN) {
        c.ws.send(JSON.stringify({ type: "final" }));
        setTimeout(() => {
          c.ws.terminate();
        }, 50);
      }
      client.delete(id);
      continue;
    }

    if (!c.worthy && now - c.startedAt >= LEADERBOARD_THRESHOLD) {
      c.worthy = true;
      c.alias = generateAlias();

      logger.info(
        `Worthy: Client ${id} (${c.alias}) after staring for ${stareTime} ms`
      );

      c.ws.send(
        JSON.stringify({
          type: "worthy",
          stareTime,
          alias: c.alias,
        })
      );
    }
  }
}, TICK);

type ClientState = {
  ws: WebSocket;
  startedAt: number;
  lastPulseAt: number;
  worthy: boolean;
  alias?: string;
};

wss
  .on("connection", (ws) => {
    allConnections.add(ws);

    const joinTimeout = setTimeout(() => {
      let joined = false;
      for (const c of client.values()) {
        if (c.ws === ws) {
          joined = true;
          break;
        }
      }
      if (!joined) {
        logger.info("Closing unjoined connection");
        ws.terminate();
        allConnections.delete(ws);
      }
    }, 5000);

    ws.on("message", (buffer) => {
      const data = JSON.parse(buffer.toString());

      if (typeof data.type !== "string") return;
      if (typeof data.id !== "string") return;

      if (data.type === "join") {
        clearTimeout(joinTimeout);

        const existing = client.get(data.id);
        if (existing) {
          logger.info(`Rejoin: Client ${data.id}`);
          // Close the old socket if it's different
          if (existing.ws !== ws) {
            existing.ws.terminate();
            existing.ws = ws;
          }
          existing.lastPulseAt = Date.now();
          return;
        }

        logger.info(`Join: Client ${data.id}`);
        client.set(data.id, {
          ws,
          startedAt: Date.now(),
          lastPulseAt: Date.now(),
          worthy: false,
        });
      }

      if (data.type === "pulse") {
        const c = client.get(data.id);
        if (!c) return;
        c.lastPulseAt = Date.now();
      }
    });

    ws.on("close", () => {
      allConnections.delete(ws);
      for (const [id, c] of client.entries()) {
        if (c.ws === ws) {
          finalizeClient(id, "WebSocket closed");
          break;
        }
      }
    });
  })
  .on("error", (err) => {
    logger.error(`WebSocket server error: ${err}`);
  });

function finalizeClient(id: string, reason: string) {
  const c = client.get(id);
  if (!c) return;

  const now = Date.now();
  const stareTime = now - c.startedAt;

  if (stareTime >= LEADERBOARD_THRESHOLD) {
    if (!c.alias) {
      logger.error(`Invariant violation: worthy client ${id} has no alias`);
    } else {
      save(stareTime, c.alias);
    }
  }
  logger.death(`Death: Client ${id} finalized due to ${reason}`);

  try {
    if (c.ws.readyState === WebSocket.OPEN) {
      c.ws.send(JSON.stringify({ type: "final" }));
    }
  } catch (error) {
    logger.error(`Error finalizing client ${id}: ${error}`);
  }
  client.delete(id);
}

server.listen(8080, () => {
  logger.info("HTTP server listening on port 8080");
});
