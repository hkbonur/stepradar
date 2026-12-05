import React from 'react'

/** "Settings · Stepradar" while the page is open, so a tab and the browser's history say where the operator is. */
export function usePageTitle(title: string | null): void {
  React.useEffect(() => {
    document.title = title === null ? 'Stepradar' : `${title} · Stepradar`
    return () => {
      document.title = 'Stepradar'
    }
  }, [title])
}
