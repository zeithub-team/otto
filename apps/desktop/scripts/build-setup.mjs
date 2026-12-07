#!/usr/bin/env node
/**
 * Builds the dark WPF installer (installer/setup) around the unpacked app:
 *   release\win-unpacked → installer\setup\payload\payload.zip → release\zeithub-otto-setup-<version>.exe
 * Needs the .NET 8 SDK. Wired into `dist:win` after `electron-builder --win dir`.
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const desktopDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pkg = JSON.parse(fs.readFileSync(path.join(desktopDir, 'package.json'), 'utf8'));
const releaseDir = path.join(desktopDir, 'release');
const unpacked = [path.join(releaseDir, 'win-unpacked'), path.join(releaseDir, `v${pkg.version}`, 'win-unpacked')].find((d) => fs.existsSync(d));
if (!unpacked) {
  console.error('[setup] release\\win-unpacked не найден — сначала electron-builder --win dir');
  process.exit(1);
}

const setupDir = path.join(desktopDir, 'installer', 'setup');
const payloadDir = path.join(setupDir, 'payload');
const zip = path.join(payloadDir, 'payload.zip');
fs.mkdirSync(payloadDir, { recursive: true });
fs.rmSync(zip, { force: true });
console.log('[setup] упаковываю', path.relative(desktopDir, unpacked));
// Windows tar (bsdtar) writes zip with -a when the name ends in .zip
execFileSync(process.platform === 'win32' ? path.join(process.env.SystemRoot ?? 'C:\Windows', 'System32', 'tar.exe') : 'tar', ['-a', '-c', '-f', zip, '-C', unpacked, '.'], { stdio: 'inherit' });

const out = path.join(setupDir, 'bin', 'publish');
fs.rmSync(out, { recursive: true, force: true });
console.log('[setup] собираю установщик');
execFileSync('dotnet', [
  'publish', path.join(setupDir, 'Setup.csproj'), '-c', 'Release', '-r', 'win-x64', '--self-contained', 'true',
  `-p:Version=${pkg.version}`, '-p:PublishSingleFile=true', '-p:IncludeNativeLibrariesForSelfExtract=true',
  '-p:EnableCompressionInSingleFile=true', '-o', out, '-nologo', '-v', 'q',
], { stdio: 'inherit' });

const target = path.join(releaseDir, `zeithub-otto-setup-${pkg.version}.exe`);
fs.copyFileSync(path.join(out, 'zeithub-otto-setup.exe'), target);
fs.rmSync(zip, { force: true });
console.log(`[setup] ${path.relative(desktopDir, target)} (${Math.round(fs.statSync(target).size / 1048576)} MB)`);
