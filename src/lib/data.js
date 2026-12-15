// C6: 画面で使う一覧はすべて 教材データ等/12 の正本 JSON から読む。
// ここ以外の場所に音源・区間・断片・コード表をハードコードしない。
import audioTasks from '@data/audio_tasks.json'
import audioSegments from '@data/audio_segments.json'
import transcripts from '@data/transcripts.json'
import normalizationRules from '@data/normalization_rules.json'
import evidenceTags from '@data/evidence_tags.json'
import typicalMishearings from '@data/typical_mishearings.json'
import verdictCodes from '@data/verdict_codes.json'
import misconversionTags from '@data/misconversion_tags.json'
import sessions from '@data/sessions.json'
import students from '@data/students.mock.json'
import listeningAttempts from '@data/listening_attempts.mock.json'
import fragmentsMock from '@data/fragments.mock.json'
import fragmentClusterDefs from '@data/fragment_clusters.mock.json'
import groupPackets from '@data/group_packets.mock.json'
import groupDecisions from '@data/group_decisions.mock.json'
import reintegrationLogs from '@data/reintegration_logs.mock.json'
import transferAudios from '@data/transfer_audios.json'
import transferAttempts from '@data/transfer_attempts.mock.json'
import aiProposals from '@data/ai_proposals.mock.json'

export {
  audioTasks,
  audioSegments,
  transcripts,
  normalizationRules,
  evidenceTags,
  typicalMishearings,
  verdictCodes,
  misconversionTags,
  students,
  listeningAttempts,
  fragmentsMock,
  fragmentClusterDefs,
  groupPackets,
  groupDecisions,
  reintegrationLogs,
  transferAudios,
  transferAttempts,
  aiProposals,
}

export const session = sessions[0]
export const task = audioTasks.find((t) => t.id === session.task_id) || audioTasks[0]

export const segmentsOf = (taskId) => audioSegments.filter((s) => s.task_id === taskId)
export const segments = segmentsOf(task.id)
export const segmentById = Object.fromEntries(audioSegments.map((s) => [s.id, s]))

export const transcriptOf = (taskId) => transcripts.find((t) => t.task_id === taskId) || null
export const transcript = transcriptOf(task.id)

export const verdicts = verdictCodes.verdicts
export const reasonCodes = verdictCodes.reason_codes
export const verdictById = Object.fromEntries(verdicts.map((v) => [v.id, v]))
export const reasonById = Object.fromEntries(reasonCodes.map((r) => [r.id, r]))
export const evidenceById = Object.fromEntries(evidenceTags.map((e) => [e.id, e]))
export const misconversionById = Object.fromEntries(misconversionTags.map((m) => [m.id, m]))

/** 操作している本人。モック39人＋本人1人＝40人で集計する（教材データ等/README.md §2.1）。 */
export const selfStudent = students.find((s) => s.is_self) || students[students.length - 1]
export const mockStudents = students.filter((s) => s.id !== selfStudent.id)
export const studentById = Object.fromEntries(students.map((s) => [s.id, s]))

export const attemptById = Object.fromEntries(listeningAttempts.map((a) => [a.id, a]))
export const studentOfAttempt = (attemptId) =>
  attemptById[attemptId] ? attemptById[attemptId].student_id : attemptId

/** 本人の班（group_packets のメンバー表から引く）。 */
export const selfPacket =
  groupPackets.find((p) => p.member_alias_ids.includes(selfStudent.id)) || groupPackets[0]

export const SELF_ATTEMPT_ID = 'FA-AT-SELF'

export const meaningTagLabel = (tag) =>
  ({
    train_delayed: '電車が遅れている',
    delay_length: '遅れの長さ',
    uncertain_estimate: '見込みが不確か',
    platform_number: 'ホーム番号',
    platform_changed: 'ホームが変わった',
    negated_alternative: '否定された方の候補',
    meeting_place: '待ち合わせ場所',
    landmark_exit: '目印になる出口',
    place_rejected: '会わない場所',
    reason_crowded: '混むという理由',
    meeting_time: '待ち合わせ時刻',
    time_negated: '否定された時刻',
    exact_time: '正確な時刻',
    ticket_printing: 'チケットの印刷可否',
    bring_phone: '持ち物',
    battery_low: '電池が少ない',
    rain_backup: '雨天時の待機',
    shop_hours: '店の閉店時刻',
    permission_can: '肯定の can',
    opening: '冒頭のあいさつ',
    speaker_identity: '話し手が誰か',
    noise_apology: '騒音のことわり',
    closing_request: '最後の依頼',
    contact_trigger: '連絡するきっかけ',
    update_promise: '変更の連絡',
    gate_number: '搭乗口の番号',
    flight_number: '便名',
    boarding_time: '搭乗開始時刻',
    reason_crew: '乗務員という理由',
    baggage: '手荷物',
    landmark_desk: '目印のカウンター',
    opening_hours: '開館時刻',
    weekend_hours: '週末の時刻',
    loan_limit: '貸出点数',
    loan_period: '貸出期間',
    renewal_negated: '延長できない条件',
    room_location: '部屋の場所',
    landmark_stairs: '目印の階段',
    key_request: '鍵の受け取り',
  })[tag] || tag

export const fmtMs = (ms) => {
  const total = Math.round(ms / 1000)
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`
}

export const segmentRange = (seg) => `${fmtMs(seg.start_ms)}–${fmtMs(seg.end_ms)}`
