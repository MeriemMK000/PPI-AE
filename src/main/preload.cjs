'use strict';
// Pont unique entre l'interface et le processus principal.
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('ppi', {
  call: (op, args) => ipcRenderer.invoke('ppi:call', String(op), args ?? {}),
});
