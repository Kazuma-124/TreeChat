use crate::error::AppResult;
use rusqlite::Connection;
use std::path::Path;

pub fn open(path: &Path) -> AppResult<Connection> {
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent)?;
    }
    let conn = Connection::open(path)?;
    conn.execute_batch(
        "
        PRAGMA foreign_keys = ON;
        PRAGMA journal_mode = WAL;
        ",
    )?;
    migrate(&conn)?;
    seed(&conn)?;
    Ok(conn)
}

fn migrate(conn: &Connection) -> AppResult<()> {
    conn.execute_batch(
        "
        CREATE TABLE IF NOT EXISTS settings (
          key TEXT PRIMARY KEY,
          value TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS conversations (
          id TEXT PRIMARY KEY,
          title TEXT NOT NULL,
          operation_rule TEXT NOT NULL DEFAULT 'generic',
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS groups (
          id TEXT PRIMARY KEY,
          kind TEXT NOT NULL,
          conversation_id TEXT,
          name TEXT NOT NULL,
          is_default INTEGER NOT NULL DEFAULT 0,
          created_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS units (
          id TEXT PRIMARY KEY,
          source_conversation_id TEXT,
          home_group_id TEXT NOT NULL,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS messages (
          id TEXT PRIMARY KEY,
          unit_id TEXT NOT NULL,
          position INTEGER NOT NULL,
          role TEXT NOT NULL,
          body TEXT NOT NULL,
          FOREIGN KEY(unit_id) REFERENCES units(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS attachments (
          id TEXT PRIMARY KEY,
          owner_kind TEXT NOT NULL,
          owner_id TEXT NOT NULL,
          kind TEXT NOT NULL,
          name TEXT NOT NULL,
          mime TEXT NOT NULL,
          stored_path TEXT,
          text_content TEXT,
          position INTEGER NOT NULL
        );

        CREATE TABLE IF NOT EXISTS group_items (
          id TEXT PRIMARY KEY,
          group_id TEXT NOT NULL,
          parent_id TEXT,
          unit_id TEXT NOT NULL,
          position INTEGER NOT NULL,
          UNIQUE(group_id, unit_id),
          FOREIGN KEY(group_id) REFERENCES groups(id) ON DELETE CASCADE,
          FOREIGN KEY(unit_id) REFERENCES units(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS pool_items (
          id TEXT PRIMARY KEY,
          conversation_id TEXT NOT NULL,
          unit_id TEXT NOT NULL,
          position INTEGER NOT NULL,
          UNIQUE(conversation_id, unit_id),
          FOREIGN KEY(conversation_id) REFERENCES conversations(id) ON DELETE CASCADE,
          FOREIGN KEY(unit_id) REFERENCES units(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS aliases (
          id TEXT PRIMARY KEY,
          unit_id TEXT NOT NULL,
          phrase TEXT NOT NULL,
          position INTEGER NOT NULL,
          FOREIGN KEY(unit_id) REFERENCES units(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS drafts (
          conversation_id TEXT PRIMARY KEY,
          body TEXT NOT NULL DEFAULT '',
          FOREIGN KEY(conversation_id) REFERENCES conversations(id) ON DELETE CASCADE
        );
        ",
    )?;
    Ok(())
}

fn seed(conn: &Connection) -> AppResult<()> {
    let defaults = [
        ("api_base", "https://api.openai.com/v1"),
        ("model", "gpt-4.1"),
        ("context_window", "128000"),
        ("window_margin", "10000"),
    ];
    for (key, value) in defaults {
        conn.execute(
            "INSERT OR IGNORE INTO settings(key, value) VALUES (?1, ?2)",
            [key, value],
        )?;
    }

    let default_count: i64 = conn.query_row(
        "SELECT COUNT(*) FROM groups WHERE is_default = 1",
        [],
        |row| row.get(0),
    )?;
    if default_count == 0 {
        let id = uuid::Uuid::new_v4().to_string();
        let now = now();
        conn.execute(
            "INSERT INTO groups(id, kind, conversation_id, name, is_default, created_at)
             VALUES (?1, 'user', NULL, '默认分组', 1, ?2)",
            rusqlite::params![id, now],
        )?;
    }

    let conv_count: i64 =
        conn.query_row("SELECT COUNT(*) FROM conversations", [], |row| row.get(0))?;
    if conv_count == 0 {
        create_conversation(conn, "新对话")?;
    } else {
        let current = get_setting(conn, "current_conversation_id")?;
        if current.is_none() {
            let id: String = conn.query_row(
                "SELECT id FROM conversations ORDER BY updated_at DESC LIMIT 1",
                [],
                |row| row.get(0),
            )?;
            set_setting(conn, "current_conversation_id", &id)?;
        }
    }
    Ok(())
}

pub fn now() -> String {
    chrono::Utc::now().to_rfc3339()
}

pub fn get_setting(conn: &Connection, key: &str) -> AppResult<Option<String>> {
    let mut stmt = conn.prepare("SELECT value FROM settings WHERE key = ?1")?;
    let mut rows = stmt.query([key])?;
    if let Some(row) = rows.next()? {
        Ok(Some(row.get(0)?))
    } else {
        Ok(None)
    }
}

pub fn set_setting(conn: &Connection, key: &str, value: &str) -> AppResult<()> {
    conn.execute(
        "INSERT INTO settings(key, value) VALUES (?1, ?2)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value",
        [key, value],
    )?;
    Ok(())
}

pub fn create_conversation(conn: &Connection, title: &str) -> AppResult<String> {
    let id = uuid::Uuid::new_v4().to_string();
    let group_id = uuid::Uuid::new_v4().to_string();
    let now = now();
    conn.execute(
        "INSERT INTO conversations(id, title, operation_rule, created_at, updated_at)
         VALUES (?1, ?2, 'generic', ?3, ?3)",
        rusqlite::params![id, title, now],
    )?;
    conn.execute(
        "INSERT INTO groups(id, kind, conversation_id, name, is_default, created_at)
         VALUES (?1, 'conversation', ?2, ?3, 0, ?4)",
        rusqlite::params![group_id, id, title, now],
    )?;
    conn.execute(
        "INSERT INTO drafts(conversation_id, body) VALUES (?1, '')",
        [&id],
    )?;
    set_setting(conn, "current_conversation_id", &id)?;
    Ok(id)
}
