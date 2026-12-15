import { useCallback, useEffect, useRef, useState } from 'react'
import { Play, Square, Volume2, Gauge, AlertTriangle, Speaker } from 'lucide-react'
import { fmtMs, segmentRange } from '../lib/data'

/** audio_uri は 教材データ等/12/audio/ を正本とし、配信時は public/audio/ に置く。 */
export const audioSrc = (task) => `${import.meta.env.BASE_URL}${task.audio_uri}`

/**
 * FA-FR-001 / FA-FR-012 / §11
 * - 全体通し再生は max_plays 回まで
 * - 区間シークは currentTime で行い、区間の終わりで自動停止する
 * - 速度変更は playbackRate。使ったら「支援」として記録する
 * - 音声ファイルが無い場合は「音声ファイル未配置」と明示し、再生ボタンだけを無効化する。
 *   授業は教室スピーカーの一斉再生で続行できる（§11 オフライン要件）。
 */
export default function AudioPlayer({
  task,
  segments = [],
  playCount = 0,
  maxPlays = 2,
  rates = [1],
  rateAllowed = true,
  onPlay,
  onSupport,
  allowFull = true,
  allowSegments = false,
  segmentLockReason = '',
  replayedSegments = [],
  onPosition,
}) {
  const ref = useRef(null)
  const stopAt = useRef(null)
  const [status, setStatus] = useState('checking')
  const [rate, setRate] = useState(1)
  const [playing, setPlaying] = useState(null)
  const [position, setPosition] = useState(0)

  useEffect(() => {
    const el = ref.current
    if (!el) return undefined
    const ok = () => setStatus('ready')
    const bad = () => setStatus('missing')
    el.addEventListener('loadedmetadata', ok)
    el.addEventListener('canplay', ok)
    el.addEventListener('error', bad)
    el.load()
    return () => {
      el.removeEventListener('loadedmetadata', ok)
      el.removeEventListener('canplay', ok)
      el.removeEventListener('error', bad)
    }
  }, [task.id])

  const stop = useCallback(() => {
    const el = ref.current
    if (el) {
      el.pause()
      stopAt.current = null
    }
    setPlaying(null)
  }, [])

  const onTimeUpdate = useCallback(() => {
    const el = ref.current
    if (!el) return
    setPosition(el.currentTime * 1000)
    if (onPosition) onPosition(el.currentTime * 1000)
    if (stopAt.current !== null && el.currentTime * 1000 >= stopAt.current) stop()
  }, [stop, onPosition])

  const playFull = async () => {
    const el = ref.current
    if (!el || status !== 'ready') return
    el.currentTime = 0
    el.playbackRate = rate
    stopAt.current = null
    setPlaying('full')
    try {
      await el.play()
      onPlay({ mode: 'full', source: 'file', rate, task_id: task.id })
    } catch {
      setStatus('missing')
    }
  }

  const playSegment = async (seg) => {
    const el = ref.current
    if (!el || status !== 'ready') return
    el.currentTime = seg.start_ms / 1000
    el.playbackRate = rate
    stopAt.current = seg.end_ms
    setPlaying(seg.id)
    try {
      await el.play()
      onPlay({ mode: 'segment', source: 'file', segment_id: seg.id, rate, task_id: task.id })
    } catch {
      setStatus('missing')
    }
  }

  const changeRate = (r) => {
    setRate(r)
    if (ref.current) ref.current.playbackRate = r
    if (r !== 1) onSupport({ kind: 'playback_rate', value: r, task_id: task.id })
  }

  const outOfPlays = playCount >= maxPlays
  const fullDisabled = status !== 'ready' || outOfPlays || !allowFull
  const fullReason =
    status === 'missing'
      ? '音声ファイル未配置のため再生できません。'
      : outOfPlays
        ? `再生回数の上限（${maxPlays}回）に達しました。`
        : !allowFull
          ? '通し再生はこの段階では行いません。'
          : ''

  return (
    <div className="card">
      <div className="card-head">
        <h2>{task.title}</h2>
        <span className="pill">
          {fmtMs(task.duration_ms)} · 通し再生 {playCount} / {maxPlays}
        </span>
      </div>

      <audio ref={ref} src={audioSrc(task)} preload="metadata" onTimeUpdate={onTimeUpdate} onEnded={stop}>
        <track kind="captions" />
      </audio>

      {status === 'missing' && (
        <p className="notice notice-warn" role="alert">
          <AlertTriangle size={15} aria-hidden="true" /> <b>音声ファイル未配置</b>：
          <code className="mono"> {audioSrc(task)} </code>
          が見つかりません。録音仕様書（<code className="mono">教材データ等/12/audio/README.md</code>）の
          とおりに収録し、<code className="mono">public/audio/</code> に置いてください。
          置くまでは端末での再生ができないため、下の「教室スピーカーで再生した」で授業を続けます（§11）。
        </p>
      )}

      <div className="btn-row">
        <button
          type="button"
          className="primary"
          disabled={fullDisabled}
          aria-describedby={fullDisabled ? `${task.id}-why` : undefined}
          onClick={playing === 'full' ? stop : playFull}
        >
          {playing === 'full' ? <Square size={16} aria-hidden="true" /> : <Play size={16} aria-hidden="true" />}
          {playing === 'full' ? '停止' : '通しで再生'}
        </button>

        <button
          type="button"
          className="secondary"
          disabled={outOfPlays || !allowFull}
          onClick={() => onPlay({ mode: 'full', source: 'classroom', rate: 1, task_id: task.id })}
        >
          <Speaker size={16} aria-hidden="true" />
          教室スピーカーで再生した（1回ぶん記録）
        </button>
      </div>
      {fullDisabled && (
        <p className="muted small" id={`${task.id}-why`}>
          {fullReason}
        </p>
      )}

      {rateAllowed && rates.length > 1 && (
        <div className="field">
          <span className="field-label" id={`${task.id}-rate`}>
            <Gauge size={14} aria-hidden="true" /> 再生速度（使うと「支援」として記録されます）
          </span>
          <div className="option-grid" role="radiogroup" aria-labelledby={`${task.id}-rate`} style={{ '--cols': rates.length }}>
            {rates.map((r) => (
              <button
                type="button"
                key={r}
                role="radio"
                aria-checked={rate === r}
                className={`option${rate === r ? ' selected' : ''}`}
                onClick={() => changeRate(r)}
              >
                <b>×{r}</b>
                {rate === r && <span className="sr-only">選択中</span>}
              </button>
            ))}
          </div>
        </div>
      )}

      {segments.length > 0 && (
        <div className="field">
          <span className="field-label">区間の再聴</span>
          {!allowSegments && <p className="muted small">{segmentLockReason}</p>}
          <div className="list">
            {segments.map((seg) => {
              const done = replayedSegments.includes(seg.id)
              return (
                <div className="row" key={seg.id}>
                  <div>
                    <div className="row-title">{segmentRange(seg)}</div>
                    <div className="row-sub">
                      {seg.id}
                      {done ? ' · 再聴済み' : ' · 未再聴'}
                    </div>
                  </div>
                  <span className="btn-row">
                    <button
                      type="button"
                      className="ghost"
                      disabled={!allowSegments || status !== 'ready'}
                      onClick={playing === seg.id ? stop : () => playSegment(seg)}
                    >
                      <Volume2 size={15} aria-hidden="true" />
                      {playing === seg.id ? '停止' : '区間を再生'}
                    </button>
                    <button
                      type="button"
                      className="ghost"
                      disabled={!allowSegments}
                      onClick={() => onPlay({ mode: 'segment', source: 'classroom', segment_id: seg.id, rate: 1, task_id: task.id })}
                    >
                      教室スピーカーで再聴した
                    </button>
                  </span>
                </div>
              )
            })}
          </div>
        </div>
      )}

      {status === 'ready' && playing && (
        <p className="muted small" role="status">
          再生位置 {fmtMs(position)}
        </p>
      )}
    </div>
  )
}
