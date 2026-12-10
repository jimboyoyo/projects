-- Marginalia sync schema (Cloudflare D1).
--
-- One-time setup: create a D1 database, bind it to the relay Worker as DB (Settings > Bindings > Add > D1
-- database), then run this file against it once: `wrangler d1 execute <your-db-name> --remote --file=schema.sql`
-- (or paste it into the D1 console's query box on the Cloudflare dashboard). See README.md, "Syncing across
-- devices", for the full setup.
--
-- A student is identified by their class code plus the name they type (name_key is that name, trimmed and
-- lowercased, so "Anna" and " anna " match; name_display keeps what they actually typed, for anything shown
-- back to them). A book is identified by book_key, the same fingerprint the reader already uses to recognise
-- a book it has seen before: "g<gutenberg id>" for library books, "w<source url>" for web links, or
-- "t|title|author|wordcount" for an uploaded file with neither. One row holds one student's state for one
-- book, as a single JSON blob (notes, bookmarks, word list, quiz stats, reading position, and illustration
-- metadata -- never the image bytes themselves, which stay in the picture cache (PICS) this relay already
-- has, fetched back by the same key the reader already uses to show a shared illustration). Keeping each
-- book's state as one JSON cell, instead of a table per kind of note, is deliberately simple: a student reads
-- one device at a time in practice, so the only conflict this needs to resolve is "which device's save is
-- newer", and updated_at (a plain millisecond timestamp) already answers that.

CREATE TABLE IF NOT EXISTS students (
  class_code  TEXT NOT NULL,
  name_key    TEXT NOT NULL,
  name_display TEXT NOT NULL,
  created_at  INTEGER NOT NULL,
  last_seen   INTEGER NOT NULL,
  PRIMARY KEY (class_code, name_key)
);

CREATE TABLE IF NOT EXISTS books (
  class_code  TEXT NOT NULL,
  name_key    TEXT NOT NULL,
  book_key    TEXT NOT NULL,
  title       TEXT NOT NULL,
  author      TEXT NOT NULL,
  state_json  TEXT NOT NULL,   -- notes, marks, words, wstats, pos, wc, total, plates (metadata only), art, vstyle,
                                -- and chapters too, but only for an uploaded file that has no gid/source to refetch from
  updated_at  INTEGER NOT NULL,
  PRIMARY KEY (class_code, name_key, book_key),
  FOREIGN KEY (class_code, name_key) REFERENCES students(class_code, name_key)
);

CREATE INDEX IF NOT EXISTS books_by_student_time ON books (class_code, name_key, updated_at);
