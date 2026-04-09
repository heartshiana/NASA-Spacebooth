/**
 * SpaceBooth - Preload Script
 * Safely exposes main-process APIs to the renderer via contextBridge
 */

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('spacebooth', {
  // Window controls
  minimize: () => ipcRenderer.send('window-minimize'),
  maximize: () => ipcRenderer.send('window-maximize'),
  close:    () => ipcRenderer.send('window-close'),

  // File operations
  savePhotoStrip: (dataUrl) =>
    ipcRenderer.invoke('save-photo-strip', dataUrl),
});
