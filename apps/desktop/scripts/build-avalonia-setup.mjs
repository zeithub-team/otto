#!/usr/bin/env node
/**
 * Creates the Windows installer for the Avalonia shell.
 *
 * The old Electron builder is intentionally not involved: the payload contains
 * the published .NET shell, the static UI, the Node compatibility host and a
 * pinned Node runtime, so the installed app does not depend on a system Node.
 */
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { execFileSync, spawnSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const desktopDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const rootDir = resolve(desktopDir, '..', '..');
const shellProject = join(desktopDir, 'shell', 'OttoShell.csproj');
const setupProject = join(desktopDir, 'installer', 'setup', 'Setup.csproj');
const pkg = JSON.parse(readFileSync(join(desktopDir, 'package.json'), 'utf8'));
const releaseDir = join(desktopDir, 'release');
const payload = join(releaseDir, 'avalonia-unpacked');
const appDir = join(payload, 'app');
const nodeVersion = '20.19.0';

function run(command, args, cwd = desktopDir) {
  const result = spawnSync(command, args, { cwd, stdio: 'inherit', shell: process.platform === 'win32' });
  if (result.status !== 0) process.exit(result.status ?? 1);
}

rmSync(payload, { recursive: true, force: true });
mkdirSync(appDir, { recursive: true });

run('npm', ['run', 'build']);
run('node', ['scripts/build-renderer.mjs']);
run('dotnet', ['publish', shellProject, '-c', 'Release', '-r', 'win-x64', '--self-contained', 'true',
  '-p:PublishSingleFile=false', `-p:Version=${pkg.version}`, '-o', payload, '-nologo', '-v', 'q']);

for (const name of ['dist', 'renderer', 'assets', 'skills', 'skills-library']) {
  const source = join(desktopDir, name);
  if (existsSync(source)) cpSync(source, join(appDir, name), { recursive: true });
}

// Install only the packages used by the compatibility server, outside the repo.
writeFileSync(join(appDir, 'package.json'), JSON.stringify({
  name: 'zeithub-otto-runtime', private: true, version: pkg.version, dependencies: pkg.dependencies,
}, null, 2));
run('npm', ['install', '--omit=dev', '--package-lock=false', '--no-audit', '--no-fund'], appDir);

const runtime = join(payload, 'runtime');
const temp = join(releaseDir, '.node-runtime');
const archive = join(temp, `node-v${nodeVersion}-win-x64.zip`);
rmSync(temp, { recursive: true, force: true });
mkdirSync(temp, { recursive: true });
console.log(`[runtime] downloading Node ${nodeVersion}`);
const response = await fetch(`https://nodejs.org/dist/v${nodeVersion}/node-v${nodeVersion}-win-x64.zip`);
if (!response.ok) throw new Error(`Node download failed: ${response.status} ${response.statusText}`);
writeFileSync(archive, Buffer.from(await response.arrayBuffer()));
execFileSync(join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe'), ['-xf', archive, '-C', temp], { stdio: 'inherit' });
mkdirSync(runtime, { recursive: true });
cpSync(join(temp, `node-v${nodeVersion}-win-x64`, 'node.exe'), join(runtime, 'node.exe'));
rmSync(temp, { recursive: true, force: true });

const setupDir = join(desktopDir, 'installer', 'setup');
const payloadDir = join(setupDir, 'payload');
const zip = join(payloadDir, 'payload.zip');
mkdirSync(payloadDir, { recursive: true });
rmSync(zip, { force: true });
execFileSync(join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe'), ['-a', '-c', '-f', zip, '-C', payload, '.'], { stdio: 'inherit' });

const out = join(setupDir, 'bin', 'publish');
rmSync(out, { recursive: true, force: true });
run('dotnet', ['publish', setupProject, '-c', 'Release', '-r', 'win-x64', '--self-contained', 'true',
  `-p:Version=${pkg.version}`, '-p:PublishSingleFile=true', '-p:IncludeNativeLibrariesForSelfExtract=true',
  '-p:EnableCompressionInSingleFile=true', '-o', out, '-nologo', '-v', 'q']);
const target = join(releaseDir, `zeithub-otto-setup-${pkg.version}.exe`);
cpSync(join(out, 'zeithub-otto-setup.exe'), target);
rmSync(zip, { force: true });
console.log(`[setup] ${target}`);
