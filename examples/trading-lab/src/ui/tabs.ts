export const TABS = [
  { id: 'analise', label: 'Análise' },
  { id: 'estrategias', label: 'Estratégias' },
  { id: 'replay', label: 'Previsões' },
  { id: 'backtest', label: 'Backtest' },
  { id: 'salvas', label: 'Salvas' }
] as const
export type Tab = (typeof TABS)[number]['id']
