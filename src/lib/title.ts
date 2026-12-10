import { useEffect } from 'react'

/** Names the browser tab and the page a screen reader lands on. */
export function usePageTitle(title: string): void {
  useEffect(() => {
    document.title = title ? `${title} · Anchor` : 'Anchor'
  }, [title])
}
