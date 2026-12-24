// 用 Electron 把 build/icon.svg 栅格化成多尺寸 PNG，并打包成 Windows .ico
// 运行：node_modules\electron\dist\electron.exe scripts\make-icon.js
const { app, BrowserWindow } = require('electron')
const fs = require('fs')
const path = require('path')

const ROOT = path.join(__dirname, '..')
const SVG = fs.readFileSync(path.join(ROOT, 'build', 'icon.svg'), 'utf8')
const SVG_URL = 'data:image/svg+xml;base64,' + Buffer.from(SVG, 'utf8').toString('base64')
const ICO_SIZES = [16, 24, 32, 48, 64, 128, 256]

app.commandLine.appendSwitch('force-device-scale-factor', '1')

const PAGE = `<!doctype html><html><body><script>
window.__render = function (sizes) {
  return Promise.all(sizes.map(function (size) {
    return new Promise(function (resolve, reject) {
      var img = new Image()
      img.onload = function () {
        var canvas = document.createElement('canvas')
        canvas.width = size
        canvas.height = size
        var ctx = canvas.getContext('2d')
        ctx.imageSmoothingEnabled = true
        ctx.imageSmoothingQuality = 'high'
        ctx.drawImage(img, 0, 0, size, size)
        resolve(canvas.toDataURL('image/png'))
      }
      img.onerror = reject
      img.src = window.__svg
    })
  }))
}
</script></body></html>`

function buildIco(pngBuffers, sizes) {
  const header = Buffer.alloc(6)
  header.writeUInt16LE(0, 0)
  header.writeUInt16LE(1, 2)
  header.writeUInt16LE(pngBuffers.length, 4)

  const entries = Buffer.alloc(16 * pngBuffers.length)
  let offset = 6 + entries.length
  pngBuffers.forEach((buf, i) => {
    const size = sizes[i]
    const base = i * 16
    entries.writeUInt8(size >= 256 ? 0 : size, base)
    entries.writeUInt8(size >= 256 ? 0 : size, base + 1)
    entries.writeUInt8(0, base + 2)
    entries.writeUInt8(0, base + 3)
    entries.writeUInt16LE(1, base + 4)
    entries.writeUInt16LE(32, base + 6)
    entries.writeUInt32LE(buf.length, base + 8)
    entries.writeUInt32LE(offset, base + 12)
    offset += buf.length
  })

  return Buffer.concat([header, entries, ...pngBuffers])
}

app.whenReady().then(async () => {
  try {
    const win = new BrowserWindow({
      width: 300,
      height: 300,
      show: false,
      transparent: true,
      frame: false,
      webPreferences: { offscreen: true, contextIsolation: false, nodeIntegration: false },
    })
    await win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(PAGE))
    await win.webContents.executeJavaScript('window.__svg = ' + JSON.stringify(SVG_URL) + '; true')

    const sizes = [...ICO_SIZES, 512]
    const urls = await win.webContents.executeJavaScript(
      'window.__render(' + JSON.stringify(sizes) + ')'
    )
    const buffers = urls.map((u) => Buffer.from(u.split(',')[1], 'base64'))

    const ico = buildIco(buffers.slice(0, ICO_SIZES.length), ICO_SIZES)
    fs.writeFileSync(path.join(ROOT, 'build', 'icon.ico'), ico)
    fs.writeFileSync(path.join(ROOT, 'build', 'icon.png'), buffers[buffers.length - 1])

    console.log('icon.ico', ico.length, 'bytes; sizes:', ICO_SIZES.join(','))
  } catch (err) {
    console.error('make-icon failed:', err)
  }
  app.quit()
})
