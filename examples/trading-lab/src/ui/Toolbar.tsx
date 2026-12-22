import type { Tool } from './shapes.ts'

const TOOLS: { id: Tool; label: string; icon: string }[] = [
  { id: 'cursor', label: 'Cursor', icon: 'M5 3l13 8-6 1.5-3 6z' },
  { id: 'trend', label: 'Linha de tendência', icon: 'M4 19L20 5M2.5 19h3M18.5 5h3' },
  { id: 'level', label: 'Suporte ou resistência', icon: 'M2 12h20M8 9v6' },
  { id: 'rect', label: 'Zona de interesse', icon: 'M4 7h16v10H4z' },
  { id: 'fib', label: 'Retração de Fibonacci', icon: 'M3 5h18M3 10h18M3 14h18M3 19h18' },
  {
    id: 'position',
    label: 'Entrada, stop e alvos (arraste da entrada até o stop)',
    icon: 'M4 14h16M4 4h16v10H4zM4 14h16v6H4zM12 11V7M10 9l2-2 2 2'
  },
  { id: 'erase', label: 'Apagar desenho', icon: 'M4 16l9-10 7 6-7 8H8zM9 11l7 6' }
]

export function Toolbar({ tool, onTool }: { tool: Tool; onTool: (t: Tool) => void }) {
  return (
    <div className="tools" role="toolbar" aria-label="Ferramentas de desenho">
      {TOOLS.map((t) => (
        <button
          key={t.id}
          title={t.label}
          aria-label={t.label}
          aria-pressed={tool === t.id}
          onClick={() => onTool(t.id)}
        >
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d={t.icon} />
          </svg>
        </button>
      ))}
    </div>
  )
}
