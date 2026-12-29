import { closeDatabase, getDatabase, getDatabaseDiagnostics } from './client.js';

getDatabase();
const diagnostics = getDatabaseDiagnostics();
console.log('HF Studio SQLite migrations complete:', JSON.stringify(diagnostics));
closeDatabase();
