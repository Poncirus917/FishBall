import { useMemo, useState } from 'react'
import { api } from '../../lib/api'
import { relativeTime } from '../../lib/format'
import { pdfToNoteHtml } from '../../lib/pdf-import'
import ConfirmDialog from '../../components/ConfirmDialog'
import type { Snapshot } from '../../types'

export default function NotesTab({ snap }: { snap: Snapshot }) {
  const [activeFolder, setActiveFolder] = useState('all')
  const [creating, setCreating] = useState(false)
  const [folderName, setFolderName] = useState('')
  const [importing, setImporting] = useState(false)
  const [pendingDelete, setPendingDelete] = useState<string | null>(null)
  const [pendingFolderDelete, setPendingFolderDelete] = useState<string | null>(null)

  const notes = useMemo(
    () => (activeFolder === 'all' ? snap.notes : snap.notes.filter((n) => n.folderId === activeFolder)),
    [snap.notes, activeFolder]
  )

  const folderLabel = (id: string) => snap.folders.find((f) => f.id === id)?.name || '未分类'

  const submitFolder = async () => {
    const name = folderName.trim().slice(0, 20)
    if (!name) {
      setCreating(false)
      return
    }
    await api.createFolder(name)
    setFolderName('')
    setCreating(false)
  }

  const removeFolder = (id: string) => {
    if (id === 'inbox') return
    setPendingFolderDelete(id)
  }

  const importPdf = async () => {
    if (importing) return
    const file = await api.pickPdf()
    if (!file) return
    setImporting(true)
    try {
      const { html, pages } = await pdfToNoteHtml(file.base64)
      if (!html) {
        window.alert('这个 PDF 没有可提取的文字（可能是扫描件或纯图片版），无法导入成便签。')
        return
      }
      const id = await api.importNote({
        title: file.name.replace(/\.pdf$/i, '').slice(0, 60),
        html,
        folderId: activeFolder === 'all' ? undefined : activeFolder,
      })
      if (!id && pages === 0) window.alert('导入失败，请重试。')
    } catch {
      window.alert('导入失败，请确认这个 PDF 可以正常打开。')
    } finally {
      setImporting(false)
    }
  }

  const counts = (id: string) =>
    id === 'all' ? snap.notes.length : snap.notes.filter((n) => n.folderId === id).length

  return (
    <div className="tabpane">
      <div className="folder-row">
        <button
          className={'chip' + (activeFolder === 'all' ? ' is-active' : '')}
          onClick={() => setActiveFolder('all')}
        >
          全部 <span>{counts('all')}</span>
        </button>
        {snap.folders.map((f) => (
          <button
            key={f.id}
            className={'chip' + (activeFolder === f.id ? ' is-active' : '')}
            onClick={() => setActiveFolder(f.id)}
          >
            {f.name} <span>{counts(f.id)}</span>
            {activeFolder === f.id && !f.builtin && (
              <i
                className="chip__del"
                title="删除分组"
                onClick={(e) => {
                  e.stopPropagation()
                  removeFolder(f.id)
                }}
              >
                ×
              </i>
            )}
          </button>
        ))}
        {creating ? (
          <div className="chip-input-wrap">
            <input
              className="chip-input"
              autoFocus
              maxLength={20}
              placeholder="分组名"
              value={folderName}
              onChange={(e) => setFolderName(e.target.value.slice(0, 20))}
              onBlur={() => {
                // 不在失焦时直接创建，避免中文输入法候选框打断输入
                if (!folderName.trim()) setCreating(false)
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') submitFolder()
                if (e.key === 'Escape') {
                  setFolderName('')
                  setCreating(false)
                }
              }}
            />
            <button className="chip-input-ok" title="创建分组" onClick={submitFolder}>
              ✓
            </button>
          </div>
        ) : (
          <button className="chip chip--ghost" onClick={() => setCreating(true)}>
            ＋ 分组
          </button>
        )}
      </div>

      <div className="note-actions">
        <button
          className="btn-new-note"
          onClick={() => api.createNote(activeFolder === 'all' ? undefined : activeFolder)}
        >
          <span>＋</span> 新建便签
        </button>
        <button className="btn-import-note" onClick={importPdf} disabled={importing}>
          {importing ? '导入中…' : '导入 PDF'}
        </button>
      </div>

      <div className="note-list">
        {notes.length === 0 && (
          <div className="empty">
            <div className="empty__icon">🗒</div>
            <p>还没有便签，点上面的按钮写一张吧</p>
          </div>
        )}
        {notes.map((n) => (
          <div className="note-card" key={n.id} onClick={() => api.openNote(n.id)}>
            <div className="note-card__top">
              <span className="note-card__title">{n.title || '无标题便签'}</span>
              {n.pinned && <span className="note-card__pin">📌</span>}
            </div>
            <div className="note-card__preview">{n.preview || '空白便签'}</div>
            <div className="note-card__meta">
              <span className="tag">{folderLabel(n.folderId)}</span>
              <span className="note-card__time">{relativeTime(n.updatedAt)}</span>
              <div className="note-card__acts">
                <button
                  onClick={(e) => {
                    e.stopPropagation()
                    api.noteFolderMenu(n.id)
                  }}
                >
                  分组
                </button>
                <button
                  className="is-danger"
                  onClick={(e) => {
                    e.stopPropagation()
                    setPendingDelete(n.id)
                  }}
                >
                  删除
                </button>
              </div>
            </div>
          </div>
        ))}
      </div>

      {pendingDelete && (
        <ConfirmDialog
          title="删除这张便签？"
          description={`「${snap.notes.find((n) => n.id === pendingDelete)?.title || '无标题便签'}」删除后无法恢复。`}
          onCancel={() => setPendingDelete(null)}
          onConfirm={() => {
            api.deleteNote(pendingDelete)
            setPendingDelete(null)
          }}
        />
      )}

      {pendingFolderDelete && (
        <ConfirmDialog
          title="删除这个分组？"
          description={`「${snap.folders.find((f) => f.id === pendingFolderDelete)?.name || '分组'}」删除后，组内便签会移到「未分类」。`}
          onCancel={() => setPendingFolderDelete(null)}
          onConfirm={() => {
            api.deleteFolder(pendingFolderDelete)
            setPendingFolderDelete(null)
            setActiveFolder('all')
          }}
        />
      )}
    </div>
  )
}
