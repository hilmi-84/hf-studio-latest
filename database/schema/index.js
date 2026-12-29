import { index, integer, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';

export const users = sqliteTable(
  'users',
  {
    id: text('id').primaryKey(),
    username: text('username').notNull().unique(),
    email: text('email').notNull().unique(),
    displayName: text('display_name').notNull(),
    role: text('role').notNull().default('user'),
    status: text('status').notNull().default('active'),
    passwordHash: text('password_hash').notNull(),
    mustChangePassword: integer('must_change_password', { mode: 'boolean' }).notNull().default(false),
    lastLoginAt: integer('last_login_at', { mode: 'number' }),
    createdAt: integer('created_at', { mode: 'number' }).notNull(),
    updatedAt: integer('updated_at', { mode: 'number' }).notNull(),
  },
  (table) => [
    index('users_role_idx').on(table.role),
    index('users_status_idx').on(table.status),
  ],
);

export const userSessions = sqliteTable(
  'user_sessions',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    tokenHash: text('token_hash').notNull().unique(),
    csrfToken: text('csrf_token').notNull(),
    ipAddress: text('ip_address'),
    userAgent: text('user_agent'),
    expiresAt: integer('expires_at', { mode: 'number' }).notNull(),
    lastSeenAt: integer('last_seen_at', { mode: 'number' }).notNull(),
    createdAt: integer('created_at', { mode: 'number' }).notNull(),
  },
  (table) => [
    index('user_sessions_user_id_idx').on(table.userId),
    index('user_sessions_expires_at_idx').on(table.expiresAt),
  ],
);

export const folders = sqliteTable(
  'folders',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    parentId: text('parent_id').references(() => folders.id, { onDelete: 'set null' }),
    name: text('name').notNull(),
    slug: text('slug').notNull(),
    isTrashed: integer('is_trashed', { mode: 'boolean' }).notNull().default(false),
    trashedAt: integer('trashed_at', { mode: 'number' }),
    createdAt: integer('created_at', { mode: 'number' }).notNull(),
    updatedAt: integer('updated_at', { mode: 'number' }).notNull(),
  },
  (table) => [
    index('folders_user_id_idx').on(table.userId),
    index('folders_parent_id_idx').on(table.parentId),
    index('folders_is_trashed_idx').on(table.isTrashed),
    index('folders_user_trashed_idx').on(table.userId, table.isTrashed),
    uniqueIndex('folders_user_slug_unique').on(table.userId, table.slug),
  ],
);

export const documents = sqliteTable(
  'documents',
  {
    id: text('id').primaryKey(),
    userId: text('user_id').references(() => users.id, { onDelete: 'restrict' }),
    folderId: text('folder_id').references(() => folders.id, { onDelete: 'set null' }),
    slug: text('slug').notNull().default(''),
    title: text('title').notNull(),
    status: text('status').notNull().default('draft'),
    schemaVersion: integer('schema_version').notNull().default(1),
    activePageId: text('active_page_id'),
    metadataJson: text('metadata_json').notNull().default('{}'),
    revision: integer('revision').notNull().default(1),
    thumbnailPath: text('thumbnail_path'),
    isTrashed: integer('is_trashed', { mode: 'boolean' }).notNull().default(false),
    trashedAt: integer('trashed_at', { mode: 'number' }),
    lastOpenedAt: integer('last_opened_at', { mode: 'number' }),
    createdAt: integer('created_at', { mode: 'number' }).notNull(),
    updatedAt: integer('updated_at', { mode: 'number' }).notNull(),
  },
  (table) => [
    index('documents_user_id_idx').on(table.userId),
    index('documents_folder_id_idx').on(table.folderId),
    uniqueIndex('documents_user_slug_unique').on(table.userId, table.slug),
    index('documents_status_idx').on(table.status),
    index('documents_is_trashed_idx').on(table.isTrashed),
    index('documents_last_opened_at_idx').on(table.lastOpenedAt),
    index('documents_updated_at_idx').on(table.updatedAt),
    index('documents_user_trashed_folder_idx').on(table.userId, table.isTrashed, table.folderId),
    index('documents_user_trashed_opened_idx').on(table.userId, table.isTrashed, table.lastOpenedAt),
  ],
);

export const pages = sqliteTable(
  'pages',
  {
    id: text('id').primaryKey(),
    documentId: text('document_id')
      .notNull()
      .references(() => documents.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    sortOrder: integer('sort_order').notNull().default(0),
    backgroundColor: text('background_color').notNull().default('#3A3A3A'),
    nodesJson: text('nodes_json').notNull().default('[]'),
    metadataJson: text('metadata_json').notNull().default('{}'),
    createdAt: integer('created_at', { mode: 'number' }).notNull(),
    updatedAt: integer('updated_at', { mode: 'number' }).notNull(),
  },
  (table) => [
    index('pages_document_sort_idx').on(table.documentId, table.sortOrder),
  ],
);

export const assets = sqliteTable(
  'assets',
  {
    id: text('id').primaryKey(),
    userId: text('user_id').references(() => users.id, { onDelete: 'set null' }),
    documentId: text('document_id').references(() => documents.id, { onDelete: 'set null' }),
    fileName: text('file_name').notNull(),
    mimeType: text('mime_type').notNull(),
    byteSize: integer('byte_size').notNull(),
    storagePath: text('storage_path').notNull(),
    createdAt: integer('created_at', { mode: 'number' }).notNull(),
  },
  (table) => [
    index('assets_user_id_idx').on(table.userId),
    index('assets_document_id_idx').on(table.documentId),
    index('assets_storage_path_idx').on(table.storagePath),
  ],
);

export const auditLogs = sqliteTable(
  'audit_logs',
  {
    id: text('id').primaryKey(),
    actorUserId: text('actor_user_id').references(() => users.id, { onDelete: 'set null' }),
    targetUserId: text('target_user_id').references(() => users.id, { onDelete: 'set null' }),
    action: text('action').notNull(),
    detailsJson: text('details_json').notNull().default('{}'),
    createdAt: integer('created_at', { mode: 'number' }).notNull(),
  },
  (table) => [
    index('audit_logs_created_at_idx').on(table.createdAt),
    index('audit_logs_actor_user_id_idx').on(table.actorUserId),
  ],
);
