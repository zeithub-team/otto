/**
 * Background mode (Windows/Linux): closing the window hides it and otto keeps running in the
 * notification area — agents, schedules and access from other devices go on. The tray icon
 * shows the window again; its menu has start-with-Windows and the real exit.
 */
import { app, BrowserWindow, Menu, Notification, Tray, nativeImage, shell } from 'electron';

let tray: Tray | null = null;
let quitting = false;
let hintShown = false;

const ru = (): boolean => app.getLocale().toLowerCase().startsWith('ru');
const L = (r: string, e: string): string => (ru() ? r : e);

export const isQuitting = (): boolean => quitting;

export function quitApp(): void {
  quitting = true;
  app.quit();
}

export function showWindow(win: BrowserWindow | null): void {
  if (!win) return;
  if (win.isMinimized()) win.restore();
  if (!win.isVisible()) win.show();
  win.focus();
}

function buildMenu(getWin: () => BrowserWindow | null, dataDir: string): Menu {
  const login = app.getLoginItemSettings().openAtLogin;
  return Menu.buildFromTemplate([
    { label: L('Открыть otto', 'Open otto'), click: () => showWindow(getWin()) },
    { type: 'separator' },
    { label: L('Папка данных', 'Data folder'), click: () => void shell.openPath(dataDir) },
    { type: 'separator' },
    {
      label: L('Запускать вместе с Windows', 'Start with Windows'),
      type: 'checkbox',
      checked: login,
      visible: process.platform === 'win32',
      click: (item) => {
        app.setLoginItemSettings({ openAtLogin: item.checked, args: ['--hidden'] });
      },
    },
    { label: L('Перезапустить', 'Restart'), click: () => { quitting = true; app.relaunch(); app.quit(); } },
    { type: 'separator' },
    { label: L('Выход', 'Quit'), click: quitApp },
  ]);
}

/** Creates the tray icon and makes closing the window hide it. */
export function installTray(win: BrowserWindow, getWin: () => BrowserWindow | null, iconFile: string | undefined, dataDir: string): void {
  if (process.platform === 'darwin') return; // macOS keeps the Dock icon
  app.on('before-quit', () => { quitting = true; });

  win.on('close', (event) => {
    if (quitting) return;
    event.preventDefault();
    win.hide();
    if (!hintShown && Notification.isSupported()) {
      hintShown = true;
      new Notification({
        title: 'zeithub.otto',
        body: L('otto работает в фоне. Открыть или выйти — через значок в трее.', 'otto keeps running in the background. Open or quit from the tray icon.'),
        icon: iconFile,
      }).show();
    }
  });

  if (tray) return;
  tray = new Tray(nativeImage.createFromPath(iconFile ?? ''));
  tray.setToolTip('zeithub.otto');
  const refresh = (): void => tray?.setContextMenu(buildMenu(getWin, dataDir));
  refresh();
  tray.on('click', () => showWindow(getWin()));
  tray.on('right-click', refresh); // the start-with-Windows check may have changed
  tray.on('double-click', () => showWindow(getWin()));
}
