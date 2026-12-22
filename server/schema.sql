CREATE TABLE IF NOT EXISTS workspaces (
 uid TEXT PRIMARY KEY, version INTEGER NOT NULL, data TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS revisions (
 uid TEXT, draft TEXT, revision INTEGER, data TEXT,
 PRIMARY KEY(uid,draft,revision)
);
CREATE TABLE IF NOT EXISTS publications (
 slug TEXT PRIMARY KEY, uid TEXT, draft TEXT, revision INTEGER
);
CREATE TABLE IF NOT EXISTS published_pdf_artifacts (
 id TEXT PRIMARY KEY, uid TEXT NOT NULL, draft TEXT NOT NULL, revision INTEGER NOT NULL,
 pdf BLOB NOT NULL, created_at INTEGER NOT NULL
);
CREATE TRIGGER IF NOT EXISTS update_workspace AFTER UPDATE ON workspaces BEGIN
 DELETE FROM revisions WHERE uid=new.uid AND draft NOT IN (SELECT json_extract(value,'$.id') FROM json_each(new.data,'$.drafts'));
 INSERT OR IGNORE INTO revisions SELECT new.uid,json_extract(value,'$.id'),json_extract(value,'$.revision'),value FROM json_each(new.data,'$.drafts');
 DELETE FROM publications WHERE uid=new.uid;
 INSERT INTO publications SELECT json_extract(value,'$.slug'),new.uid,json_extract(value,'$.id'),json_extract(value,'$.publishedRevision') FROM json_each(new.data,'$.drafts') WHERE json_extract(value,'$.slug') IS NOT NULL;
END;
CREATE TABLE IF NOT EXISTS private_resume_pdfs (
 uid TEXT NOT NULL, draft TEXT NOT NULL, revision INTEGER NOT NULL,
 pdf BLOB NOT NULL, created_at INTEGER NOT NULL,
 PRIMARY KEY(uid,draft,revision)
);
CREATE TRIGGER IF NOT EXISTS clean_private_resume_pdfs AFTER UPDATE ON workspaces BEGIN
 DELETE FROM private_resume_pdfs WHERE uid=new.uid AND draft NOT IN (SELECT json_extract(value,'$.id') FROM json_each(new.data,'$.drafts'));
END;
