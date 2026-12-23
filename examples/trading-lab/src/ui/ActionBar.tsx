export type Action = { label: string; run: () => void; pressed?: boolean; main?: boolean }

export function ActionBar({ actions }: { actions: Action[] }) {
  return (
    <nav className="actions" aria-label="Controles principais">
      {actions.map((a) => (
        <button
          key={a.label}
          className={a.main ? 'primary' : ''}
          aria-pressed={a.pressed}
          onClick={a.run}
        >
          {a.label}
        </button>
      ))}
    </nav>
  )
}
