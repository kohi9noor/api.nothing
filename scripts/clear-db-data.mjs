import Database from "better-sqlite3";
import path from "path";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const dbPath = path.resolve(__dirname, "../database.db");
const db = new Database(dbPath);

export function clearDbData() {
  try {
    const stmt = db.prepare("DELETE FROM leaderboard");
    stmt.run();
    console.log(
      "\x1b[43m\x1b[30m WARN \x1b[0m \x1b[33mCleared all data from leaderboard table\x1b[0m"
    );
  } catch (err) {
    console.error("Failed to clear database:", err.message);
  } finally {
    db.close();
  }
}

clearDbData();
