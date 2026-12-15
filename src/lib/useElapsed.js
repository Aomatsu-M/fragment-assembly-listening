import { useEffect, useState } from 'react'

/**
 * C11: 開始時刻からの経過で残り時間を算出する。
 * 「何回描画したか」を数えないので、タブが背面に回っても復帰時の表示が正しい。
 */
export function useElapsed(startedAtIso, running = true) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!running || !startedAtIso) return undefined
    const id = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(id)
  }, [running, startedAtIso])
  if (!startedAtIso) return 0
  return Math.max(0, Math.floor((now - new Date(startedAtIso).getTime()) / 1000))
}

export function useCountdown(startedAtIso, totalSeconds, running = true) {
  const elapsed = useElapsed(startedAtIso, running)
  const remaining = Math.max(0, totalSeconds - elapsed)
  return { elapsed, remaining, text: formatMMSS(remaining), expired: startedAtIso ? remaining === 0 : false }
}

export function formatMMSS(seconds) {
  const s = Math.max(0, Math.floor(seconds))
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`
}
