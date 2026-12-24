import * as pdfjsLib from 'pdfjs-dist'
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'

pdfjsLib.GlobalWorkerOptions.workerSrc = workerUrl

const CJK = /[\u2e80-\u9fff\u3000-\u303f\uff00-\uffef]/

function escapeHtml(text: string) {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

// PDF 文本常被拆成多个片段，中文之间不加空格，西文之间补一个空格
function joinLine(items: Array<{ x: number; str: string }>) {
  let line = ''
  for (const item of items.sort((a, b) => a.x - b.x)) {
    if (!line) {
      line = item.str
      continue
    }
    const last = line[line.length - 1]
    const first = item.str[0]
    if (CJK.test(last) || CJK.test(first) || /\s$/.test(line) || /^\s/.test(item.str)) line += item.str
    else line += ` ${item.str}`
  }
  return line.replace(/[ \t]+/g, ' ').trim()
}

function base64ToBytes(base64: string) {
  const raw = atob(base64)
  const bytes = new Uint8Array(raw.length)
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i)
  return bytes
}

// 逐页提取文字并按行还原成 HTML；扫描件没有文字层时返回空结果
export async function pdfToNoteHtml(base64: string): Promise<{ html: string; pages: number }> {
  const doc = await pdfjsLib.getDocument({ data: base64ToBytes(base64), isEvalSupported: false }).promise
  const total = doc.numPages
  const blocks: string[] = []
  for (let p = 1; p <= total; p++) {
    const page = await doc.getPage(p)
    const content = await page.getTextContent()
    const lines: Array<{ y: number; items: Array<{ x: number; str: string }> }> = []
    for (const item of content.items) {
      if (!('str' in item) || !item.str) continue
      const [, , , , x, y] = item.transform as number[]
      const line = lines.find((l) => Math.abs(l.y - y) < 3)
      if (line) line.items.push({ x, str: item.str })
      else lines.push({ y, items: [{ x, str: item.str }] })
    }
    lines.sort((a, b) => b.y - a.y)
    const text = lines
      .map((l) => joinLine(l.items))
      .filter(Boolean)
      .join('\n')
    if (text) blocks.push(text)
    page.cleanup()
  }
  await doc.destroy()
  if (!blocks.length) return { html: '', pages: 0 }
  const html = blocks
    .flatMap((text) => text.split('\n'))
    .map((line) => `<div>${line ? escapeHtml(line) : '<br>'}</div>`)
    .join('')
  return { html, pages: total }
}
