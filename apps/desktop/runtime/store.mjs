import { DatabaseSync } from "node:sqlite";
import { randomUUID } from "node:crypto";

export class Store {
  constructor(path) {
    this.db = new DatabaseSync(path);
    if (Number(this.db.prepare("PRAGMA user_version").get().user_version) > 1) {
      this.db.close();
      throw new Error(
        "数据库来自更新版本，请使用更新版 TagClaw；不会降级修改数据库。",
      );
    }
    this.db.exec(`PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;
      CREATE TABLE IF NOT EXISTS documents (kind TEXT NOT NULL, id TEXT NOT NULL, body TEXT NOT NULL, updated INTEGER NOT NULL, PRIMARY KEY(kind,id));
      PRAGMA user_version=1;`);
  }
  get(kind, id) {
    const row = this.db
      .prepare("SELECT body FROM documents WHERE kind=? AND id=?")
      .get(kind, id);
    return row ? JSON.parse(row.body) : null;
  }
  list(kind) {
    return this.db
      .prepare("SELECT body FROM documents WHERE kind=? ORDER BY updated DESC")
      .all(kind)
      .map((row) => JSON.parse(row.body));
  }
  put(kind, value) {
    const row = {
      ...value,
      id: value.id || randomUUID(),
      updatedAt: Date.now(),
    };
    this.db
      .prepare(
        "INSERT INTO documents VALUES(?,?,?,?) ON CONFLICT(kind,id) DO UPDATE SET body=excluded.body,updated=excluded.updated",
      )
      .run(kind, row.id, JSON.stringify(row), row.updatedAt);
    return row;
  }
  remove(kind, id) {
    this.db
      .prepare("DELETE FROM documents WHERE kind=? AND id=?")
      .run(kind, id);
  }
  close() {
    this.db.close();
  }
}
