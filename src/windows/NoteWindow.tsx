import { useEffect, useRef, useState } from 'react'
import { api } from '../lib/api'
import { useSnapshot } from '../lib/hooks'
import ConfirmDialog from '../components/ConfirmDialog'

const PDF_STYLES = `
  * { box-sizing: border-box; }
  body {
    margin: 0;
    padding: 6px 4px 12px;
    font: 15px/1.75 "Microsoft YaHei", "PingFang SC", system-ui, sans-serif;
    color: #1f2937;
  }
  h1 { margin: 0 0 16px; font-size: 22px; line-height: 1.4; }
  .body p { margin: 0 0 10px; }
  .body img { max-width: 100%; border-radius: 8px; margin: 8px 0; display: block; page-break-inside: avoid; }
  .body div { min-height: 8px; }
  .body .todo { display: flex; align-items: flex-start; gap: 8px; margin: 4px 0; min-height: 0; }
  .body .todo-box { flex: none; line-height: 1.6; }
  .body .todo.done .todo-text { color: #8a94a3; text-decoration: line-through; }
  .body ul, .body ol { margin: 0 0 10px; padding-left: 22px; }
  .body blockquote { margin: 0 0 10px; padding-left: 12px; border-left: 3px solid #d5dbe4; color: #5b6675; }
  .body h1, .body h2, .body h3 { margin: 16px 0 8px; line-height: 1.4; font-size: 18px; }
`

function escapeHtml(text: string) {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

// 便签 HTML 包成完整文档交给主进程打印；图片是内嵌 Data URL，会一起写进 PDF
function buildPdfHtml(title: string, body: string) {
  return `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8" /><title>${escapeHtml(title)}</title>
<style>${PDF_STYLES}</style></head>
<body><h1>${escapeHtml(title)}</h1><div class="body">${body}</div></body></html>`
}
import type { NoteFull } from '../types'

const SWATCHES = ['#1f2937', '#1658AF', '#c2410c', '#15803d', '#be123c']

async function shrinkImage(dataUrl: string, maxWidth = 880): Promise<string> {
  if (dataUrl.length < 220_000) return dataUrl
  return new Promise((resolve) => {
    const img = new Image()
    img.onload = () => {
      const scale = Math.min(1, maxWidth / img.width)
      const canvas = document.createElement('canvas')
      canvas.width = Math.round(img.width * scale)
      canvas.height = Math.round(img.height * scale)
      const ctx = canvas.getContext('2d')
      if (!ctx) return resolve(dataUrl)
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
      resolve(canvas.toDataURL('image/jpeg', 0.84))
    }
    img.onerror = () => resolve(dataUrl)
    img.src = dataUrl
  })
}

export default function NoteWindow({ id }: { id: string }) {
  const snap = useSnapshot()
  const editorRef = useRef<HTMLDivElement>(null)
  const rangeRef = useRef<Range | null>(null)
  const saveTimer = useRef<number | null>(null)
  const loadedRef = useRef(false)

  const [note, setNote] = useState<NoteFull | null>(null)
  const [title, setTitle] = useState('')
  // 关闭窗口或 beforeunload 时 flushSave 拿到的是旧闭包，用 ref 保证标题是最新的
  const titleRef = useRef('')
  const [pinned, setPinned] = useState(false)
  const [confirmingDelete, setConfirmingDelete] = useState(false)
  const [color, setColor] = useState('#1f2937')

  useEffect(() => {
    api.getNote(id).then((n) => {
      if (!n) return
      setNote(n)
      setPinned(!!n.pinned)
      setTitle(n.title || '')
      titleRef.current = n.title || ''
      if (editorRef.current) editorRef.current.innerHTML = n.html || ''
      loadedRef.current = true
    })
  }, [id])

  // 记住选区，点工具栏后仍能作用到原位置
  useEffect(() => {
    const onSel = () => {
      const sel = window.getSelection()
      if (!sel || !sel.rangeCount) return
      const r = sel.getRangeAt(0)
      if (editorRef.current && editorRef.current.contains(r.commonAncestorContainer)) {
        rangeRef.current = r.cloneRange()
      }
    }
    const flush = () => flushSave()
    document.addEventListener('selectionchange', onSel)
    window.addEventListener('beforeunload', flush)
    return () => {
      document.removeEventListener('selectionchange', onSel)
      window.removeEventListener('beforeunload', flush)
    }
  }, [])

  const folderName =
    snap?.folders.find((f) => f.id === note?.folderId)?.name || '未分类'

  function restoreSelection() {
    if (rangeRef.current) {
      const sel = window.getSelection()
      sel?.removeAllRanges()
      sel?.addRange(rangeRef.current)
    }
    editorRef.current?.focus()
  }

  function buildTitle() {
    const text = (editorRef.current?.innerText || '')
      .split('\n')
      .map((s) => s.replace(/[☐☑]/g, '').trim())
      .filter(Boolean)[0]
    return text ? text.slice(0, 40) : ''
  }

  function flushSave() {
    if (saveTimer.current) {
      window.clearTimeout(saveTimer.current)
      saveTimer.current = null
    }
    if (!loadedRef.current || !editorRef.current) return
    // 标题栏为空时退回用正文第一行当标题
    api.updateNote(id, { html: editorRef.current.innerHTML, title: titleRef.current.trim() || buildTitle() })
  }

  function queueSave() {
    if (saveTimer.current) window.clearTimeout(saveTimer.current)
    saveTimer.current = window.setTimeout(flushSave, 420)
  }

  function exec(command: string, value?: string) {
    restoreSelection()
    document.execCommand(command, false, value)
    editorRef.current?.focus()
    queueSave()
  }

  function insertTodo() {
    restoreSelection()
    const sel = window.getSelection()
    if (!sel || !sel.rangeCount) return
    const range = sel.getRangeAt(0)
    range.deleteContents()

    const item = document.createElement('div')
    item.className = 'todo'
    const box = document.createElement('span')
    box.className = 'todo-box'
    box.contentEditable = 'false'
    box.textContent = '☐'
    const txt = document.createElement('span')
    txt.className = 'todo-text'
    txt.textContent = '\u200b'
    item.append(box, txt)
    range.insertNode(item)

    const caret = document.createRange()
    caret.setStart(txt.firstChild!, 1)
    caret.collapse(true)
    sel.removeAllRanges()
    sel.addRange(caret)
    queueSave()
  }

  async function insertImageFile(dataUrl: string) {
    const url = await shrinkImage(dataUrl)
    restoreSelection()
    document.execCommand(
      'insertHTML',
      false,
      `<img src="${url}" style="max-width:100%;border-radius:8px;margin:6px 0;display:block" />`
    )
    queueSave()
  }

  async function insertImage() {
    const dataUrl = await api.pickImage()
    if (dataUrl) await insertImageFile(dataUrl)
  }

  const onEditorClick = (e: React.MouseEvent) => {
    const t = e.target as HTMLElement
    if (t.classList.contains('todo-box')) {
      const item = t.parentElement
      if (!item) return
      const done = item.classList.toggle('done')
      t.textContent = done ? '☑' : '☐'
      queueSave()
    }
  }

  const onPaste = async (e: React.ClipboardEvent) => {
    const files = Array.from(e.clipboardData.files || []).filter((f) => f.type.startsWith('image/'))
    if (!files.length) {
      setTimeout(queueSave, 40)
      return
    }
    e.preventDefault()
    for (const file of files) {
      const dataUrl = await new Promise<string>((resolve) => {
        const reader = new FileReader()
        reader.onload = () => resolve(String(reader.result))
        reader.readAsDataURL(file)
      })
      await insertImageFile(dataUrl)
    }
  }

  const onDrop = async (e: React.DragEvent) => {
    const files = Array.from(e.dataTransfer.files || []).filter((f) => f.type.startsWith('image/'))
    if (!files.length) return
    e.preventDefault()
    for (const file of files) {
      const dataUrl = await new Promise<string>((resolve) => {
        const reader = new FileReader()
        reader.onload = () => resolve(String(reader.result))
        reader.readAsDataURL(file)
      })
      await insertImageFile(dataUrl)
    }
  }

  const exportPdfFile = async () => {
    if (!editorRef.current) return
    flushSave()
    const docTitle = titleRef.current.trim() || buildTitle() || '无标题便签'
    try {
      await api.exportNotePdf(id, buildPdfHtml(docTitle, editorRef.current.innerHTML))
    } catch {
      window.alert('导出失败，请重试。')
    }
  }

  const togglePin = () => {
    const next = !pinned
    setPinned(next)
    api.setNotePinned(id, next)
  }

  const remove = () => {
    setConfirmingDelete(true)
  }

  const close = () => {
    flushSave()
    setTimeout(() => api.closeNote(id), 60)
  }

  const onResizeDown = (e: React.PointerEvent) => {
    e.preventDefault()
    api.resizeStart()
    const end = () => {
      api.resizeEnd()
      window.removeEventListener('pointerup', end)
    }
    window.addEventListener('pointerup', end)
  }

  return (
    <div className={'note' + (snap?.settings.darkMode ? ' theme-dark' : '')}>
      <div className="note__bar">
        <button className="note__chip" onMouseDown={(e) => e.preventDefault()} onClick={() => api.noteFolderMenu(id)}>
          📁 {folderName}
        </button>
        <div className="note__spacer" />
        <button className="note__btn" title="导出 PDF" onClick={exportPdfFile}>
          <span style={{ fontSize: 9, fontWeight: 700 }}>PDF</span>
        </button>
        <button
          className={'note__btn' + (pinned ? ' is-on' : '')}
          title={pinned ? '取消置顶' : '钉在桌面最上层'}
          onClick={togglePin}
        >
          {pinned ? '📌' : '📍'}
        </button>
        <button className="note__btn" title="删除" onClick={remove}>
          🗑
        </button>
        <button className="note__btn" title="关闭" onClick={close}>
          ✕
        </button>
      </div>

      <div className="note__titlebar">
        <input
          className="note__title"
          value={title}
          placeholder="无标题便签"
          spellCheck={false}
          onChange={(e) => {
            setTitle(e.target.value)
            titleRef.current = e.target.value
            queueSave()
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault()
              editorRef.current?.focus()
            }
          }}
        />
      </div>

      <div className="editor__toolbar">
        <button className="tb" title="加粗" onMouseDown={(e) => e.preventDefault()} onClick={() => exec('bold')}>
          <b>B</b>
        </button>
        <button className="tb" title="下划线" onMouseDown={(e) => e.preventDefault()} onClick={() => exec('underline')}>
          <u>U</u>
        </button>
        <button className="tb" title="删除线" onMouseDown={(e) => e.preventDefault()} onClick={() => exec('strikeThrough')}>
          <s>S</s>
        </button>
        <button className="tb" title="斜体" onMouseDown={(e) => e.preventDefault()} onClick={() => exec('italic')}>
          <i>I</i>
        </button>
        <span className="tb__sep" />
        <div className="tb__colors">
          {SWATCHES.map((c) => (
            <button
              key={c}
              className="tb__dot"
              style={{ background: c }}
              title="字体颜色"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => exec('foreColor', c)}
            />
          ))}
        </div>
        <label className="tb tb--color" title="自定义颜色">
          <input
            type="color"
            value={color}
            onChange={(e) => {
              setColor(e.target.value)
              exec('foreColor', e.target.value)
            }}
          />
          A
        </label>
        <span className="tb__sep" />
        <button className="tb" title="列表" onMouseDown={(e) => e.preventDefault()} onClick={() => exec('insertUnorderedList')}>
          ≡
        </button>
        <button className="tb" title="待办清单" onMouseDown={(e) => e.preventDefault()} onClick={insertTodo}>
          ☑
        </button>
        <button className="tb" title="插入图片" onMouseDown={(e) => e.preventDefault()} onClick={insertImage}>
          🖼
        </button>
        <button className="tb" title="清除格式" onMouseDown={(e) => e.preventDefault()} onClick={() => exec('removeFormat')}>
          <span style={{ fontSize: 10 }}>清</span>
        </button>
      </div>

      <div
        ref={editorRef}
        className="editor"
        contentEditable
        suppressContentEditableWarning
        data-placeholder="写点什么…  支持粘贴截图、拖入图片"
        onInput={queueSave}
        onPaste={onPaste}
        onDrop={onDrop}
        onClick={onEditorClick}
        onKeyUp={queueSave}
      />

      <div
        className="note__resize"
        onPointerDown={onResizeDown}
        title="拖动调整大小"
      />

      {confirmingDelete && (
        <ConfirmDialog
          title="删除这张便签？"
          description="删除后无法恢复。"
          onCancel={() => setConfirmingDelete(false)}
          onConfirm={() => {
            if (saveTimer.current) window.clearTimeout(saveTimer.current)
            setConfirmingDelete(false)
            api.deleteNote(id)
          }}
        />
      )}
    </div>
  )
}
