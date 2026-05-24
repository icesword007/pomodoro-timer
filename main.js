const { app, BrowserWindow, Tray, Menu, ipcMain, nativeImage, Notification } = require('electron')
const path = require('path')
const fs = require('fs')
const zlib = require('zlib')

// 简单 JSON 文件存储，避免 ESM-only 依赖
class SimpleStore {
  constructor() {
    this._file = null  // 延迟初始化，等 app ready 后才能拿到 userData 路径
    this._data = {}
  }
  _init() {
    if (this._file) return
    this._file = path.join(app.getPath('userData'), 'store.json')
    try { this._data = JSON.parse(fs.readFileSync(this._file, 'utf8')) } catch { this._data = {} }
  }
  get(key) { this._init(); return this._data[key] }
  set(key, value) { this._init(); this._data[key] = value; fs.writeFileSync(this._file, JSON.stringify(this._data, null, 2)) }
}

const store = new SimpleStore()

let mainWindow = null
let tray = null

// 用 zlib 手动生成 PNG buffer（nativeImage 在 Windows 上只接受 PNG，不支持 SVG）
function makePngBuffer(size) {
  // CRC32 表
  const crcTable = new Uint32Array(256)
  for (let i = 0; i < 256; i++) {
    let c = i
    for (let j = 0; j < 8; j++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1)
    crcTable[i] = c
  }
  function crc32(buf) {
    let crc = 0xFFFFFFFF
    for (const b of buf) crc = crcTable[(crc ^ b) & 0xFF] ^ (crc >>> 8)
    return (crc ^ 0xFFFFFFFF) >>> 0
  }
  function chunk(type, data) {
    const typeBuf = Buffer.from(type, 'ascii')
    const lenBuf = Buffer.alloc(4); lenBuf.writeUInt32BE(data.length)
    const crcInput = Buffer.concat([typeBuf, data])
    const crcBuf = Buffer.alloc(4); crcBuf.writeUInt32BE(crc32(crcInput))
    return Buffer.concat([lenBuf, crcInput, crcBuf])
  }

  // IHDR: 32x32 RGBA
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4)
  ihdr[8] = 8; ihdr[9] = 6  // bit depth=8, color type=RGBA

  // 像素：画红色番茄圆形 + 绿色叶子点缀
  const raw = []
  const cx = (size - 1) / 2, cy = (size - 1) / 2 + size * 0.05
  const r = size / 2 - 1
  for (let y = 0; y < size; y++) {
    raw.push(0)  // PNG filter byte per row
    for (let x = 0; x < size; x++) {
      const d = Math.sqrt((x - cx) ** 2 + (y - cy) ** 2)
      if (d <= r - 1) {
        // 高光：左上角偏亮
        const highlight = Math.max(0, 1 - Math.sqrt((x - size*0.35)**2 + (y - size*0.28)**2) / (size*0.22))
        const rv = Math.min(255, Math.round(231 + highlight * 24))
        const gv = Math.min(255, Math.round(76  + highlight * 40))
        const bv = Math.min(255, Math.round(60  + highlight * 30))
        raw.push(rv, gv, bv, 255)
      } else if (d <= r) {
        // 边缘抗锯齿
        const alpha = Math.round(255 * (r - d + 1))
        raw.push(231, 76, 60, Math.min(255, alpha))
      } else {
        raw.push(0, 0, 0, 0)  // 透明
      }
    }
  }

  const idat = zlib.deflateSync(Buffer.from(raw))
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]),
    chunk('IHDR', ihdr),
    chunk('IDAT', idat),
    chunk('IEND', Buffer.alloc(0))
  ])
}

function createTrayIcon() {
  return nativeImage.createFromBuffer(makePngBuffer(32), { scaleFactor: 1.0 })
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 420,
    height: 650,
    resizable: false,
    frame: true,
    icon: createTrayIcon(),
    title: '番茄钟',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false
    }
  })

  mainWindow.loadFile(path.join(__dirname, 'renderer', 'index.html'))

  // 关闭窗口时最小化到托盘
  mainWindow.on('close', (e) => {
    if (!app.isQuiting) {
      e.preventDefault()
      mainWindow.hide()
    }
  })
}

function createTray() {
  tray = new Tray(createTrayIcon())
  tray.setToolTip('番茄钟')
  updateTrayMenu('idle')

  tray.on('click', () => {
    if (mainWindow.isVisible()) {
      mainWindow.hide()
    } else {
      mainWindow.show()
      mainWindow.focus()
    }
  })
}

function updateTrayMenu(state) {
  const menu = Menu.buildFromTemplate([
    {
      label: '显示/隐藏窗口',
      click: () => {
        if (mainWindow.isVisible()) {
          mainWindow.hide()
        } else {
          mainWindow.show()
          mainWindow.focus()
        }
      }
    },
    { type: 'separator' },
    {
      label: '开始/暂停',
      click: () => mainWindow.webContents.send('tray:toggle')
    },
    {
      label: '跳过',
      click: () => mainWindow.webContents.send('tray:skip')
    },
    { type: 'separator' },
    {
      label: '退出',
      click: () => {
        app.isQuiting = true
        app.quit()
      }
    }
  ])
  if (tray) tray.setContextMenu(menu)
}

// IPC handlers
ipcMain.handle('store:get', (_, key) => store.get(key))
ipcMain.handle('store:set', (_, key, value) => store.set(key, value))

ipcMain.handle('tray:update', (_, text) => {
  if (tray) tray.setToolTip(text)
})

ipcMain.handle('notify:show', (_, title, body) => {
  if (Notification.isSupported()) {
    new Notification({ title, body }).show()
  }
})

app.whenReady().then(() => {
  createWindow()
  createTray()
})

app.on('window-all-closed', () => {
  // Windows/Linux 不退出，保持托盘运行
})

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) createWindow()
})
