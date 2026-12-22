import { useEffect } from 'react'

export type ToastMessage = { text: string; undo?: () => void }

export function Toast({ text, undo, onClose }: ToastMessage & { onClose: () => void }) {
  useEffect(() => {
    const timer = setTimeout(onClose, 8000)
    return () => clearTimeout(timer)
    // A new message restarts the clock; a new `onClose` must not.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text, undo])
  return (
    <div className="toast" role="status">
      <span>{text}</span>
      {undo && (
        <button
          onClick={() => {
            undo()
            onClose()
          }}
        >
          Desfazer
        </button>
      )}
      <button aria-label="Fechar aviso" onClick={onClose}>
        ✕
      </button>
    </div>
  )
}
