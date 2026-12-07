/**
 * Server entry for the light desktop shell (shell/, C# + WebView2): the same embedded server the
 * Electron main process starts (main/server.ts), run by a bundled node.exe. Prints
 * `OTTO_READY <port>` once listening; exits when the shell's stdin closes (the shell is gone).
 *
 * Env from the shell: OTTO_DATA (user data folder, the same one Electron used), OTTO_APP (the
 * folder with dist/, renderer/, skills/), OTTO_SESSION_TOKEN.
 */
import * as fs from 'fs';
import * as path from 'path';
import { startServer } from '../server/index';
import { configuredPort } from '../server/appconfig';

const PREFERRED_PORT = 43117;

async function main(): Promise<void> {
  const dataDir = process.env.OTTO_DATA ?? path.join(process.env.APPDATA ?? '.', '@otto', 'desktop');
  const appDir = process.env.OTTO_APP ?? path.resolve(__dirname, '..', '..');
  fs.mkdirSync(dataDir, { recursive: true });

  const envFile = path.join(dataDir, '.env');
  if (fs.existsSync(envFile)) {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    (require('dotenv') as typeof import('dotenv')).config({ path: envFile, quiet: true });
  }
  const base = {
    host: '127.0.0.1',
    dbPath: process.env.OTTO_DB ?? path.join(dataDir, 'app.db'),
    workspaceRoot: process.env.WORKSPACE_ROOT ?? path.join(dataDir, 'workspace'),
    rendererDir: path.join(appDir, 'renderer'),
  };
  // behind the C# server (shell/) the port is private and fixed by the shell
  const preferred = process.env.OTTO_FIXED_PORT === '1' && process.env.OTTO_PORT
    ? Number(process.env.OTTO_PORT)
    : configuredPort(dataDir, { ...process.env, OTTO_PORT: process.env.OTTO_PORT ?? String(PREFERRED_PORT) });
  let running = null;
  for (let p = preferred; p <= preferred + 15 && !running; p++) {
    try {
      running = await startServer({ ...base, port: p });
    } catch (exc) {
      if ((exc as NodeJS.ErrnoException).code !== 'EADDRINUSE') throw exc;
    }
  }
  running ??= await startServer({ ...base, port: 0 });
  process.stdout.write(`OTTO_READY ${running.port}\n`);

  const stop = (): void => { void running?.close().finally(() => process.exit(0)); };
  process.stdin.on('end', stop);
  process.stdin.on('close', stop);
  process.stdin.resume();
  process.on('SIGTERM', stop);
}

main().catch((exc) => {
  process.stderr.write(`OTTO_FAILED ${exc instanceof Error ? exc.stack ?? exc.message : String(exc)}\n`);
  process.exit(1);
});
