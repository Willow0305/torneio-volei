// Janela do Windows: abre o mesmo app web, 100% offline.
const { app, BrowserWindow, shell } = require('electron');
const path = require('path');

// Os dados (torneios salvos) ficam na pasta do nome antigo do app. Mantém essa pasta
// para quem já usava a versão "Torneio de Volei" não perder nada com a troca de nome.
app.setPath('userData', path.join(app.getPath('appData'), 'Torneio de Volei'));

function createWindow() {
  const win = new BrowserWindow({
    width: 1200,
    height: 820,
    minWidth: 380,
    title: 'G-Torneio',
    autoHideMenuBar: true,
    backgroundColor: '#f3f6fa',
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  // Links externos abrem no navegador, nunca dentro do app.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, url) => {
    if (!url.startsWith('file:')) {
      e.preventDefault();
      if (/^https?:/.test(url)) shell.openExternal(url);
    }
  });

  win.setIcon(path.join(__dirname, 'icon.png'));
  win.loadFile(path.join(__dirname, '..', 'app', 'index.html'));
}

// Uma única instância, para não haver duas janelas gravando os mesmos dados.
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    const [win] = BrowserWindow.getAllWindows();
    if (win) {
      if (win.isMinimized()) win.restore();
      win.focus();
    }
  });
  app.whenReady().then(createWindow);
  app.on('window-all-closed', () => app.quit());
}
