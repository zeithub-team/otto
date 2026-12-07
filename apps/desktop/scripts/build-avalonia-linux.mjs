#!/usr/bin/env node
/**
 * Linux packages of the Avalonia shell: a .deb (Ubuntu, Debian) and an AppImage.
 *
 * The payload matches the Windows one: the published .NET shell (linux-x64, self-contained),
 * the static UI, the Node compatibility host and a pinned Node runtime, so no system Node
 * is needed. npm dependencies are installed and the packages are built inside a Linux
 * container (Docker), so native modules and file modes are right for Linux.
 * The system WebKitGTK draws the page (libwebkit2gtk-4.1).
 */
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const desktopDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const shellProject = join(desktopDir, 'shell', 'OttoShell.csproj');
const pkg = JSON.parse(readFileSync(join(desktopDir, 'package.json'), 'utf8'));
const releaseDir = join(desktopDir, 'release');
const work = join(releaseDir, 'linux-build');
const payload = join(work, 'zeithub-otto');
const appDir = join(payload, 'app');
const nodeVersion = '20.19.0';

function run(command, args, cwd = desktopDir) {
  const result = spawnSync(command, args, { cwd, stdio: 'inherit', shell: process.platform === 'win32' });
  if (result.status !== 0) process.exit(result.status ?? 1);
}

rmSync(work, { recursive: true, force: true });
mkdirSync(appDir, { recursive: true });

if (!process.argv.includes('--skip-build')) {
  run('npm', ['run', 'build']);
  run('node', ['scripts/build-renderer.mjs']);
}
run('dotnet', ['publish', shellProject, '-c', 'Release', '-r', 'linux-x64', '--self-contained', 'true',
  '-p:PublishSingleFile=false', `-p:Version=${pkg.version}`, '-o', payload, '-nologo', '-v', 'q']);

for (const name of ['dist', 'renderer', 'assets', 'skills', 'skills-library']) {
  const source = join(desktopDir, name);
  if (existsSync(source)) cpSync(source, join(appDir, name), { recursive: true });
}
writeFileSync(join(appDir, 'package.json'), JSON.stringify({
  name: 'zeithub-otto-runtime', private: true, version: pkg.version, dependencies: pkg.dependencies,
}, null, 2));
cpSync(join(desktopDir, 'assets', 'icon.png'), join(work, 'zeithub-otto.png'));

const v = pkg.version;
const script = `set -e
apt-get update -qq && apt-get install -y -qq xz-utils file wget >/dev/null
cd /work/zeithub-otto/app && npm install --omit=dev --package-lock=false --no-audit --no-fund --loglevel=error
cd /work
wget -q https://nodejs.org/dist/v${nodeVersion}/node-v${nodeVersion}-linux-x64.tar.xz
tar -xJf node-v${nodeVersion}-linux-x64.tar.xz
mkdir -p zeithub-otto/runtime && cp node-v${nodeVersion}-linux-x64/bin/node zeithub-otto/runtime/node
rm -rf node-v${nodeVersion}-linux-x64*
chmod 755 zeithub-otto/zeithub.otto zeithub-otto/runtime/node
find zeithub-otto -type d -exec chmod 755 {} +

# ---- .deb
D=/work/deb
mkdir -p $D/DEBIAN $D/opt $D/usr/bin $D/usr/share/applications $D/usr/share/icons/hicolor/512x512/apps
cp -a zeithub-otto $D/opt/zeithub-otto
ln -s /opt/zeithub-otto/zeithub.otto $D/usr/bin/zeithub-otto
cp zeithub-otto.png $D/usr/share/icons/hicolor/512x512/apps/zeithub-otto.png
cat > $D/usr/share/applications/zeithub-otto.desktop <<EOF
[Desktop Entry]
Name=zeithub.otto
Comment=AI coding studio
Exec=/opt/zeithub-otto/zeithub.otto %U
Icon=zeithub-otto
Terminal=false
Type=Application
Categories=Development;IDE;
StartupWMClass=zeithub.otto
EOF
cat > $D/DEBIAN/control <<EOF
Package: zeithub-otto
Version: ${v}
Architecture: amd64
Maintainer: zeithub.team
Depends: libwebkit2gtk-4.1-0, libgtk-3-0, libicu-dev | libicu74 | libicu72 | libicu70, libfontconfig1, libx11-6
Section: devel
Priority: optional
Description: zeithub.otto, a local AI coding studio
 Chat, a tool-using agent, editor, tasks, services and models in one window.
EOF
dpkg-deb --root-owner-group --build $D /out/zeithub-otto-${v}-amd64.deb

# ---- AppImage
A=/work/AppDir
mkdir -p $A/usr/share/icons/hicolor/512x512/apps
cp -a zeithub-otto $A/opt
cp zeithub-otto.png $A/zeithub-otto.png
cp zeithub-otto.png $A/usr/share/icons/hicolor/512x512/apps/
sed 's#Exec=/opt/zeithub-otto/zeithub.otto %U#Exec=zeithub.otto %U#' $D/usr/share/applications/zeithub-otto.desktop > $A/zeithub-otto.desktop
printf '#!/bin/sh\\nHERE="$(dirname "$(readlink -f "$0")")"\\nexec "$HERE/opt/zeithub.otto" "$@"\\n' > $A/AppRun
chmod 755 $A/AppRun
wget -q https://github.com/AppImage/appimagetool/releases/download/continuous/appimagetool-x86_64.AppImage -O /tmp/appimagetool
chmod +x /tmp/appimagetool
ARCH=x86_64 /tmp/appimagetool --appimage-extract-and-run $A /out/zeithub-otto-${v}-x86_64.AppImage >/dev/null
echo done
`;
writeFileSync(join(work, 'pack.sh'), script.replace(/\r/g, ''));
run('docker', ['run', '--rm', '-v', `${work}:/work`, '-v', `${releaseDir}:/out`, 'node:20-bookworm', 'bash', '/work/pack.sh']);
console.log(`[linux] ${join(releaseDir, `zeithub-otto-${v}-amd64.deb`)}`);
console.log(`[linux] ${join(releaseDir, `zeithub-otto-${v}-x86_64.AppImage`)}`);
