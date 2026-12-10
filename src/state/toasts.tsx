import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from 'react'

interface Toast {
  id: number
  message: string
  undo?: () => void
}

interface ToastApi {
  /** Shows a message, optionally with an Undo that stays for nine seconds. */
  show: (message: string, undo?: () => void) => void
}

const Ctx = createContext<ToastApi | null>(null)

export function useToast(): ToastApi {
  const api = useContext(Ctx)
  if (!api) throw new Error('useToast must be used inside <Toasts>')
  return api
}

export function Toasts({ children }: { children: ReactNode }) {
  const [toast, setToast] = useState<Toast | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const seq = useRef(0)

  const show = useCallback((message: string, undo?: () => void) => {
    if (timer.current) clearTimeout(timer.current)
    const id = ++seq.current
    setToast({ id, message, undo })
    timer.current = setTimeout(() => {
      setToast((t) => (t?.id === id ? null : t))
    }, undo ? 9000 : 7000)
  }, [])

  const api = useMemo(() => ({ show }), [show])

  return (
    <Ctx.Provider value={api}>
      {children}
      {/* The live region is always there, so screen readers hear what appears in it. */}
      <div className="toastRegion" role="status" aria-live="polite">
        {toast && (
          <div className="toast" key={toast.id}>
            <span>{toast.message}</span>
            {toast.undo && (
              <button
                type="button"
                onClick={() => {
                  toast.undo?.()
                  setToast(null)
                }}
              >
                Undo
              </button>
            )}
          </div>
        )}
      </div>
    </Ctx.Provider>
  )
}
