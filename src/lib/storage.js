// C5 / C4 / FA-FR-005: localStorage に append-only のイベントログを持つ。
// 既存レコードは決して書き換えない。訂正は version を上げた別レコードとして append する。

const KEY = 'fal.eventlog.v1'

function safeRead() {
  try {
    const raw = window.localStorage.getItem(KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

function safeWrite(events) {
  try {
    window.localStorage.setItem(KEY, JSON.stringify(events))
  } catch {
    /* 保存できない環境でも授業は続行する（§11 オフライン要件） */
  }
}

export function loadEvents() {
  return safeRead()
}

export function appendEvent(type, payload) {
  const events = safeRead()
  const event = { seq: events.length + 1, type, at: new Date().toISOString(), payload }
  events.push(event)
  safeWrite(events)
  return event
}

export function clearEvents() {
  try {
    window.localStorage.removeItem(KEY)
  } catch {
    /* noop */
  }
}

const emptyState = () => ({
  predictStartedAt: null,
  predictDoneAt: null,
  listenStartedAt: null,
  plays: [], // { source, mode, segment_id, rate, at }
  playCount: 0, // 全体通し再生の回数（FA-FR-001 max_plays の対象）
  replayedSegments: [],
  supportLog: [], // §11: 速度変更・字幕の利用履歴は「支援」として記録する
  fragments: [], // append-only。version 昇順
  fragmentsLockedAt: null,
  hypothesisDoneAt: null,
  verdicts: [], // append-only。同一クラスタは最新版を使う
  reviewedClusters: {},
  replayUnlockedAt: null,
  transcriptReleasedAt: null,
  reintegration: [],
  transferResults: {},
})

export function deriveState(events) {
  const s = emptyState()
  for (const e of events) {
    const p = e.payload || {}
    switch (e.type) {
      case 'predict_started':
        s.predictStartedAt = s.predictStartedAt || e.at
        break
      case 'predict_done':
        s.predictDoneAt = e.at
        break
      case 'listen_started':
        s.listenStartedAt = s.listenStartedAt || e.at
        break
      case 'audio_played':
        s.plays = [...s.plays, { ...p, at: e.at }]
        if (p.mode === 'full') s.playCount += 1
        if (p.mode === 'segment' && p.segment_id && !s.replayedSegments.includes(p.segment_id)) {
          s.replayedSegments = [...s.replayedSegments, p.segment_id]
        }
        break
      case 'support_used':
        s.supportLog = [...s.supportLog, { ...p, at: e.at }]
        break
      case 'fragments_locked':
        s.fragments = [...s.fragments, ...(p.fragments || []).map((f) => ({ ...f, locked_at: e.at }))]
        s.fragmentsLockedAt = s.fragmentsLockedAt || e.at
        break
      case 'fragment_revised':
        s.fragments = [...s.fragments, { ...p, locked_at: e.at }]
        break
      case 'hypothesis_done':
        s.hypothesisDoneAt = e.at
        break
      case 'verdict_registered':
        s.verdicts = [...s.verdicts, { ...p, at: e.at }]
        break
      case 'cluster_reviewed':
        s.reviewedClusters = { ...s.reviewedClusters, [p.cluster_id]: p.status }
        break
      case 'teacher_replay_unlocked':
        s.replayUnlockedAt = e.at
        break
      case 'teacher_transcript_released':
        s.transcriptReleasedAt = e.at
        break
      case 'reintegration_submitted':
        s.reintegration = [...s.reintegration, { ...p, at: e.at }]
        break
      case 'transfer_result_recorded':
        s.transferResults = { ...s.transferResults, [p.transfer_audio_id]: { ...p, at: e.at } }
        break
      default:
        break
    }
  }
  return s
}

/** 断片の最新版だけを取り出す（原記録は state.fragments に残る）。 */
export function currentFragments(state) {
  const superseded = new Set(state.fragments.map((f) => f.supersedes_local_id).filter(Boolean))
  return state.fragments.filter((f) => !superseded.has(f.local_id))
}

/** クラスタごとの最新の班判断。 */
export function currentVerdicts(state) {
  const map = {}
  for (const v of state.verdicts) map[v.cluster_id] = v
  return map
}
