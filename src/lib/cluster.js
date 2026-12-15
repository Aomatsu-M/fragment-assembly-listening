// FA-FR-006 / FA-FR-007: 区間 × 正規化後の完全一致で決定論的にクラスタを作る。
// 多数決も類似度推定もしない。辞書で統合できなかった断片は needs_review として教師へ回す（§13）。
import { normalizeFragmentText } from './normalize'

/** FA-FR-011: 出所は人数帯だけを見せる。 */
export function peopleBand(n) {
  if (n <= 0) return '0人'
  if (n === 1) return '1人'
  if (n <= 4) return '2〜4人'
  return '5人以上'
}

export const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0)
export const round1 = (x) => Math.round(x * 10) / 10

/**
 * 集計対象の断片を選ぶ。
 * 版管理（FA-FR-005）のため、上書きは行わず「後の版に置き換えられた記録」を除くだけにする。
 * clustering は 15〜19分の集計時点、つまり version 1 の記録だけで行う。
 */
export function fragmentsForClustering(fragments) {
  return fragments.filter((f) => f.version === 1)
}

/** 断片を最新版に畳む（原記録は捨てない。表示用の派生にすぎない）。 */
export function latestVersions(fragments) {
  const superseded = new Set(fragments.map((f) => f.supersedes_fragment_id).filter(Boolean))
  return fragments.filter((f) => !superseded.has(f.id))
}

/**
 * @param {object[]} fragments 断片（本人の実データを含む）
 * @param {object} opts { rules, defs, minCell }
 * @returns {object[]} クラスタ（member_count 降順・id 昇順）
 */
export function buildClusters(fragments, { rules, defs }) {
  const defByKey = new Map()
  for (const d of defs) defByKey.set(`${d.segment_id}::${d.normalized_text}`, d)

  const buckets = new Map()
  for (const f of fragmentsForClustering(fragments)) {
    const { normalized, applied } = normalizeFragmentText(f.text, rules)
    const key = `${f.segment_id}::${normalized}`
    if (!buckets.has(key)) {
      buckets.set(key, { key, segment_id: f.segment_id, normalized_text: normalized, members: [], rules_applied: new Set() })
    }
    const b = buckets.get(key)
    b.members.push(f)
    applied.forEach((r) => b.rules_applied.add(r))
  }

  const clusters = [...buckets.values()].map((b) => {
    const def = defByKey.get(b.key)
    const people = new Set(b.members.map((m) => m.attempt_id)).size
    const certain = b.members.filter((m) => m.certainty_type === 'certain')
    const uncertain = b.members.filter((m) => m.certainty_type === 'uncertain')
    return {
      id: def ? def.id : `FA-CLX-${b.segment_id.slice(-3)}-${hash(b.normalized_text)}`,
      segment_id: b.segment_id,
      normalized_text: b.normalized_text,
      label: def ? def.label : b.normalized_text,
      relation_type: def ? def.relation_type : 'unmatched',
      conflict_group: def ? def.conflict_group : null,
      teacher_meaning_tag: def ? def.teacher_meaning_tag : null,
      matches_source: def ? def.matches_source : null,
      confirmation_status: def ? def.confirmation_status : 'needs_review',
      rules_applied: [...b.rules_applied].sort(),
      members: b.members,
      member_ids: b.members.map((m) => m.id),
      member_count: b.members.length,
      // FA-FR-010: 出現人数と平均確信度は別の指標として保持する。連結して1つの文言にしない。
      people_count: people,
      people_band: peopleBand(people),
      certain_count: certain.length,
      uncertain_count: uncertain.length,
      avg_confidence: round1(mean(b.members.map((m) => m.confidence))),
      avg_confidence_certain: certain.length ? round1(mean(certain.map((m) => m.confidence))) : null,
      surface_variants: [...new Set(b.members.map((m) => m.text))].slice(0, 6),
    }
  })

  clusters.sort((a, b) => b.people_count - a.people_count || a.id.localeCompare(b.id))
  return clusters
}

function hash(s) {
  let h = 0
  for (let i = 0; i < s.length; i += 1) h = (h * 31 + s.charCodeAt(i)) % 99991
  return String(h).padStart(5, '0')
}

/** 断片が1件も届かなかった区間（§9-7 の「空白区間」）。 */
export function blankSegments(segments, clusters) {
  const covered = new Set(clusters.map((c) => c.segment_id))
  return segments.filter((s) => !covered.has(s.id))
}

/** 教師が回収したい意味単位のうち、どのクラスタも対応していないもの。 */
export function blankMeaningUnits(segments, clusters) {
  const covered = new Set(clusters.map((c) => c.teacher_meaning_tag).filter(Boolean))
  const out = []
  for (const s of segments) {
    for (const tag of s.required_meaning_tags || []) {
      if (!covered.has(tag)) out.push({ segment_id: s.id, tag })
    }
  }
  return out
}

/** 対立（同じ区間で両立しない断片）の一覧。多い方を正解として扱わない（FA-FR-010）。 */
export function conflictGroups(clusters) {
  const map = new Map()
  for (const c of clusters) {
    if (!c.conflict_group) continue
    if (!map.has(c.conflict_group)) map.set(c.conflict_group, [])
    map.get(c.conflict_group).push(c)
  }
  return [...map.entries()]
    .map(([id, sides]) => ({
      id,
      segment_id: sides[0].segment_id,
      sides: [...sides].sort((a, b) => b.people_count - a.people_count),
      people_total: sides.reduce((a, s) => a + s.people_count, 0),
      spread: Math.abs((sides[0]?.people_count || 0) - (sides[1]?.people_count || 0)),
    }))
    .sort((a, b) => b.people_total - a.people_total || a.id.localeCompare(b.id))
}

/** 未統合断片（辞書で既知クラスタに寄らなかったもの）。MVPでは教師が手で確認する（§13）。 */
export function unmatchedClusters(clusters) {
  return clusters.filter((c) => c.confirmation_status !== 'teacher_confirmed')
}

/** 時間軸の密度。区間ごとの断片数と人数を返す（ハードコードした配列は使わない）。 */
export function timelineDensity(segments, fragments) {
  const list = fragmentsForClustering(fragments)
  return segments.map((s) => {
    const inSeg = list.filter((f) => f.segment_id === s.id)
    return {
      segment: s,
      fragments: inSeg.length,
      people: new Set(inSeg.map((f) => f.attempt_id)).size,
      certain: inSeg.filter((f) => f.certainty_type === 'certain').length,
      uncertain: inSeg.filter((f) => f.certainty_type === 'uncertain').length,
      avg_confidence: inSeg.length ? round1(mean(inSeg.map((f) => f.confidence))) : null,
    }
  })
}
