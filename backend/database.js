import sqlite3 from 'sqlite3';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const dbPath = path.join(__dirname, 'database.db');

// Connect to SQLite Database
const rawDb = new sqlite3.Database(dbPath);

// Enable foreign keys
rawDb.run('PRAGMA foreign_keys = ON;');

// Promise-based wrapper for SQLite operations
export const db = {
  run(sql, params = []) {
    return new Promise((resolve, reject) => {
      rawDb.run(sql, params, function (err) {
        if (err) reject(err);
        else resolve({ lastID: this.lastID, changes: this.changes });
      });
    });
  },
  get(sql, params = []) {
    return new Promise((resolve, reject) => {
      rawDb.get(sql, params, (err, row) => {
        if (err) reject(err);
        else resolve(row);
      });
    });
  },
  all(sql, params = []) {
    return new Promise((resolve, reject) => {
      rawDb.all(sql, params, (err, rows) => {
        if (err) reject(err);
        else resolve(rows);
      });
    });
  },
  exec(sql) {
    return new Promise((resolve, reject) => {
      rawDb.exec(sql, (err) => {
        if (err) reject(err);
        else resolve();
      });
    });
  }
};

// Initialize Tables and Seed Initial Data
export async function initDatabase() {
  // Create tables
  await db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      display_name TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS groups (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      description TEXT
    );

    CREATE TABLE IF NOT EXISTS group_memberships (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      group_id INTEGER NOT NULL,
      user_id INTEGER NOT NULL,
      joined_at TEXT NOT NULL, -- YYYY-MM-DD
      left_at TEXT,            -- YYYY-MM-DD (NULL means active)
      FOREIGN KEY (group_id) REFERENCES groups(id) ON DELETE CASCADE,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS expenses (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      group_id INTEGER NOT NULL,
      paid_by_user_id INTEGER NOT NULL,
      description TEXT NOT NULL,
      amount_cents INTEGER NOT NULL,
      currency TEXT NOT NULL DEFAULT 'INR',
      exchange_rate REAL NOT NULL DEFAULT 1.0,
      split_type TEXT NOT NULL, -- 'equal', 'unequal', 'percentage', 'share'
      expense_date TEXT NOT NULL, -- YYYY-MM-DD
      notes TEXT,
      FOREIGN KEY (group_id) REFERENCES groups(id) ON DELETE CASCADE,
      FOREIGN KEY (paid_by_user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS expense_splits (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      expense_id INTEGER NOT NULL,
      user_id INTEGER NOT NULL,
      amount_cents INTEGER NOT NULL,
      split_value REAL, -- percentage, share, or custom split value
      FOREIGN KEY (expense_id) REFERENCES expenses(id) ON DELETE CASCADE,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS settlements (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      group_id INTEGER NOT NULL,
      payer_id INTEGER NOT NULL,
      payee_id INTEGER NOT NULL,
      amount_cents INTEGER NOT NULL,
      currency TEXT NOT NULL DEFAULT 'INR',
      exchange_rate REAL NOT NULL DEFAULT 1.0,
      settlement_date TEXT NOT NULL, -- YYYY-MM-DD
      notes TEXT,
      FOREIGN KEY (group_id) REFERENCES groups(id) ON DELETE CASCADE,
      FOREIGN KEY (payer_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (payee_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS imports (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      filename TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'draft', -- 'draft', 'committed'
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS import_anomalies (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      import_id INTEGER NOT NULL,
      row_number INTEGER NOT NULL,
      description TEXT NOT NULL,
      anomaly_type TEXT NOT NULL,
      raw_row_data TEXT NOT NULL, -- JSON string representation
      suggested_action TEXT NOT NULL,
      resolved_action TEXT,
      status TEXT NOT NULL DEFAULT 'pending', -- 'pending', 'resolved', 'ignored'
      FOREIGN KEY (import_id) REFERENCES imports(id) ON DELETE CASCADE
    );
  `);

  // Seed Users
  const defaultUsers = [
    { username: 'aisha', name: 'Aisha' },
    { username: 'rohan', name: 'Rohan' },
    { username: 'priya', name: 'Priya' },
    { username: 'meera', name: 'Meera' },
    { username: 'sam', name: 'Sam' },
    { username: 'dev', name: 'Dev' }
  ];

  for (const u of defaultUsers) {
    // Check if user already exists
    const existing = await db.get('SELECT * FROM users WHERE username = ?', [u.username]);
    if (!existing) {
      await db.run(
        'INSERT INTO users (username, password_hash, display_name) VALUES (?, ?, ?)',
        [u.username, 'sha256:pbkdf2:dummy_password', u.name]
      );
    }
  }

  // Seed Default Group
  let group = await db.get('SELECT * FROM groups WHERE name = ?', ['Flat 204 Share']);
  if (!group) {
    const result = await db.run('INSERT INTO groups (name, description) VALUES (?, ?)', [
      'Flat 204 Share',
      'Shared household and trip expenses for flatmates'
    ]);
    group = { id: result.lastID };
  }

  // Seed memberships with dynamic join/leave dates
  // Aisha, Rohan, Priya: joined Feb 1, 2026, still active
  // Meera: joined Feb 1, 2026, left March 31, 2026
  // Sam: joined April 8, 2026, still active
  // Dev: joined Feb 1, 2026, left March 31, 2026 (guest during trip)
  const memberships = [
    { username: 'aisha', joined: '2026-02-01', left: null },
    { username: 'rohan', joined: '2026-02-01', left: null },
    { username: 'priya', joined: '2026-02-01', left: null },
    { username: 'meera', joined: '2026-02-01', left: '2026-03-31' },
    { username: 'sam', joined: '2026-04-08', left: null },
    { username: 'dev', joined: '2026-02-01', left: '2026-03-31' }
  ];

  for (const m of memberships) {
    const user = await db.get('SELECT id FROM users WHERE username = ?', [m.username]);
    if (user) {
      const existing = await db.get(
        'SELECT * FROM group_memberships WHERE group_id = ? AND user_id = ?',
        [group.id, user.id]
      );
      if (!existing) {
        await db.run(
          'INSERT INTO group_memberships (group_id, user_id, joined_at, left_at) VALUES (?, ?, ?, ?)',
          [group.id, user.id, m.joined, m.left]
        );
      } else {
        // Ensure membership dates are correct even if seeded previously
        await db.run(
          'UPDATE group_memberships SET joined_at = ?, left_at = ? WHERE id = ?',
          [m.joined, m.left, existing.id]
        );
      }
    }
  }

  console.log('Database initialized successfully.');
}
