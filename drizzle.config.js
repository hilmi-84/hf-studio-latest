import { defineConfig } from 'drizzle-kit';

export default defineConfig({
  schema: './database/schema/index.js',
  out: './database/migrations',
  dialect: 'sqlite',
  dbCredentials: {
    url: process.env.HF_STUDIO_DB_PATH ?? process.env.HF_FIG_DB_PATH ?? process.env.FIGMI_DB_PATH ?? './storage/hf-studio.db',
  },
  verbose: true,
  strict: true,
});
