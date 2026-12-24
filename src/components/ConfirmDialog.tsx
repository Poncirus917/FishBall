export default function ConfirmDialog({
  title,
  description,
  onCancel,
  onConfirm,
}: {
  title: string
  description?: string
  onCancel: () => void
  onConfirm: () => void
}) {
  return (
    <div className="confirm-mask" onClick={onCancel}>
      <div
        className="confirm-card"
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="confirm-card__title">{title}</div>
        {description && <p className="confirm-card__desc">{description}</p>}
        <div className="confirm-card__actions">
          <button className="btn" onClick={onCancel} autoFocus>
            取消
          </button>
          <button className="btn is-danger" onClick={onConfirm}>
            删除
          </button>
        </div>
      </div>
    </div>
  )
}
