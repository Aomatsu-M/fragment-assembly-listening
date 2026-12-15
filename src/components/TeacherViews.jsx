import { useMemo } from 'react'
import { AlertTriangle, CheckCircle2, Lock, Unlock, Users } from 'lucide-react'
import { DensityChart, Head, Metric, Notice } from './Ui'
import {
  aiProposals,
  evidenceTags,
  meaningTagLabel,
  misconversionTags,
  reasonCodes,
  reintegrationLogs,
  segmentRange,
  session,
  task,
  transferAttempts,
  transferAudios,
  verdictById,
} from '../lib/data'
import {
  anonymizeCounts,
  confidenceHistogram,
  evidenceTally,
  misconversionTally,
  progress,
  round1,
  RESULT_LABELS,
  transferSummary,
  verdictTally,
} from '../lib/aggregate'
import { fragmentsForClustering } from '../lib/cluster'
import { allocationAudit } from '../lib/assign'
import { useElapsed } from '../lib/useElapsed'
import { formatMMSS } from '../lib/useElapsed'

export function TeacherDashboard({ allFragments, clusters, blanks, blankUnits, conflicts, density, attempts, selfLocked }) {
  const v1 = fragmentsForClustering(allFragments)
  const hist = confidenceHistogram(v1)
  const ev = evidenceTally(v1, evidenceTags)
  const prog = progress(attempts, selfLocked)
  const anon = anonymizeCounts(
    clusters.map((c) => ({ label: c.label, count: c.people_count })),
    session.min_cell_size,
  )

  return (
    <>
      <Head
        e={`${session.class_id}組 · ${Math.round(task.duration_ms / 1000)} SEC AUDIO`}
        t="断片から組み、原音で確かめる。"
        p="集合知の省略・誤聴・同調・付加を、時間軸に沿って見ます。多い断片を正解として色づけしません。"
      />
      <div className="grid">
        <Metric n={v1.length} l="登録断片（第1版）" d={`${prog.done} / ${prog.total}人が確定`} />
        <Metric n={clusters.length} l="クラスタ" d="規則による完全一致統合" />
        <Metric n={blanks.length} l="空白区間" d="断片が0件の区間" />
        <Metric n={blankUnits.length} l="空白の意味単位" d="回収したい単位のうち未達" />

        <div className="card span8">
          <div className="card-head">
            <h2>時間軸の密度</h2>
            <span className="pill">0:00–{formatMMSS(task.duration_ms / 1000)}</span>
          </div>
          <DensityChart
            caption="区間ごとの断片数（棒の高さと数値は同じ）"
            rows={density.map((d) => ({
              label: segmentRange(d.segment),
              value: d.fragments,
              alt: d.fragments === 0,
            }))}
          />
          <div className="table-scroll">
            <table className="table">
              <caption className="sr-only">区間ごとの断片数・人数・平均確信度</caption>
              <thead>
                <tr>
                  <th scope="col">区間</th>
                  <th scope="col">断片</th>
                  <th scope="col">人数</th>
                  <th scope="col">確実／不確か</th>
                  <th scope="col">平均確信度</th>
                  <th scope="col">回収したい意味単位</th>
                </tr>
              </thead>
              <tbody>
                {density.map((d) => (
                  <tr key={d.segment.id}>
                    <td className="mono">{segmentRange(d.segment)}</td>
                    <td>{d.fragments}</td>
                    <td>{d.people}</td>
                    <td>
                      {d.certain} / {d.uncertain}
                    </td>
                    <td>{d.avg_confidence === null ? '—' : round1(d.avg_confidence)}</td>
                    <td className="small">
                      {(d.segment.required_meaning_tags || []).map(meaningTagLabel).join(' / ') || '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="card span4">
          <div className="card-head">
            <h2>確信度の分布</h2>
            <span className="pill">{v1.length}件</span>
          </div>
          <DensityChart
            caption="確信度（0〜100）の度数"
            rows={hist.bins.map((v, i) => ({ label: hist.labels[i], value: v }))}
          />
          <p className="muted small">
            人数の多い断片ほど確信度が高いとは限りません。両方を別々に見てください（FA-FR-010）。
          </p>
        </div>

        <div className="card span6">
          <div className="card-head">
            <h2>空白（再聴の候補）</h2>
            <span className="status">{blanks.length + blankUnits.length}件</span>
          </div>
          <div className="list">
            {blanks.map((s) => (
              <div className="row" key={s.id}>
                <div>
                  <div className="row-title">{segmentRange(s)} · 断片0件</div>
                  <div className="row-sub">{s.id}</div>
                </div>
                <span className="status">区間ごと空白</span>
              </div>
            ))}
            {blankUnits.map((u) => (
              <div className="row" key={`${u.segment_id}-${u.tag}`}>
                <div>
                  <div className="row-title">{meaningTagLabel(u.tag)}</div>
                  <div className="row-sub">{u.segment_id}</div>
                </div>
                <span className="pill">意味単位が未回収</span>
              </div>
            ))}
          </div>
        </div>

        <div className="card span6">
          <div className="card-head">
            <h2>知覚根拠タグの使われ方</h2>
            <span className="pill">FA-FR-004</span>
          </div>
          <div className="table-scroll">
            <table className="table">
              <caption className="sr-only">知覚根拠タグの件数と平均確信度</caption>
              <thead>
                <tr>
                  <th scope="col">タグ</th>
                  <th scope="col">件数</th>
                  <th scope="col">平均確信度</th>
                </tr>
              </thead>
              <tbody>
                {ev.map((e) => (
                  <tr key={e.tag.id}>
                    <td>{e.tag.label_ja}</td>
                    <td>{e.count}</td>
                    <td>{e.avg_confidence === null ? '—' : e.avg_confidence}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="card span12">
          <div className="card-head">
            <h2>教室掲示用の集計（匿名化済み）</h2>
            <span className="pill">{session.min_cell_size}人未満は伏せる</span>
          </div>
          <div className="list">
            {anon.kept.map((k) => (
              <div className="row" key={k.label}>
                <div className="row-title">{k.label}</div>
                <span className="pill">{k.count}人</span>
              </div>
            ))}
            {anon.hasHidden && (
              <div className="row">
                <div>
                  <div className="row-title">その他（{session.min_cell_size}人未満のまとめ）</div>
                  <div className="row-sub">{anon.hiddenLabels.length}種類の断片を合算しています</div>
                </div>
                <span className="pill masked">{anon.other}人</span>
              </div>
            )}
          </div>
          <Notice>1人だけの断片は本人が特定されうるため、掲示では人数帯にまとめます（§12）。</Notice>
        </div>
      </div>
    </>
  )
}

export function TeacherLive({ state, push, say, attempts, selfLocked, blanks, conflicts }) {
  const elapsed = useElapsed(state.predictStartedAt || state.listenStartedAt, true)
  const prog = progress(attempts, selfLocked)
  const phases = session.phases
  const currentPhase = !state.predictDoneAt
    ? 'predict'
    : !state.playCount
      ? 'listen'
      : !state.fragmentsLockedAt
        ? 'input'
        : !state.hypothesisDoneAt
          ? 'hypothesis'
          : !state.replayUnlockedAt
            ? 'group'
            : !state.transcriptReleasedAt
              ? 'decision'
              : 'transcript'

  return (
    <>
      <Head
        e="LIVE · 一斉進行"
        t="入力より先に、全員で聴く。"
        p="個別巻き戻しと文字入力を止め、紙の不完全なメモを守ります。解禁は教師の操作でだけ進みます。"
      />
      <div className="card">
        <div className="flow">
          {phases.map((p) => (
            <div
              className={`flow-step ${p.id === currentPhase ? 'now' : phases.findIndex((x) => x.id === p.id) < phases.findIndex((x) => x.id === currentPhase) ? 'done' : ''}`}
              key={p.id}
            >
              {p.label_ja}
              <span className="small"> {p.minutes}分</span>
            </div>
          ))}
        </div>
        <p className="muted small">授業開始からの経過 {formatMMSS(elapsed)}（開始時刻から算出）</p>
      </div>

      <div className="grid" style={{ marginTop: 16 }}>
        <Metric n={`${prog.done} / ${prog.total}`} l="断片登録の完了" d={`${prog.pct}%`} />
        <Metric n={state.playCount} l="通し再生の回数" d={`上限 ${session.max_plays}回`} />
        <Metric n={blanks.length} l="空白区間" d="再聴候補" />
        <Metric n={conflicts.length} l="対立の争点" d="教師確認" />

        <div className="card span6">
          <div className="card-head">
            <h2>区間再聴の解禁</h2>
            <span className={state.replayUnlockedAt ? 'status ok' : 'status'}>
              {state.replayUnlockedAt ? '解禁済み' : '未解禁'}
            </span>
          </div>
          <p className="muted small">
            解禁するまで、生徒は班パケットの採用・修正・棄却・保留を押せません（§9 画面要件4）。
          </p>
          <button
            type="button"
            className="primary"
            disabled={!!state.replayUnlockedAt}
            onClick={() => {
              push('teacher_replay_unlocked', {})
              say('争点区間の再聴を解禁しました')
            }}
          >
            <Unlock size={16} aria-hidden="true" /> 区間再聴を解禁
          </button>
        </div>

        <div className="card span6">
          <div className="card-head">
            <h2>原文の解禁</h2>
            <span className={state.transcriptReleasedAt ? 'status ok' : 'status'}>
              {state.transcriptReleasedAt ? '解禁済み' : '非表示'}
            </span>
          </div>
          <p className="muted small">
            原文は解禁まで生徒側で非表示です（FA-FR-014）。解禁後は音声区間と同期して表示されます。
          </p>
          <button
            type="button"
            className="primary"
            disabled={!!state.transcriptReleasedAt || !state.replayUnlockedAt}
            onClick={() => {
              push('teacher_transcript_released', {})
              say('原文を解禁しました。多数派を正答として表示しません。')
            }}
          >
            {state.transcriptReleasedAt ? <CheckCircle2 size={16} aria-hidden="true" /> : <Lock size={16} aria-hidden="true" />}
            原文を解禁する
          </button>
          {!state.replayUnlockedAt && <p className="muted small">先に区間再聴を解禁してください。</p>}
        </div>
      </div>
    </>
  )
}

export function TeacherConflict({ conflicts, clusters, decisions }) {
  const tally = verdictTally(decisions)
  return (
    <>
      <Head
        e="TOP CONFLICTS"
        t="多数派の誤聴も、消さない。"
        p="原文解禁前の争点を、正解色なしで表示します。人数と平均確信度は別々の欄に出します。"
      />
      <div className="grid">
        <Metric n={tally.adopt} l="採用" d="班の判断" />
        <Metric n={tally.revise} l="修正" d="班の判断" />
        <Metric n={tally.reject} l="棄却" d="班の判断" />
        <Metric n={tally.hold} l="保留" d="班の判断" />
      </div>
      {conflicts.map((cf) => (
        <div className="card" key={cf.id}>
          <div className="card-head">
            <h2>争点 {cf.id}</h2>
            <span className="pill">{cf.segment_id} · 合計 {cf.people_total}人</span>
          </div>
          <div className="table-scroll">
            <table className="table">
              <caption className="sr-only">対立する断片の人数と平均確信度</caption>
              <thead>
                <tr>
                  <th scope="col">断片</th>
                  <th scope="col">出現人数</th>
                  <th scope="col">人数帯</th>
                  <th scope="col">平均確信度</th>
                  <th scope="col">確実／不確か</th>
                  <th scope="col">班の判断</th>
                </tr>
              </thead>
              <tbody>
                {cf.sides.map((side) => {
                  const ds = decisions.filter((d) => d.cluster_id === side.id)
                  return (
                    <tr key={side.id}>
                      <td>{side.label}</td>
                      <td>{side.people_count}人</td>
                      <td>{side.people_band}</td>
                      <td>{round1(side.avg_confidence)}</td>
                      <td>
                        {side.certain_count} / {side.uncertain_count}
                      </td>
                      <td className="small">
                        {ds.length === 0
                          ? '—'
                          : ['adopt', 'revise', 'reject', 'hold']
                              .map((v) => `${verdictById[v].label_ja}${ds.filter((d) => d.verdict === v).length}`)
                              .join(' ')}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
          <Notice tone="warn">
            <AlertTriangle size={14} aria-hidden="true" /> 人数の多い側を正答として扱わないでください。
            判断は原音の根拠区間だけを見て行います。
          </Notice>
        </div>
      ))}
      <div className="card">
        <div className="card-head">
          <h2>棄却・保留の理由コード</h2>
          <span className="pill">{decisions.length}件</span>
        </div>
        <div className="list">
          {reasonCodes.map((rc) => (
            <div className="row" key={rc.id}>
              <div>
                <div className="row-title">{rc.label_ja}</div>
                <div className="row-sub mono">{rc.id}</div>
              </div>
              <span className="pill">{decisions.filter((d) => d.reason_code === rc.id).length}件</span>
            </div>
          ))}
        </div>
      </div>
    </>
  )
}

export function TeacherGroups({ groups, packets, clusters, blanks, studentById }) {
  const audit = useMemo(() => allocationAudit(packets, clusters), [packets, clusters])
  return (
    <>
      <Head
        e={`REDISTRIBUTION · SEED ${session.allocation_seed}`}
        t="同じ断片だけの班を作らない。"
        p="対立・少数・空白を各班へ分散させます。seed が同じなら何度組んでも同じ班・同じ配布になります（FA-FR-009）。"
      />
      <div className="grid">
        <Metric n={groups.length} l="班" d={`1班 ${session.group_size}人`} />
        <Metric n={`${audit.clusters_delivered} / ${audit.clusters_total}`} l="配布されたクラスタ" d="どの班にも届かない断片を作らない" />
        <Metric n={audit.max_per_cluster} l="同一断片の最大配布班数" d={`最小 ${audit.min_per_cluster}班`} />
        <Metric n={Math.min(...audit.conflicts_per_packet)} l="各班が持つ対立断片の最小数" d="0なら偏っている" />
      </div>
      <div className="card">
        <div className="card-head">
          <h2>班と配布内容</h2>
          <span className="pill">生徒名は表示しません</span>
        </div>
        <div className="table-scroll">
          <table className="table">
            <caption className="sr-only">班ごとの構成と配布クラスタ</caption>
            <thead>
              <tr>
                <th scope="col">班</th>
                <th scope="col">人数</th>
                <th scope="col">担当の空白区間</th>
                <th scope="col">配布クラスタ（再配分は★）</th>
              </tr>
            </thead>
            <tbody>
              {packets.map((p) => (
                <tr key={p.id}>
                  <th scope="row">{p.group_id}</th>
                  <td>{p.member_ids.length}</td>
                  <td className="mono">{p.blank_segment_id || '—'}</td>
                  <td className="small">
                    {p.items
                      .map((i) => `${i.source === 'redistributed' ? '★' : ''}${i.cluster.label}`)
                      .join(' / ')}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <Notice>
          「★」は自班に無かった断片の再配分です。班の中で同じ断片だけを見て終わらないよう、
          対立ペア・少数断片・一致断片・空白区間を必ず1件ずつ足しています。
        </Notice>
      </div>
      <div className="card">
        <div className="card-head">
          <h2>班編成の根拠（保有クラスタの分散）</h2>
          <span className="pill">
            <Users size={14} aria-hidden="true" /> {groups.length}班
          </span>
        </div>
        <div className="list">
          {groups.map((g) => (
            <div className="row" key={g.id}>
              <div>
                <div className="row-title">{g.id}</div>
                <div className="row-sub small">
                  班内で持ち寄れるクラスタ {g.coverage.length}種 ·{' '}
                  {g.member_ids.map((id) => studentById[id]?.display_code || id).join(' / ')}
                </div>
              </div>
              <span className="pill">{g.member_ids.length}人</span>
            </div>
          ))}
        </div>
      </div>
    </>
  )
}

export function TeacherQueue({ clusters, state, push, say }) {
  const pending = clusters.filter((c) => c.confirmation_status !== 'teacher_confirmed')
  return (
    <>
      <Head
        e="REVIEW QUEUE"
        t="辞書で寄らなかった断片を、人が見る。"
        p="MVPではAIを使いません（§13）。正規化辞書で統合できなかった断片だけを教師が確認します。"
      />
      <div className="card">
        <div className="card-head">
          <h2>未統合の断片</h2>
          <span className="pill">{pending.length}件</span>
        </div>
        {pending.length === 0 ? (
          <p className="empty">未統合の断片はありません。</p>
        ) : (
          <div className="list">
            {pending.map((c) => {
              const status = state.reviewedClusters[c.id]
              return (
                <div className="row" key={c.id}>
                  <div>
                    <div className="row-title">{c.label}</div>
                    <div className="row-sub">
                      {c.segment_id} · {c.people_count}人 · 平均確信度 {round1(c.avg_confidence)}
                    </div>
                  </div>
                  <span className="btn-row">
                    {status ? (
                      <span className="status ok">{status === 'kept' ? '独立のまま' : '要辞書追加'}</span>
                    ) : (
                      <>
                        <button
                          type="button"
                          className="ghost"
                          onClick={() => {
                            push('cluster_reviewed', { cluster_id: c.id, status: 'kept' })
                            say('独立した断片として残しました。')
                          }}
                        >
                          独立のまま残す
                        </button>
                        <button
                          type="button"
                          className="ghost"
                          onClick={() => {
                            push('cluster_reviewed', { cluster_id: c.id, status: 'needs_rule' })
                            say('normalization_rules.json への追記候補にしました。')
                          }}
                        >
                          辞書に追加する候補
                        </button>
                      </>
                    )}
                  </span>
                </div>
              )
            })}
          </div>
        )}
      </div>

      <div className="card">
        <div className="card-head">
          <h2>AI候補（参考・MVPでは無効）</h2>
          <span className="status">自動統合しません</span>
        </div>
        <Notice>
          §7 により、確信度0.80未満または候補が近接する場合は保留します。AI出力は
          <code className="mono"> candidate_cluster_ids / relation / confidence / evidence_span / abstain </code>
          だけで、原文推定も採点もしません。
        </Notice>
        <div className="list">
          {aiProposals.map((p) => (
            <div className="row" key={p.id}>
              <div>
                <div className="row-title">{p.evidence_span}</div>
                <div className="row-sub">
                  {p.abstain ? 'abstain（候補なし）' : p.candidates_json.map((c) => `${c.cluster_id}:${c.relation}`).join(' / ')} ·{' '}
                  {p.note_ja}
                </div>
              </div>
              <span className={p.confidence >= 0.8 ? 'pill warnpill' : 'pill'}>confidence {p.confidence.toFixed(2)}</span>
            </div>
          ))}
        </div>
      </div>
    </>
  )
}

export function TeacherTransfer({ state }) {
  const mine = Object.values(state.transferResults)
  const all = [
    ...transferAttempts,
    ...mine.map((m) => ({ ...m, student_id: 'self' })),
  ]
  const summary = transferSummary(all)
  const tags = misconversionTally(reintegrationLogs, misconversionTags)
  return (
    <>
      <Head
        e="DELAYED TRANSFER"
        t="集合の成果ではなく、個人の支援なし成績を見る。"
        p="§15。3〜7日後は同一特徴の別文、14〜28日後は未知話者・別話題・別速度。保留は未実施であって失敗ではありません。"
      />
      <div className="grid">
        <Metric n={summary.unsupported_success} l="支援なし成功" d={`母数 ${summary.total}`} />
        <Metric n={summary.supported_success} l="支援あり成功" d="別系列で集計" />
        <Metric n={summary.relapse} l="再発" d="誤変換タグ付き" />
        <Metric n={summary.pending + summary.carried_over} l="保留・繰越" d={`繰越 ${summary.carried_over}`} />
      </div>
      <div className="card">
        <div className="card-head">
          <h2>遅延音声</h2>
          <span className="pill">{transferAudios.length}本</span>
        </div>
        <div className="list">
          {transferAudios.map((ta) => {
            const rows = all.filter((a) => a.transfer_audio_id === ta.id)
            const s = transferSummary(rows)
            return (
              <div className="row" key={ta.id}>
                <div>
                  <div className="row-title">
                    {ta.offset_days}日後 · {ta.speaker_id}
                  </div>
                  <div className="row-sub">
                    対象特徴 {ta.target_feature_tags.join(' / ')} · {ta.note_ja}
                  </div>
                </div>
                <span className="pill">
                  {Object.entries(RESULT_LABELS)
                    .map(([k, label]) => `${label}${s[k]}`)
                    .join(' / ')}
                </span>
              </div>
            )
          })}
        </div>
      </div>
      <div className="card">
        <div className="card-head">
          <h2>誤変換タグの分布（再統合ログ）</h2>
          <span className="pill">{reintegrationLogs.length}件</span>
        </div>
        <DensityChart caption="誤変換タグ別の件数" rows={tags.map((t) => ({ label: t.tag.label_ja, value: t.count }))} />
      </div>
    </>
  )
}
