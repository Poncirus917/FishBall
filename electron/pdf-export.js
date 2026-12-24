'use strict'

const fs = require('fs')
const os = require('os')
const path = require('path')

// 用隐藏窗口加载便签 HTML，再交给 Chromium 打印成 PDF：内嵌图片会一并嵌入，排版和页面显示一致
async function exportPdf(html, filePath) {
  const { BrowserWindow } = require('electron')
  const tmp = path.join(os.tmpdir(), `fishball-pdf-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.html`)
  fs.writeFileSync(tmp, html, 'utf8')
  const win = new BrowserWindow({
    show: false,
    width: 900,
    height: 1200,
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true, spellcheck: false },
  })
  try {
    await win.loadFile(tmp)
    // 等图片解码完成，避免 PDF 里出现空白图占位
    await win.webContents.executeJavaScript(
      `Promise.all(Array.from(document.images).map((img) => img.complete
        ? Promise.resolve()
        : new Promise((resolve) => { img.onload = img.onerror = resolve }))).then(() => document.fonts ? document.fonts.ready : null)`
    )
    const data = await win.webContents.printToPDF({
      printBackground: true,
      pageSize: 'A4',
      margins: { top: 0.55, bottom: 0.55, left: 0.55, right: 0.55 },
      preferCSSPageSize: false,
    })
    fs.writeFileSync(filePath, data)
  } finally {
    if (!win.isDestroyed()) win.destroy()
    try {
      fs.unlinkSync(tmp)
    } catch {
      // 临时文件清理失败不影响导出结果
    }
  }
}

module.exports = { exportPdf }
