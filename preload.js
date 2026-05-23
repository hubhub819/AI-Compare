const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
  getPlatforms: () => ipcRenderer.invoke('get-platforms'),
  sendToWebview: (data) => ipcRenderer.invoke('send-to-webview', data),
  registerWebview: ({ platformId, webContentsId }) => ipcRenderer.send('register-webview', { platformId, webContentsId }),
  clearWebviewData: () => ipcRenderer.invoke('clear-webview-data')
});
