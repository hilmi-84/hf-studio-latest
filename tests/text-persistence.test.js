import test from 'node:test';
import assert from 'node:assert/strict';
import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { eq } from 'drizzle-orm';
import * as schema from '../database/schema/index.js';
import {
  NODE_TYPES,
  createDocumentEngine,
  createInitialDocument,
} from '../packages/document-engine/src/index.js';

test('Text Persistence: Document Engine validation, JSON export/import, legacy migration, and SQLite pages.nodes_json round-trip', () => {
  const engine = createDocumentEngine();
  const initialDoc = createInitialDocument(engine);
  assert.equal(engine.validateDocument(initialDoc.id).valid, true);

  const pageId = initialDoc.activePageId;
  const created = engine.createNode(pageId, {
    type: NODE_TYPES.TEXT,
    name: 'Persisted Headline',
    position: { x: 42, y: 84 },
    size: { width: 320, height: 110 },
    rotation: -5,
    opacity: 0.9,
    fills: [{ type: 'SOLID', color: '#38B6FF', visible: true, opacity: 0.8 }],
    text: {
      characters: 'Saved across SQLite\nSecond paragraph',
      fontFamily: 'Courier New',
      fontSize: 22,
      fontWeight: 600,
      fontStyle: 'italic',
      textAlign: 'right',
      verticalAlign: 'bottom',
      lineHeight: 1.5,
      letterSpacing: 1.25,
      paragraphSpacing: 14,
      textDecoration: 'strikethrough',
      textTransform: 'capitalize',
      autoResize: 'none',
    },
  });

  assert.equal(created.text.fills[0].color, '#38B6FF');
  assert.equal(created.text.fills[0].opacity, 0.8);
  assert.equal(created.metadata.text, 'Saved across SQLite\nSecond paragraph');

  // Legacy TEXT node missing node.text hydrates cleanly on importPageNodesJson
  const legacyPage = engine.createPage(initialDoc.id, { name: 'Legacy Page' });
  const legacyJson = JSON.stringify([
    {
      id: 'legacy-text-node',
      type: 'TEXT',
      name: 'Legacy Label',
      position: { x: 10, y: 12 },
      size: { width: 150, height: 32 },
      fills: [{ type: 'SOLID', color: '#0D99FF', visible: true, opacity: 1 }],
      metadata: { text: 'Legacy Metadata Text' },
    },
  ]);
  engine.importPageNodesJson(legacyPage.id, legacyJson);
  const importedLegacy = engine.getNode('legacy-text-node');
  assert.equal(importedLegacy.text.characters, 'Legacy Metadata Text');
  assert.equal(importedLegacy.text.fills[0].color, '#0D99FF');

  // Real SQLite + Drizzle pages.nodes_json persistence round-trip in isolated :memory: DB
  const sqlite = new Database(':memory:');
  sqlite.exec(`
    CREATE TABLE documents (
      id TEXT PRIMARY KEY,
      user_id TEXT,
      folder_id TEXT,
      slug TEXT NOT NULL DEFAULT '',
      title TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'draft',
      schema_version INTEGER NOT NULL DEFAULT 1,
      active_page_id TEXT,
      metadata_json TEXT NOT NULL DEFAULT '{}',
      revision INTEGER NOT NULL DEFAULT 1,
      thumbnail_path TEXT,
      is_trashed INTEGER NOT NULL DEFAULT 0,
      trashed_at INTEGER,
      last_opened_at INTEGER,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );
    CREATE TABLE pages (
      id TEXT PRIMARY KEY,
      document_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      sort_order INTEGER NOT NULL DEFAULT 0,
      background_color TEXT NOT NULL DEFAULT '#3A3A3A',
      nodes_json TEXT NOT NULL DEFAULT '[]',
      metadata_json TEXT NOT NULL DEFAULT '{}',
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );
  `);

  const db = drizzle(sqlite, { schema });
  const now = Date.now();
  const nodesJson = engine.exportPageNodesJson(pageId);

  db.insert(schema.documents).values({
    id: initialDoc.id,
    title: initialDoc.name,
    schemaVersion: initialDoc.schemaVersion,
    createdAt: now,
    updatedAt: now,
  }).run();

  db.insert(schema.pages).values({
    id: pageId,
    documentId: initialDoc.id,
    name: 'Noktura',
    sortOrder: 0,
    backgroundColor: '#3A3A3A',
    nodesJson,
    createdAt: now,
    updatedAt: now,
  }).run();

  const savedPageRow = db.select().from(schema.pages).where(eq(schema.pages.id, pageId)).get();
  assert.ok(savedPageRow);

  const freshEngine = createDocumentEngine();
  const freshDoc = freshEngine.createDocument({ id: initialDoc.id, name: initialDoc.name });
  const freshPage = freshEngine.createPage(freshDoc.id, { id: pageId, name: 'Noktura', setActive: true });
  freshEngine.importPageNodesJson(freshPage.id, savedPageRow.nodesJson);

  const restored = freshEngine.getNode(created.id);
  assert.ok(restored);
  assert.equal(restored.text.characters, 'Saved across SQLite\nSecond paragraph');
  assert.equal(restored.text.fontFamily, 'Courier New');
  assert.equal(restored.text.fontSize, 22);
  assert.equal(restored.text.fontWeight, 600);
  assert.equal(restored.text.fontStyle, 'italic');
  assert.equal(restored.text.textAlign, 'right');
  assert.equal(restored.text.verticalAlign, 'bottom');
  assert.equal(restored.text.lineHeight, 1.5);
  assert.equal(restored.text.letterSpacing, 1.25);
  assert.equal(restored.text.paragraphSpacing, 14);
  assert.equal(restored.text.textDecoration, 'strikethrough');
  assert.equal(restored.text.textTransform, 'capitalize');
  assert.equal(restored.text.autoResize, 'none');
  assert.equal(restored.fills[0].color, '#38B6FF');
  assert.equal(restored.fills[0].opacity, 0.8);
  assert.equal(freshEngine.validateDocument(freshDoc.id).valid, true);

  sqlite.close();
});
