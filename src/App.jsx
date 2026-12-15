import { useCallback, useMemo, useState } from 'react'
import {
  AlertTriangle,
  AudioLines,
  BookOpenCheck,
  CalendarClock,
  ClipboardCheck,
  Headphones,
  LayoutDashboard,
  Lock,
  Puzzle,
  RotateCcw,
  Users,
  FilePenLine,
} from 'lucide-react'

/* ------------------------------------------------------------------ */
/* データ（C6）。すべて 教材データ等/12 の正本を @data alias で直参照する。 */
/* App.jsx の中に断片・区間・コード表をハードコードしない。               */
/* ------------------------------------------------------------------ */
import {
  SELF_ATTEMPT_ID,
  fragmentsMock,
  fragmentClusterDefs,
  groupDecisions,
  listeningAttempts,
  normalizationRules,
  segments as taskSegments,
  selfStudent,
  session,
  students,
  studentById,
  studentOfAttempt,
  task,
} from './lib/data'
import { appendEvent, clearEvents, currentFragments, currentVerdicts, deriveState, loadEvents } from './lib/storage'
import { blankMeaningUnits, blankSegments, buildClusters, conflictGroups, timelineDensity } from './lib/cluster'
import { buildGroups, buildPackets } from './lib/assign'
import { Head, BottomTabs } from './components/Ui'
import {
  FragmentsView,
  HypothesisView,
  ListenView,
  PacketView,
  PredictView,
  TranscriptView,
  TransferView,
} from './components/StudentViews'
import {
  TeacherConflict,
  TeacherDashboard,
  TeacherGroups,
  TeacherLive,
  TeacherQueue,
  TeacherTransfer,
} from './components/TeacherViews'

/* ------------------------------------------------------------------ */

const STUDENT_NAV = [
  ['predict', '題材予測', FilePenLine],
  ['listen', 'まず聴く', Headphones],
  ['fragments', '断片登録', Puzzle],
  ['hypothesis', '個人仮説', BookOpenCheck],
  ['packet', '班パケット', Users],
  ['transcript', '原文照合', ClipboardCheck],
  ['transfer', '遅延課題', CalendarClock],
]

const TEACHER_NAV = [
  ['dash', 'クラス地図', LayoutDashboard],
  ['live', '一斉進行', AudioLines],
  ['conflict', '対立区間', AlertTriangle],
  ['groups', '班編成・再配分', Users],
  ['queue', '未統合の確認', ClipboardCheck],
  ['transfer', '遅延転移', CalendarClock],
]

/**
 * C3 / FA-FR-002: サイドナビは step を無視して全画面へ飛べてはならない。
 * 「聴取0回で断片登録」を特に禁止する。
 */
function gateOf(id, role, state) {
  if (role === 'teacher') return { allowed: true, reason: '' }
  switch (id) {
    case 'listen':
      return state.predictDoneAt
        ? { allowed: true, reason: '' }
        : { allowed: false, reason: '：先に紙で題材予測を終えてください。' }
    case 'fragments':
      // FA-FR-002: 聴取が1回も終わっていないうちは開けない。
      if (!state.predictDoneAt) return { allowed: false, reason: '：先に紙で題材予測を終えてください。' }
      return state.playCount >= 1
        ? { allowed: true, reason: '' }
        : { allowed: false, reason: '：一斉聴取を1回以上終えるまで開けません（FA-FR-002）。' }
    case 'hypothesis':
      return state.fragmentsLockedAt
        ? { allowed: true, reason: '' }
        : { allowed: false, reason: '：断片を確定するまで開けません。' }
    case 'packet':
      return state.hypothesisDoneAt
        ? { allowed: true, reason: '' }
        : { allowed: false, reason: '：紙で個人仮説を書き終えるまで開けません。' }
    case 'transcript':
      return state.hypothesisDoneAt
        ? { allowed: true, reason: '' }
        : { allowed: false, reason: '：班の再構成の前に原文は開きません（FA-FR-014）。' }
    case 'transfer':
      return state.fragmentsLockedAt
        ? { allowed: true, reason: '' }
        : { allowed: false, reason: '：本時の断片登録が終わってから開きます。' }
    default:
      return { allowed: true, reason: '' }
  }
}

/** 本人が localStorage に確定した断片を、モック39人と同じ形へ揃える（C7）。 */
function toFragmentRecords(list) {
  return list.map((f, i) => ({
    id: `FA-FR-SELF-${String(i + 1).padStart(2, '0')}`,
    attempt_id: SELF_ATTEMPT_ID,
    task_id: task.id,
    segment_id: f.segment_id,
    text: f.text,
    certainty_type: f.certainty_type,
    confidence: f.confidence,
    evidence_tags: f.evidence_tags || [],
    version: f.version || 1,
    supersedes_fragment_id: f.supersedes_local_id || null,
    submitted_at: f.locked_at || null,
  }))
}

export default function App() {
  const [events, setEvents] = useState(loadEvents)
  const [role, setRole] = useState('student')
  const [studentView, setStudentView] = useState('predict')
  const [teacherView, setTeacherView] = useState('dash')
  const [toast, setToast] = useState('')

  const state = useMemo(() => deriveState(events), [events])

  const say = useCallback((text) => {
    setToast(text)
    window.setTimeout(() => setToast(''), 2600)
  }, [])

  const push = useCallback((type, payload) => {
    appendEvent(type, payload)
    setEvents(loadEvents())
  }, [])

  /* -------------------------------- 集計母集団：モック39人＋本人1人＝40人 */
  const myFragments = useMemo(() => currentFragments(state), [state])
  const selfRecords = useMemo(() => toFragmentRecords(myFragments), [myFragments])
  const allFragments = useMemo(() => fragmentsMock.concat(selfRecords), [selfRecords])

  /* ---------------- FA-FR-006 / 007: 正規化辞書による決定論的クラスタリング */
  const clusters = useMemo(
    () => buildClusters(allFragments, { rules: normalizationRules, defs: fragmentClusterDefs }),
    [allFragments],
  )
  const blanks = useMemo(() => blankSegments(taskSegments, clusters), [clusters])
  const blankUnits = useMemo(() => blankMeaningUnits(taskSegments, clusters), [clusters])
  const conflicts = useMemo(() => conflictGroups(clusters), [clusters])
  const density = useMemo(() => timelineDensity(taskSegments, allFragments), [allFragments])

  /* ------------------------------- FA-FR-009: 班編成と再配分（この案の中核） */
  const coverageByStudent = useMemo(() => {
    const map = new Map(students.map((s) => [s.id, new Set()]))
    for (const c of clusters) {
      for (const m of c.members) {
        const sid = m.attempt_id === SELF_ATTEMPT_ID ? selfStudent.id : studentOfAttempt(m.attempt_id)
        if (map.has(sid)) map.get(sid).add(c.id)
      }
    }
    return map
  }, [clusters])

  const groups = useMemo(
    () =>
      buildGroups(students, coverageByStudent, clusters, {
        size: session.group_size,
        count: session.group_count,
        seed: session.allocation_seed,
      }),
    [coverageByStudent, clusters],
  )

  const packets = useMemo(
    () =>
      buildPackets(groups, clusters, blanks, {
        seed: session.allocation_seed,
        attemptIdOf: (sid) =>
          sid === selfStudent.id
            ? SELF_ATTEMPT_ID
            : (listeningAttempts.find((a) => a.student_id === sid) || {}).id || sid,
      }),
    [groups, clusters, blanks],
  )

  const myPacket = useMemo(
    () => packets.find((p) => p.member_ids.includes(selfStudent.id)) || packets[0],
    [packets],
  )

  const myVerdicts = useMemo(() => currentVerdicts(state), [state])
  const otherDecisions = useMemo(() => {
    const m = new Map()
    for (const d of groupDecisions) {
      if (myPacket && d.group_id === myPacket.group_id) continue
      if (!m.has(d.cluster_id)) m.set(d.cluster_id, [])
      m.get(d.cluster_id).push(d)
    }
    return m
  }, [myPacket])

  const selfLocked = !!state.fragmentsLockedAt

  /* ---------------------------------------------------------------- 画面 */
  const view = role === 'teacher' ? teacherView : studentView
  const setView = role === 'teacher' ? setTeacherView : setStudentView
  const nav = role === 'teacher' ? TEACHER_NAV : STUDENT_NAV
  const currentGate = gateOf(view, role, state)

  const goto = (id) => {
    const gate = gateOf(id, role, state)
    if (!gate.allowed) {
      say(`まだ開けません${gate.reason}`)
      return
    }
    setView(id)
  }

  const switchRole = (next) => {
    setRole(next)
    if (next === 'teacher') setTeacherView('dash')
    else setStudentView('predict')
  }

  const navItems = nav.map(([id, label, Icon]) => {
    const gate = gateOf(id, role, state)
    return { id, label, Icon, disabled: !gate.allowed, reason: gate.reason }
  })

  return (
    <div className="app">
      <a className="skip-link" href="#main">
        本文へ移動
      </a>
      <header className="topbar">
        <div className="brand">
          <div className="logo" aria-hidden="true">
            <Puzzle size={19} />
          </div>
          <span>Fragment Assembly Listening</span>
        </div>
        <div className="top-actions">
          <span className="pill">
            {session.class_id}組 · 通し再生 {state.playCount} / {session.max_plays}
          </span>
          <div className="role" role="group" aria-label="役割の切り替え">
            <button
              type="button"
              className={role === 'teacher' ? 'active' : ''}
              aria-pressed={role === 'teacher'}
              onClick={() => switchRole('teacher')}
            >
              教員
            </button>
            <button
              type="button"
              className={role === 'student' ? 'active' : ''}
              aria-pressed={role === 'student'}
              onClick={() => switchRole('student')}
            >
              生徒
            </button>
          </div>
        </div>
      </header>

      <div className="shell">
        <aside>
          <p className="nav-label" id="nav-label">
            Listening fragments
          </p>
          <nav className="nav" aria-labelledby="nav-label">
            {navItems.map(({ id, label, Icon, disabled, reason }) => (
              <button
                key={id}
                type="button"
                className={view === id ? 'active' : ''}
                aria-current={view === id ? 'page' : undefined}
                disabled={disabled}
                title={disabled ? reason : undefined}
                onClick={() => goto(id)}
              >
                <Icon size={16} aria-hidden="true" />
                <span>{label}</span>
                {disabled && <Lock size={13} aria-hidden="true" className="nav-lock" />}
              </button>
            ))}
          </nav>
          {/* C3: 開けない理由を文言で示す */}
          {navItems.some((n) => n.disabled) && (
            <ul className="nav-why">
              {navItems
                .filter((n) => n.disabled)
                .map((n) => (
                  <li key={n.id}>
                    <b>{n.label}</b>
                    {n.reason}
                  </li>
                ))}
            </ul>
          )}
          <div className="side-note">
            <strong>不完全なまま、持ち寄る。</strong>
            <p>多数派も正解とは限りません。最後は必ず原音へ戻ります。</p>
          </div>
          <button
            type="button"
            className="ghost"
            style={{ marginTop: 14, width: '100%' }}
            onClick={() => {
              clearEvents()
              setEvents(loadEvents())
              setStudentView('predict')
              say('この端末の記録を消去しました')
            }}
          >
            <RotateCcw size={15} aria-hidden="true" /> この端末の記録を消去
          </button>
        </aside>

        <main id="main">
          {!currentGate.allowed ? (
            <>
              <Head e="LOCKED" t="まだ開けません。" p={`この画面は${currentGate.reason.replace(/^：/, '')}`} />
              <div className="card">
                <p className="empty">
                  <Lock size={16} aria-hidden="true" /> {currentGate.reason.replace(/^：/, '')}
                </p>
              </div>
            </>
          ) : role === 'teacher' ? (
            <Teacher
              view={teacherView}
              state={state}
              push={push}
              say={say}
              allFragments={allFragments}
              clusters={clusters}
              blanks={blanks}
              blankUnits={blankUnits}
              conflicts={conflicts}
              density={density}
              groups={groups}
              packets={packets}
              selfLocked={selfLocked}
            />
          ) : (
            <Student
              view={studentView}
              setView={setView}
              state={state}
              push={push}
              say={say}
              clusters={clusters}
              packet={myPacket}
              myVerdicts={myVerdicts}
              otherDecisions={otherDecisions}
              myFragments={myFragments}
            />
          )}
        </main>
      </div>

      {/* C10: 900px 以下でもナビを失わない */}
      <BottomTabs items={navItems} view={view} setView={goto} />

      <div className="toast-region" role="status" aria-live="polite">
        {toast && <div className="toast">{toast}</div>}
      </div>
    </div>
  )
}

function Teacher({
  view,
  state,
  push,
  say,
  allFragments,
  clusters,
  blanks,
  blankUnits,
  conflicts,
  density,
  groups,
  packets,
  selfLocked,
}) {
  if (view === 'live')
    return (
      <TeacherLive
        state={state}
        push={push}
        say={say}
        attempts={listeningAttempts}
        selfLocked={selfLocked}
        blanks={blanks}
        conflicts={conflicts}
      />
    )
  if (view === 'conflict')
    return <TeacherConflict conflicts={conflicts} clusters={clusters} decisions={groupDecisions} />
  if (view === 'groups')
    return (
      <TeacherGroups
        groups={groups}
        packets={packets}
        clusters={clusters}
        blanks={blanks}
        studentById={studentById}
      />
    )
  if (view === 'queue') return <TeacherQueue clusters={clusters} state={state} push={push} say={say} />
  if (view === 'transfer') return <TeacherTransfer state={state} />
  return (
    <TeacherDashboard
      allFragments={allFragments}
      clusters={clusters}
      blanks={blanks}
      blankUnits={blankUnits}
      conflicts={conflicts}
      density={density}
      attempts={listeningAttempts}
      selfLocked={selfLocked}
    />
  )
}

function Student({
  view,
  setView,
  state,
  push,
  say,
  clusters,
  packet,
  myVerdicts,
  otherDecisions,
  myFragments,
}) {
  if (view === 'listen')
    return <ListenView state={state} push={push} setView={setView} segments={taskSegments} />
  if (view === 'fragments')
    return <FragmentsView state={state} push={push} say={say} setView={setView} segments={taskSegments} />
  if (view === 'hypothesis') return <HypothesisView state={state} push={push} setView={setView} />
  if (view === 'packet')
    return (
      <PacketView
        state={state}
        push={push}
        say={say}
        packet={packet}
        segments={taskSegments}
        myVerdicts={myVerdicts}
        otherDecisions={otherDecisions}
      />
    )
  if (view === 'transcript')
    return (
      <TranscriptView
        state={state}
        push={push}
        say={say}
        clusters={clusters}
        segments={taskSegments}
        myFragments={myFragments}
      />
    )
  if (view === 'transfer') return <TransferView state={state} push={push} say={say} />
  return <PredictView state={state} push={push} setView={setView} segments={taskSegments} />
}
