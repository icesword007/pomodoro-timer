const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('api', {
  store: {
    get: (key) => ipcRenderer.invoke('store:get', key),
    set: (key, value) => ipcRenderer.invoke('store:set', key, value)
  },
  tray: {
    update: (text) => ipcRenderer.invoke('tray:update', text)
  },
  notify: {
    show: (title, body) => ipcRenderer.invoke('notify:show', title, body)
  },
  onTrayToggle: (cb) => ipcRenderer.on('tray:toggle', cb),
  onTraySkip: (cb) => ipcRenderer.on('tray:skip', cb)
})
