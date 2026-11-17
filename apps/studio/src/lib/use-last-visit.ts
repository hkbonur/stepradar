import React from 'react'

const KEY = 'today:lastVisit'

function readVisit(): number | null {
  try {
    const raw = localStorage.getItem(KEY)
    const at = raw === null ? Number.NaN : Number(raw)
    return Number.isFinite(at) ? at : null
  } catch {
    // Storage blocked (private mode): every visit is a first one.
    return null
  }
}

function writeVisit(at: number) {
  try {
    localStorage.setItem(KEY, String(at))
  } catch {
    // Storage blocked: nothing is marked new next time.
  }
}

/**
 * When the operator last left Today, in this browser, read once as the page
 * opens; null on a first visit. The page stamps the time it is left (hidden
 * or closed), so what arrived since reads as new on the next visit and stays
 * new while the page is open.
 */
export function useLastVisit(): number | null {
  const [lastVisit] = React.useState(readVisit)
  React.useEffect(() => {
    const stamp = () => {
      if (document.visibilityState === 'hidden') writeVisit(Date.now())
    }
    const leave = () => writeVisit(Date.now())
    document.addEventListener('visibilitychange', stamp)
    window.addEventListener('pagehide', leave)
    return () => {
      document.removeEventListener('visibilitychange', stamp)
      window.removeEventListener('pagehide', leave)
      // Leaving Today for another page of the studio counts as a visit too.
      writeVisit(Date.now())
    }
  }, [])
  return lastVisit
}
