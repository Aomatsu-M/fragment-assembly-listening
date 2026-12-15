import { useMemo, useState } from 'react'
import {
  FilePenLine,
  Users,
  ArrowRight,
  Lock,
  CheckCircle2,
  AlertTriangle,
  CalendarClock,
  BookOpenCheck,
} from 'lucide-react'
import AudioPlayer from './AudioPlayer'
import { ChoiceGroup, ClusterStats, ConfidenceInput, Head, LockedBanner, MultiChoice, Notice } from './Ui'
import {
  evidenceTags,
  misconversionTags,
  reasonCodes,
  segmentRange,
  session,
  task,
  transcriptOf,
  typicalMishearings,
  verdicts as verdictDefs,
  verdictById,
  meaningTagLabel,
  audioTasks,
  transferAudios,
  fmtMs,
} from '../lib/data'
import { validateFragment, hasErrors, capacity, validateVerdict } from '../lib/validate'
import { round1 } from '../lib/aggregate'
import { useCountdown } from '../lib/useElapsed'
import { buildTransferQueue, todayIso } from '../lib/transfer'
import { RESULT_LABELS } from '../lib/aggregate'

const CERTAINTY_OPTIONS = [
  { id: 'certain', label_ja: '確実', hint: '音として聞こえた、と言えるもの（最大3件）' },
  { id: 'uncertain', label_ja: '不確か', hint: '自信はないが残しておきたいもの（1件）' },
]

/* ------------------------------------------------------------------ 0–3分 */
export function PredictView({ state, push, setView, segments }) {
  const { text } = useCountdown(state.predictStartedAt, session.phases[0].minutes * 60, !state.predictDoneAt)
  return (
    <>
      <Head
        e={`PAPER FIRST · ${session.phases[0].minutes} MIN`}
        t="端末を閉じ、紙に予測を書く。"
        p="題材の予測と、使いそうな既知語を紙に書きます。ここで端末に入力することはありません。"
      />
      <div className="card">
        <div className="paper-box">
          <FilePenLine aria-hidden="true" />
          <b>紙に書くこと</b>
          <ul className="plain-list">
            <li>これから何の音声だと思うか（1〜2行）</li>
            <li>出てきそうな語（英語でも日本語でもよい）</li>
            <li>時刻・数字を書き取る欄をあらかじめ作っておく</li>
          </ul>
        </div>
        <div className="timer">
          <div className="big-number">{text}</div>
          <p className="muted">残り時間（開始時刻からの経過で計算しています）</p>
        </div>
        <div className="btn-row">
          {!state.predictStartedAt && (
            <button type="button" className="secondary" onClick={() => push('predict_started', {})}>
              紙の作業を始める
            </button>
          )}
          <button
            type="button"
            className="primary"
            disabled={!state.predictStartedAt || !!state.predictDoneAt}
            onClick={() => {
              push('predict_done', { task_id: task.id })
              setView('listen')
            }}
          >
            書き終えた <ArrowRight size={16} aria-hidden="true" />
          </button>
        </div>
        {state.predictDoneAt && <LockedBanner>紙の予測は記録済みです。次は一斉聴取です。</LockedBanner>}
      </div>
      <div className="card">
        <div className="card-head">
          <h2>この音声の区間（教師が登録済み）</h2>
          <span className="pill">{segments.length}区間</span>
        </div>
        <p className="muted small">区間の中身はまだ見せません。時刻の目印としてだけ使います。</p>
        <div className="list">
          {segments.map((s) => (
            <div className="row" key={s.id}>
              <div className="row-title">{segmentRange(s)}</div>
              <span className="pill">{s.id}</span>
            </div>
          ))}
        </div>
      </div>
    </>
  )
}

/* ----------------------------------------------------------------- 3–10分 */
export function ListenView({ state, push, setView, segments }) {
  const remaining = Math.max(0, session.max_plays - state.playCount)
  return (
    <>
      <Head
        e={`LISTEN FIRST · PLAY ${state.playCount} / ${session.max_plays}`}
        t="入力せず、紙に断片を残す。"
        p="英語・日本語・図・矢印・空欄を自由に混ぜて構いません。文字入力と検索はこの間できません。"
      />
      <AudioPlayer
        task={task}
        segments={segments}
        playCount={state.playCount}
        maxPlays={session.max_plays}
        rates={session.playback_rates}
        rateAllowed={session.playback_rate_allowed}
        allowFull
        allowSegments={false}
        segmentLockReason="初回聴取では個別の巻き戻しはできません。区間の再聴は30分以降に教師が解禁します（§4）。"
        replayedSegments={state.replayedSegments}
        onPlay={(p) => {
          if (!state.listenStartedAt) push('listen_started', { task_id: task.id })
          push('audio_played', p)
        }}
        onSupport={(p) => push('support_used', p)}
      />
      <div className="card">
        <div className="paper-box">
          <FilePenLine aria-hidden="true" />
          <b>端末には入力しません</b>
          <p className="muted">時刻の目印と、不確かな箇所も紙に残します。</p>
        </div>
        <Notice>
          残り再生 {remaining}回。聞き取れなかったことは失敗ではありません。「聞こえなかった」と書けることが、
          このあとの再配分で使われます。
        </Notice>
        <button
          type="button"
          className="primary"
          disabled={state.playCount < 1}
          onClick={() => setView('fragments')}
        >
          聴取を終え、断片を選ぶ <ArrowRight size={16} aria-hidden="true" />
        </button>
        {state.playCount < 1 && (
          <p className="muted small">1回以上聴くまで断片登録は開けません（FA-FR-002）。</p>
        )}
      </div>
    </>
  )
}

/* ---------------------------------------------------------------- 10–15分 */
const emptyDraft = () => ({ text: '', segment_id: '', certainty_type: '', confidence: null, evidence_tags: [] })

export function FragmentsView({ state, push, say, setView, segments }) {
  const [draft, setDraft] = useState(emptyDraft)
  const [pending, setPending] = useState([])
  const [touched, setTouched] = useState(false)
  const limits = session.fragment_limits
  const locked = !!state.fragmentsLockedAt

  const cap = capacity(pending, limits)
  const errors = validateFragment(draft, limits)
  const typeOptions = CERTAINTY_OPTIONS.map((o) => ({
    ...o,
    label_ja:
      o.id === 'certain'
        ? `確実（${cap.certain} / ${limits.max_certain}）`
        : `不確か（${cap.uncertain} / ${limits.max_uncertain}）`,
  }))

  const canAddThisType =
    draft.certainty_type === 'certain' ? cap.canAddCertain : draft.certainty_type === 'uncertain' ? cap.canAddUncertain : true

  const add = () => {
    setTouched(true)
    if (hasErrors(errors) || !canAddThisType) return
    setPending([...pending, { ...draft, text: draft.text.trim(), local_id: `L${pending.length + 1}`, version: 1 }])
    setDraft(emptyDraft())
    setTouched(false)
  }

  const lock = () => {
    push('fragments_locked', {
      task_id: task.id,
      fragments: pending.map((f, i) => ({ ...f, local_id: `L${i + 1}`, version: 1 })),
    })
    say('断片を確定しました。以降の修正は別版として残ります（FA-FR-005）。')
    setView('hypothesis')
  }

  if (locked) {
    return (
      <>
        <Head
          e="LOCKED · VERSION HISTORY"
          t="確定した断片は、書き換えません。"
          p="原記録はそのまま残し、修正は別版として追記されます（FA-FR-005）。修正は原文照合のあとで行います。"
        />
        <div className="card">
          <LockedBanner>
            <Lock size={15} aria-hidden="true" /> {new Date(state.fragmentsLockedAt).toLocaleTimeString('ja-JP')} に確定
          </LockedBanner>
          <FragmentList fragments={state.fragments} segments={segments} />
        </div>
      </>
    )
  }

  return (
    <>
      <Head
        e={`COMPRESS · MAX ${limits.max_total}`}
        t="紙のメモから、断片を選ぶ。"
        p={`全文ディクテーションではなく、確実${limits.max_certain}件・不確か${limits.max_uncertain}件までを、区間・確信度・根拠つきで登録します。`}
      />

      <div className="card">
        <div className="card-head">
          <h2>登録した断片</h2>
          <span className="pill">
            {pending.length} / {limits.max_total}
          </span>
        </div>
        {pending.length === 0 ? (
          <p className="empty">まだ1件も登録していません。紙のメモを見ながら、下のフォームで1件ずつ足します。</p>
        ) : (
          <FragmentList fragments={pending} segments={segments} onRemove={(i) => setPending(pending.filter((_, k) => k !== i))} />
        )}
      </div>

      {cap.full ? (
        <div className="card">
          <Notice tone="warn">
            {limits.max_total}件に達しました。追加するには、どれかを消して意味を圧縮してください（§14 受入基準）。
          </Notice>
        </div>
      ) : (
        <div className="card">
          <div className="card-head">
            <h2>断片を1件追加する</h2>
            <span className="pill">FA-FR-003 の必須項目</span>
          </div>

          <div className="field">
            <label className="field-label" htmlFor="frag-text">
              断片本文（{limits.max_chars}字以内・英語と日本語を混ぜてよい）
            </label>
            <input
              id="frag-text"
              className="text-in"
              type="text"
              value={draft.text}
              maxLength={limits.max_chars}
              placeholder="例：パン屋で会う ／ platform 14?"
              aria-describedby="frag-text-count"
              aria-invalid={touched && !!errors.text}
              onChange={(e) => setDraft({ ...draft, text: e.target.value })}
            />
            <p className="muted small" id="frag-text-count">
              {draft.text.length} / {limits.max_chars} 字
            </p>
            {touched && errors.text && (
              <p className="notice notice-warn" role="alert">
                {errors.text}
              </p>
            )}
          </div>

          <ChoiceGroup
            label="区間ID（いつ聞こえたか）"
            options={segments.map((s) => ({ id: s.id, label_ja: segmentRange(s), sub: s.id }))}
            describe="sub"
            columns={4}
            value={draft.segment_id}
            onChange={(id) => setDraft({ ...draft, segment_id: id })}
            error={touched ? errors.segment_id : ''}
          />

          <ChoiceGroup
            label="確実／不確か"
            options={typeOptions}
            describe="hint"
            columns={2}
            value={draft.certainty_type}
            onChange={(id) => setDraft({ ...draft, certainty_type: id })}
            error={touched ? errors.certainty_type : ''}
          />
          {draft.certainty_type && !canAddThisType && (
            <Notice tone="warn">この種類はもう追加できません（確実は最大{limits.max_certain}件、不確かは{limits.max_uncertain}件）。</Notice>
          )}

          <ConfidenceInput
            value={draft.confidence}
            onChange={(v) => setDraft({ ...draft, confidence: v })}
            error={touched ? errors.confidence : ''}
          />

          <MultiChoice
            label="知覚根拠タグ（FA-FR-004）"
            options={evidenceTags}
            describe="description_ja"
            columns={3}
            values={draft.evidence_tags}
            onToggle={(id) =>
              setDraft({
                ...draft,
                evidence_tags: draft.evidence_tags.includes(id)
                  ? draft.evidence_tags.filter((x) => x !== id)
                  : [...draft.evidence_tags, id],
              })
            }
            error={touched ? errors.evidence_tags : ''}
          />

          <button type="button" className="secondary" onClick={add}>
            この断片を追加
          </button>
        </div>
      )}

      <div className="card">
        <Notice>
          登録した断片は匿名化され、班の再配分と後日の個別課題に使われます。氏名は表示されません（§12）。
        </Notice>
        <button type="button" className="primary" disabled={pending.length < 1} onClick={lock}>
          <Lock size={16} aria-hidden="true" /> 断片を確定する（あとから書き換えできません）
        </button>
        {pending.length < 1 && <p className="muted small">1件以上登録すると確定できます。</p>}
      </div>
    </>
  )
}

function FragmentList({ fragments, segments, onRemove }) {
  const segLabel = (id) => {
    const s = segments.find((x) => x.id === id)
    return s ? segmentRange(s) : id
  }
  return (
    <div className="list">
      {fragments.map((f, i) => (
        <div className="row" key={f.local_id || i}>
          <div>
            <div className="row-title">{f.text}</div>
            <div className="row-sub">
              区間 {segLabel(f.segment_id)} · {f.certainty_type === 'certain' ? '確実' : '不確か'} · 確信度{' '}
              {f.confidence} · 根拠 {(f.evidence_tags || []).join(' / ')}
              {f.version > 1 ? ` · 第${f.version}版` : ''}
            </div>
          </div>
          {onRemove ? (
            <button type="button" className="ghost" onClick={() => onRemove(i)}>
              取り消す
            </button>
          ) : (
            <span className="pill">第{f.version || 1}版</span>
          )}
        </div>
      ))}
    </div>
  )
}

/* ---------------------------------------------------------------- 15–19分 */
export function HypothesisView({ state, push, setView }) {
  const phase = session.phases.find((p) => p.id === 'hypothesis')
  const { text } = useCountdown(state.fragmentsLockedAt, phase.minutes * 60, !state.hypothesisDoneAt)
  return (
    <>
      <Head
        e={`PAPER · ${phase.minutes} MIN`}
        t="端末を伏せ、自分の全体像を書く。"
        p="この間にプログラムが40人分の重複・矛盾・空白を集計します。ほかの人の断片はまだ見せません。"
      />
      <div className="card">
        <div className="timer">
          <div className="big-number">{text}</div>
          <p className="muted">残り時間</p>
        </div>
        <div className="paper-box">
          <FilePenLine aria-hidden="true" />
          <b>紙に書くこと</b>
          <ul className="plain-list">
            <li>自分の断片だけでどこまで話が通るか</li>
            <li>どうしても埋まらない空白はどこか</li>
            <li>あとで聞き直したい時刻</li>
          </ul>
        </div>
        <button
          type="button"
          className="primary"
          disabled={!!state.hypothesisDoneAt}
          onClick={() => {
            push('hypothesis_done', {})
            setView('packet')
          }}
        >
          書き終えた。班のパケットへ <ArrowRight size={16} aria-hidden="true" />
        </button>
      </div>
    </>
  )
}

/* ------------------------------------------------- 19–42分 班パケット＋判断 */
export function PacketView({ state, push, say, packet, segments, myVerdicts, otherDecisions }) {
  const [drafts, setDrafts] = useState({})
  const [touched, setTouched] = useState({})
  const replayUnlocked = !!state.replayUnlockedAt
  const disputeSegments = useMemo(() => {
    const ids = new Set(packet.items.map((i) => i.cluster.segment_id))
    return segments.filter((s) => ids.has(s.id))
  }, [packet, segments])

  const setDraft = (cid, patch) => setDrafts((d) => ({ ...d, [cid]: { ...(d[cid] || {}), ...patch } }))

  const submit = (item) => {
    const cid = item.cluster.id
    const draft = drafts[cid] || {}
    const def = verdictById[draft.verdict]
    const errs = validateVerdict(draft, def)
    setTouched((t) => ({ ...t, [cid]: true }))
    if (hasErrors(errs)) return
    const prev = myVerdicts[cid]
    push('verdict_registered', {
      packet_id: packet.id,
      group_id: packet.group_id,
      cluster_id: cid,
      verdict: draft.verdict,
      revised_text: draft.revised_text || null,
      evidence_segment_id: draft.evidence_segment_id || item.cluster.segment_id,
      reason_code: draft.reason_code || null,
      version: prev ? (prev.version || 1) + 1 : 1,
      replayed_before_decision: state.replayedSegments.includes(item.cluster.segment_id),
    })
    say(prev ? '判断を新しい版として追記しました。' : '班の判断を登録しました。')
  }

  return (
    <>
      <Head
        e={`GROUP PACKET · TEAM ${packet.group_id}`}
        t="異なる断片を、紙で組み立てる。"
        p="匿名の断片と少数意見を残し、採用・修正・棄却・保留は必ず再聴のあとで決めます。"
      />

      <div className="grid">
        <div className="card span8">
          <div className="card-head">
            <h2>配布された断片</h2>
            <span className="pill">{packet.items.length}件 · seed {packet.allocation_seed}</span>
          </div>
          <Notice>
            出現人数は「何人がそう聞いたか」であって、正しさではありません。平均確信度も別の指標です。
            どちらも正解の印ではありません（FA-FR-010）。
          </Notice>
          {packet.items.map((item) => {
            const c = item.cluster
            const cid = c.id
            const draft = drafts[cid] || {}
            const def = verdictById[draft.verdict]
            const errs = touched[cid] ? validateVerdict(draft, def) : {}
            const replayed = state.replayedSegments.includes(c.segment_id)
            const registered = myVerdicts[cid]
            const others = otherDecisions.get(cid) || []
            const seg = segments.find((s) => s.id === c.segment_id)
            return (
              <div className="fb-card" key={cid}>
                <div className="card-head">
                  <h2>{c.label}</h2>
                  <span className={item.source === 'redistributed' ? 'status' : 'pill'}>
                    {item.source === 'redistributed' ? '再配分' : '自班の断片'}
                  </span>
                </div>
                <p className="row-sub">
                  区間 {seg ? segmentRange(seg) : c.segment_id} · {c.relation_type === 'conflict' ? '対立あり' : c.relation_type === 'minority' ? '少数' : c.relation_type === 'unmatched' ? '未統合' : '一致'}
                </p>
                <ClusterStats cluster={c} showBandOnly />
                <p className="muted small">
                  この教室で書かれた表記: {c.surface_variants.join(' / ')}
                  {c.rules_applied.length > 0 && `（正規化 ${c.rules_applied.join(', ')}）`}
                </p>

                {!replayed && (
                  <Notice tone="warn">
                    <AlertTriangle size={14} aria-hidden="true" /> 判断ボタンは、この区間（{seg ? segmentRange(seg) : c.segment_id}）を
                    再聴してから使えます（§9 画面要件4）。
                    {!replayUnlocked && ' いまは教師が区間再聴を解禁するのを待っています。'}
                  </Notice>
                )}

                <ChoiceGroup
                  label="班の判断（FA-FR-013）"
                  options={verdictDefs}
                  describe="description_ja"
                  columns={4}
                  value={draft.verdict || ''}
                  disabled={!replayed}
                  onChange={(v) => setDraft(cid, { verdict: v })}
                  error={errs.verdict}
                />
                {draft.verdict === 'revise' && (
                  <div className="field">
                    <label className="field-label" htmlFor={`rev-${cid}`}>
                      どう直すか（80字以内）
                    </label>
                    <input
                      id={`rev-${cid}`}
                      className="text-in"
                      type="text"
                      maxLength={80}
                      value={draft.revised_text || ''}
                      placeholder="例：platform fourteen（4ではなく14）"
                      onChange={(e) => setDraft(cid, { revised_text: e.target.value })}
                    />
                    {errs.revised_text && <p className="notice notice-warn" role="alert">{errs.revised_text}</p>}
                  </div>
                )}
                {draft.verdict && (
                  <>
                    <ChoiceGroup
                      label="根拠にした区間"
                      options={segments.map((s) => ({ id: s.id, label_ja: segmentRange(s), sub: s.id }))}
                      describe="sub"
                      columns={4}
                      value={draft.evidence_segment_id || ''}
                      disabled={!replayed}
                      onChange={(v) => setDraft(cid, { evidence_segment_id: v })}
                      error={errs.evidence_segment_id}
                    />
                    <ChoiceGroup
                      label="理由コード"
                      options={reasonCodes.filter((r) => r.for_verdicts.includes(draft.verdict))}
                      columns={3}
                      value={draft.reason_code || ''}
                      disabled={!replayed}
                      onChange={(v) => setDraft(cid, { reason_code: v })}
                      error={errs.reason_code}
                    />
                  </>
                )}
                <div className="btn-row">
                  <button type="button" className="secondary" disabled={!replayed} onClick={() => submit(item)}>
                    {registered ? '判断を修正して追記する' : 'この断片の判断を登録'}
                  </button>
                </div>
                {registered && (
                  <p className="muted small">
                    <CheckCircle2 size={14} aria-hidden="true" /> 登録済み（第{registered.version}版）:{' '}
                    {verdictById[registered.verdict]?.label_ja} · 根拠 {registered.evidence_segment_id}
                  </p>
                )}
                {others.length > 0 && (
                  <p className="muted small">
                    ほかの班の判断: {['adopt', 'revise', 'reject', 'hold'].map((v) => `${verdictById[v].label_ja} ${others.filter((o) => o.verdict === v).length}`).join(' / ')}
                    （多い判断が正しいという意味ではありません）
                  </p>
                )}
              </div>
            )
          })}
        </div>

        <div className="card span4">
          <div className="paper-box">
            <Users aria-hidden="true" />
            <b>紙で全体仮説</b>
            <p className="muted">
              少数断片を消さず、空白は空白のまま残します。
              <br />
              担当の空白区間: {packet.blank_segment_id || 'なし'}
            </p>
          </div>
          <AudioPlayer
            task={task}
            segments={disputeSegments}
            playCount={state.playCount}
            maxPlays={session.max_plays}
            rates={session.playback_rates}
            rateAllowed={session.playback_rate_allowed}
            allowFull={false}
            allowSegments={replayUnlocked}
            segmentLockReason="教師が「区間再聴」を解禁すると押せます（§4 30〜36分）。"
            replayedSegments={state.replayedSegments}
            onPlay={(p) => push('audio_played', p)}
            onSupport={(p) => push('support_used', p)}
          />
        </div>
      </div>
    </>
  )
}

/* ------------------------------------------- 42–50分 原音・原文照合＋再統合 */
export function TranscriptView({ state, push, say, clusters, segments, myFragments }) {
  const [position, setPosition] = useState(0)
  const [log, setLog] = useState({ segment_id: '', misperception_tag: '', cause_hypothesis: '', future_cue: '' })
  const [revise, setRevise] = useState({ local_id: '', text: '' })
  const [touched, setTouched] = useState(false)
  const released = !!state.transcriptReleasedAt
  const tr = transcriptOf(task.id)

  if (!released) {
    return (
      <>
        <Head
          e="TRANSCRIPT LOCKED"
          t="原文はまだ開きません。"
          p="原文は教師が解禁するまで非表示です（FA-FR-014）。それまでは音と自分の紙だけで考えます。"
        />
        <div className="card">
          <LockedBanner>
            <Lock size={15} aria-hidden="true" /> 教師の解禁待ち。解禁されると、原文が音声区間と同期して表示されます。
          </LockedBanner>
        </div>
      </>
    )
  }

  const current = tr.lines.find((l) => position >= l.start_ms && position < l.end_ms)
  const submitLog = () => {
    setTouched(true)
    if (!log.segment_id || !log.misperception_tag || !log.cause_hypothesis.trim() || !log.future_cue.trim()) return
    push('reintegration_submitted', { ...log, task_id: task.id, verified_against_source: true })
    say('誤変換タグを提出しました。次回の手掛かりとして遅延課題に引き継ぎます。')
    setLog({ segment_id: '', misperception_tag: '', cause_hypothesis: '', future_cue: '' })
    setTouched(false)
  }

  return (
    <>
      <Head
        e="SOURCE CHECK · 42–50 MIN"
        t="多数派が合っているとは限らない。"
        p="原文と音を突き合わせ、どこで意味が入れ替わったのかを自分の紙に書きます。全文の書き写しはしません。"
      />

      <div className="grid">
        <div className="card span7">
          <div className="card-head">
            <h2>原文（音声区間と同期）</h2>
            <span className="pill">{current ? segmentRange(current) : '再生すると現在位置が光ります'}</span>
          </div>
          <div className="list">
            {tr.lines.map((l) => {
              const seg = segments.find((s) => s.id === l.segment_id)
              const active = current && current.segment_id === l.segment_id
              return (
                <div className={`row block${active ? ' hit' : ''}`} key={l.segment_id}>
                  <div>
                    <div className="row-sub mono">
                      {fmtMs(l.start_ms)}–{fmtMs(l.end_ms)} · {l.segment_id}
                      {active ? ' · 再生中' : ''}
                    </div>
                    <div className="row-title">{l.text_en}</div>
                    <div className="row-sub">{l.gloss_ja}</div>
                    {l.focus_spans.length > 0 && (
                      <ul className="plain-list small">
                        {l.focus_spans.map((f) => (
                          <li key={f.text}>
                            <b>{f.text}</b> — {f.note_ja}
                          </li>
                        ))}
                      </ul>
                    )}
                    {seg && (
                      <div className="row-sub">
                        教師が回収したい意味単位:{' '}
                        {(seg.required_meaning_tags || []).map(meaningTagLabel).join(' / ') || '（なし）'}
                      </div>
                    )}
                  </div>
                </div>
              )
            })}
          </div>
        </div>

        <div className="card span5">
          <AudioPlayer
            task={task}
            segments={segments}
            playCount={state.playCount}
            maxPlays={session.max_plays}
            rates={session.playback_rates}
            rateAllowed={session.playback_rate_allowed}
            allowFull={false}
            allowSegments
            replayedSegments={state.replayedSegments}
            onPlay={(p) => push('audio_played', p)}
            onSupport={(p) => push('support_used', p)}
            onPosition={setPosition}
          />
        </div>

        <div className="card span12">
          <div className="card-head">
            <h2>クラス断片と原音の突き合わせ</h2>
            <span className="status">正解色は使いません</span>
          </div>
          <div className="table-scroll">
            <table className="table">
              <caption className="sr-only">クラスタごとの出現人数・平均確信度・原音との一致</caption>
              <thead>
                <tr>
                  <th scope="col">区間</th>
                  <th scope="col">断片</th>
                  <th scope="col">出現人数</th>
                  <th scope="col">平均確信度</th>
                  <th scope="col">原音との一致</th>
                </tr>
              </thead>
              <tbody>
                {clusters.map((c) => (
                  <tr key={c.id}>
                    <td className="mono">{c.segment_id}</td>
                    <td>{c.label}</td>
                    <td>
                      {c.people_count}人<span className="muted small">（{c.people_band}）</span>
                    </td>
                    <td>{round1(c.avg_confidence)}</td>
                    <td>
                      {c.matches_source === true ? '一致' : c.matches_source === false ? '不一致' : '教師確認が必要'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Notice tone="warn">
            人数の多かった断片が不一致になっている行があります。多数派を正答として表示せず、棄却と原因の記録を求めます（§14）。
          </Notice>
          <div className="list">
            {typicalMishearings
              .filter((m) => m.expected_majority)
              .map((m) => (
                <div className="row" key={m.id}>
                  <div>
                    <div className="row-title">
                      {m.actual} → <span className="warn">{m.heard_as}</span>
                    </div>
                    <div className="row-sub">
                      {m.segment_id} · {m.note_ja}
                    </div>
                  </div>
                  <span className="pill">{m.misconversion_tag}</span>
                </div>
              ))}
          </div>
        </div>

        <div className="card span6">
          <div className="card-head">
            <h2>断片の修正（別版として追記）</h2>
            <span className="pill">FA-FR-005</span>
          </div>
          {myFragments.length === 0 ? (
            <p className="empty">この端末には確定済みの断片がありません。</p>
          ) : (
            <>
              <ChoiceGroup
                label="直す断片"
                options={myFragments.map((f) => ({ id: f.local_id, label_ja: f.text, sub: `${f.segment_id} · 第${f.version}版` }))}
                describe="sub"
                columns={2}
                value={revise.local_id}
                onChange={(id) => setRevise({ local_id: id, text: '' })}
              />
              <div className="field">
                <label className="field-label" htmlFor="revise-text">
                  直した本文（80字以内）
                </label>
                <input
                  id="revise-text"
                  className="text-in"
                  type="text"
                  maxLength={80}
                  value={revise.text}
                  placeholder="例：platform fourteen"
                  onChange={(e) => setRevise({ ...revise, text: e.target.value })}
                />
              </div>
              <button
                type="button"
                className="secondary"
                disabled={!revise.local_id || !revise.text.trim()}
                onClick={() => {
                  const src = myFragments.find((f) => f.local_id === revise.local_id)
                  push('fragment_revised', {
                    ...src,
                    local_id: `${src.local_id}v${(src.version || 1) + 1}`,
                    supersedes_local_id: src.local_id,
                    text: revise.text.trim(),
                    version: (src.version || 1) + 1,
                  })
                  say('修正を第2版として追記しました。第1版の記録は残ります。')
                  setRevise({ local_id: '', text: '' })
                }}
              >
                修正を追記する
              </button>
              <p className="muted small">元の記録は消えません。集計では第1版（15〜19分時点）と分けて扱います。</p>
            </>
          )}
        </div>

        <div className="card span6">
          <div className="card-head">
            <h2>誤変換タグの提出（48–50分）</h2>
            <span className="pill">FA-FR-015</span>
          </div>
          <ChoiceGroup
            label="どの区間で入れ替わったか"
            options={segments.map((s) => ({ id: s.id, label_ja: segmentRange(s), sub: s.id }))}
            describe="sub"
            columns={4}
            value={log.segment_id}
            onChange={(v) => setLog({ ...log, segment_id: v })}
            error={touched && !log.segment_id ? '区間を選んでください。' : ''}
          />
          <ChoiceGroup
            label="誤変換タグ"
            options={misconversionTags}
            describe="example_ja"
            columns={2}
            value={log.misperception_tag}
            onChange={(v) =>
              setLog({
                ...log,
                misperception_tag: v,
                future_cue: log.future_cue || misconversionTags.find((m) => m.id === v)?.next_cue_ja || '',
              })
            }
            error={touched && !log.misperception_tag ? 'タグを選んでください。' : ''}
          />
          <div className="field">
            <label className="field-label" htmlFor="cause">
              原因仮説（なぜそう聞こえたか）
            </label>
            <input
              id="cause"
              className="text-in"
              type="text"
              maxLength={120}
              value={log.cause_hypothesis}
              placeholder="例：数字の語尾まで聞かずに判断した"
              onChange={(e) => setLog({ ...log, cause_hypothesis: e.target.value })}
            />
          </div>
          <div className="field">
            <label className="field-label" htmlFor="cue">
              次回の手掛かり
            </label>
            <input
              id="cue"
              className="text-in"
              type="text"
              maxLength={120}
              value={log.future_cue}
              placeholder="例：数字は強勢の位置を最後まで聞く"
              onChange={(e) => setLog({ ...log, future_cue: e.target.value })}
            />
          </div>
          <button type="button" className="primary" onClick={submitLog}>
            <BookOpenCheck size={16} aria-hidden="true" /> 提出する（全文の書き写しは不要）
          </button>
          {state.reintegration.length > 0 && (
            <div className="list">
              {state.reintegration.map((r, i) => (
                <div className="row" key={i}>
                  <div>
                    <div className="row-title">{misconversionTags.find((m) => m.id === r.misperception_tag)?.label_ja}</div>
                    <div className="row-sub">
                      {r.segment_id} · {r.cause_hypothesis}
                    </div>
                  </div>
                  <span className="status ok">提出済み</span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </>
  )
}

/* --------------------------------------------------------------- 遅延課題 */
export function TransferView({ state, push, say }) {
  const [draft, setDraft] = useState({})
  const queue = useMemo(
    () => buildTransferQueue(session, transferAudios, state.transferResults, todayIso()),
    [state.transferResults],
  )
  const submitted = state.reintegration.length > 0

  return (
    <>
      <Head
        e="DELAYED · UNKNOWN SPEAKER"
        t="後日、支援なしで聞く。"
        p="同じ音声特徴を含む別の音声を、未知話者・別話題・別速度で出します。検索・字幕・原文・AIは使えません（§15）。"
      />
      {!submitted && <Notice tone="warn">誤変換タグを提出すると、遅延課題が予約されます。</Notice>}
      <div className="card">
        <div className="list">
          {queue.map((q) => {
            const ta = q.transfer_audio
            const t = audioTasks.find((x) => x.id === ta.task_id)
            const d = draft[ta.id] || {}
            return (
              <div className="fb-card" key={ta.id}>
                <div className="card-head">
                  <h2>
                    <CalendarClock size={16} aria-hidden="true" /> {q.due_date}（{ta.offset_days}日後）
                  </h2>
                  <span className={q.overdue ? 'status' : 'pill'}>{RESULT_LABELS[q.result]}</span>
                </div>
                <p className="row-sub">
                  {q.content_visible ? t.title : '課題の内容は当日まで表示しません（FA-AC-007）'} ·{' '}
                  {t.speaker_note}
                </p>
                <p className="muted small">対象の音声特徴: {ta.target_feature_tags.join(' / ')}</p>
                {q.overdue && (
                  <Notice tone="warn">
                    期限を過ぎています。未実施は失敗ではありません。{q.carried_over_to} へ繰り越します。
                  </Notice>
                )}
                <ChoiceGroup
                  label="結果を記録する"
                  options={['unsupported_success', 'supported_success', 'relapse', 'pending'].map((id) => ({
                    id,
                    label_ja: RESULT_LABELS[id],
                  }))}
                  columns={4}
                  value={d.result || ''}
                  disabled={!submitted}
                  onChange={(v) => setDraft({ ...draft, [ta.id]: { ...d, result: v } })}
                />
                {d.result === 'relapse' && (
                  <ChoiceGroup
                    label="再発した誤変換"
                    options={misconversionTags}
                    columns={3}
                    value={d.misperception_tag || ''}
                    onChange={(v) => setDraft({ ...draft, [ta.id]: { ...d, misperception_tag: v } })}
                  />
                )}
                <button
                  type="button"
                  className="secondary"
                  disabled={!submitted || !d.result}
                  onClick={() => {
                    push('transfer_result_recorded', {
                      transfer_audio_id: ta.id,
                      result: d.result,
                      misperception_tag: d.misperception_tag || null,
                      support_level: 'none',
                      due_date: q.due_date,
                    })
                    say('遅延課題の結果を記録しました。')
                  }}
                >
                  記録する
                </button>
              </div>
            )
          })}
        </div>
      </div>
      <div className="card">
        <div className="card-head">
          <h2>この授業での「支援」の記録</h2>
          <span className="pill">{state.supportLog.length}件</span>
        </div>
        <p className="muted small">
          §11 により、速度変更などの支援利用は履歴として残します。遅延課題は支援なしで評価します。
        </p>
        {state.supportLog.length === 0 ? (
          <p className="empty">支援の利用はありません。</p>
        ) : (
          <div className="list">
            {state.supportLog.map((s, i) => (
              <div className="row" key={i}>
                <div className="row-title">再生速度 ×{s.value}</div>
                <span className="row-sub">{new Date(s.at).toLocaleTimeString('ja-JP')}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </>
  )
}
