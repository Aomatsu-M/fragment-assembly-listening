// C7: ダッシュボードの数値はすべて「モック39人＋本人」の実データ集計から出す。
// §12: 1人だけのセルは人数帯に丸め、5人未満のセルは「その他」に寄せる。
import { mean, round1, peopleBand } from './cluster'

export { mean, round1, peopleBand }

/** 5人未満のセルを秘匿する（§12・C7）。 */
export function anonymizeCounts(entries, minCell = 5) {
  const kept = entries.filter((e) => e.count >= minCell)
  const hidden = entries.filter((e) => e.count < minCell)
  const other = hidden.reduce((a, e) => a + e.count, 0)
  return {
    kept,
    hiddenLabels: hidden.map((e) => e.label),
    other,
    hasHidden: hidden.length > 0,
  }
}

export function countBy(list, keyFn) {
  const m = new Map()
  for (const x of list) {
    const k = keyFn(x)
    if (k === null || k === undefined) continue
    m.set(k, (m.get(k) || 0) + 1)
  }
  return m
}

export function verdictTally(decisions) {
  const m = countBy(decisions, (d) => d.verdict)
  return { adopt: m.get('adopt') || 0, revise: m.get('revise') || 0, reject: m.get('reject') || 0, hold: m.get('hold') || 0 }
}

/** クラスタ別の班判断（正解表示はしない。採用が多いことは正しさを意味しない）。 */
export function decisionsByCluster(decisions) {
  const m = new Map()
  for (const d of decisions) {
    if (!m.has(d.cluster_id)) m.set(d.cluster_id, [])
    m.get(d.cluster_id).push(d)
  }
  return m
}

export function misconversionTally(logs, tags) {
  return tags.map((t) => ({
    tag: t,
    count: logs.filter((l) => l.misperception_tag === t.id).length,
  }))
}

export function evidenceTally(fragments, tags) {
  return tags.map((t) => {
    const hits = fragments.filter((f) => (f.evidence_tags || []).includes(t.id))
    return {
      tag: t,
      count: hits.length,
      avg_confidence: hits.length ? round1(mean(hits.map((f) => f.confidence))) : null,
    }
  })
}

/** 確信度の分布（0〜100 を 5 階級に）。 */
export function confidenceHistogram(fragments) {
  const bins = [0, 0, 0, 0, 0]
  for (const f of fragments) bins[Math.min(4, Math.floor(f.confidence / 20))] += 1
  return { bins, labels: ['0-19', '20-39', '40-59', '60-79', '80-100'] }
}

export function transferSummary(attempts) {
  const by = (r) => attempts.filter((a) => a.result === r).length
  return {
    total: attempts.length,
    unsupported_success: by('unsupported_success'),
    supported_success: by('supported_success'),
    relapse: by('relapse'),
    pending: by('pending'),
    carried_over: by('carried_over'),
  }
}

export const RESULT_LABELS = {
  unsupported_success: '支援なし成功',
  supported_success: '支援あり成功',
  relapse: '再発',
  pending: '保留（未実施）',
  carried_over: '欠席繰越',
}

/** 進行率（何人が断片登録を終えたか）。 */
export function progress(attempts, selfLocked) {
  const done = attempts.filter((a) => a.locked_at).length + (selfLocked ? 1 : 0)
  const total = attempts.length + 1
  return { done, total, pct: Math.round((done / total) * 100) }
}
