#!/usr/bin/env node
/**
 * Create or update a Super Admin user in PostgreSQL `users` table.
 * Usage:
 *   DATABASE_URL="postgresql://admin:pw@localhost:5432/share_db" \
 *     node scripts/create-admin.mjs <username> <password>
 */
import bcrypt from "bcryptjs";
import pg from "pg";

const [, , rawUsername, password] = process.argv;

if (!rawUsername || !password) {
  console.error("Usage: node scripts/create-admin.mjs <username> <password>");
  process.exit(1);
}

if (!process.env.DATABASE_URL) {
  console.error("Error: DATABASE_URL environment variable is required.");
  process.exit(1);
}

const username = rawUsername.trim().toLowerCase();
const passwordHash = await bcrypt.hash(password, 10);

const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
await client.connect();
try {
  await client.query(`
    CREATE TABLE IF NOT EXISTS users (
      id            SERIAL PRIMARY KEY,
      username      VARCHAR(50) UNIQUE NOT NULL,
      password_hash VARCHAR(255) NOT NULL,
      is_admin      BOOLEAN DEFAULT FALSE,
      created_at    TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
    );
  `);
  await client.query(
    `INSERT INTO users (username, password_hash, is_admin)
     VALUES ($1, $2, TRUE)
     ON CONFLICT (username)
     DO UPDATE SET password_hash = EXCLUDED.password_hash, is_admin = TRUE`,
    [username, passwordHash]
  );
  console.log(`Admin user "${username}" created/updated successfully.`);
} finally {
  await client.end();
}
