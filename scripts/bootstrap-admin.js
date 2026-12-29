import readline from 'node:readline/promises';
import { stdin as input, stdout as output } from 'node:process';
import { closeDatabase, getDatabase } from '../apps/server/src/database/client.js';
import { bootstrapFirstAdmin, hasAnyAdmin } from '../apps/server/src/services/authService.js';

function parseCliArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (token.startsWith('--')) {
      const key = token.slice(2);
      const next = argv[i + 1];
      if (next && !next.startsWith('--')) {
        args[key] = next;
        i += 1;
      } else {
        args[key] = 'true';
      }
    }
  }
  return args;
}

async function promptMissingFields(args) {
  const rl = readline.createInterface({ input, output });
  try {
    const username = args.username || await rl.question('Admin username (3-32 chars, lowercase): ');
    const email = args.email || await rl.question('Admin email: ');
    const displayName = args.displayName || args['display-name'] || await rl.question('Display name [Administrator]: ');
    const password = args.password || await rl.question('Admin password (min 8 chars): ');
    const secret = args.secret || process.env.BOOTSTRAP_SECRET || '';
    return {
      username,
      email,
      displayName: displayName || 'Administrator',
      password,
      secret,
    };
  } finally {
    rl.close();
  }
}

async function main() {
  getDatabase();

  if (hasAnyAdmin()) {
    console.error('Error: An administrator account already exists. Initial bootstrap is permanently locked.');
    process.exitCode = 1;
    closeDatabase();
    return;
  }

  const args = parseCliArgs(process.argv.slice(2));
  const payload = args.username && args.email && args.password
    ? {
        username: args.username,
        email: args.email,
        displayName: args.displayName || args['display-name'] || args.username,
        password: args.password,
        secret: args.secret || process.env.BOOTSTRAP_SECRET || '',
      }
    : await promptMissingFields(args);

  const user = await bootstrapFirstAdmin({
    username: payload.username,
    email: payload.email,
    displayName: payload.displayName,
    password: payload.password,
    providedSecret: payload.secret,
  });

  console.log(JSON.stringify({
    status: 'created',
    admin: {
      id: user.id,
      username: user.username,
      email: user.email,
      displayName: user.displayName,
      role: user.role,
    },
  }, null, 2));

  closeDatabase();
}

main().catch((err) => {
  console.error(err?.message || 'Bootstrap failed.');
  closeDatabase();
  process.exitCode = 1;
});
