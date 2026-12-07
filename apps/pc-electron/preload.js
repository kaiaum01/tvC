const { contextBridge } = require('electron');

contextBridge.exposeInMainWorld('telacastDesktop', {
  platform: process.platform,
  isNativeApp: true,
});
