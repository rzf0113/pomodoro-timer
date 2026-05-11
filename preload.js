const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('pomodoro', {
  settings: {
    read: () => ipcRenderer.invoke('settings:read'),
    write: (data) => ipcRenderer.invoke('settings:write', data),
  },
  stats: {
    read: () => ipcRenderer.invoke('stats:read'),
    write: (data) => ipcRenderer.invoke('stats:write', data),
  },
  tasks: {
    read: () => ipcRenderer.invoke('tasks:read'),
    write: (data) => ipcRenderer.invoke('tasks:write', data),
  },
  notification: {
    show: (title, body) => ipcRenderer.invoke('notification:show', { title, body }),
  },
  window: {
    minimize: () => ipcRenderer.invoke('window:minimize'),
    close: () => ipcRenderer.invoke('window:close'),
  },
});
