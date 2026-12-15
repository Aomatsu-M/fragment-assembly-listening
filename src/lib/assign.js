// FA-FR-009: 班編成は4人を基本とし、同じ断片だけに偏らず、空白・対立・少数断片を分散する。
// この案の中核。乱数は使わず allocation_seed から決定論的に組む（§10「固定seedで再現可能な配布」）。
import { conflictGroups } from './cluster'

function lcg(seed) {
  let s = (seed >>> 0) || 1
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0
    return s / 4294967296
  }
}

/** seed から決まる並び替え。同じ seed なら何度実行しても同じ順。 */
export function seededOrder(items, seed) {
  const rand = lcg(seed)
  return items
    .map((item, i) => ({ item, k: rand(), i }))
    .sort((a, b) => a.k - b.k || a.i - b.i)
    .map((x) => x.item)
}

const gid = (i) => `G${String(i + 1).padStart(2, '0')}`

/**
 * 断片の保有状況を見て班を編成する。
 * 1) 対立・少数クラスタの保有者を各班へ1人ずつ配る（同じ断片だけの班を作らない）
 * 2) 残りは「その班に無いクラスタを最も多く持ち込む人」から順に入れる
 *
 * @param {object[]} students        40人（本人を含む）
 * @param {Map<string,Set<string>>} coverageByStudent student_id → 保有クラスタIDの集合
 * @param {object[]} clusters
 * @param {object} opts { size, count, seed }
 */
export function buildGroups(students, coverageByStudent, clusters, { size = 4, count, seed = 1 }) {
  const groupCount = count || Math.ceil(students.length / size)
  const groups = Array.from({ length: groupCount }, (_, i) => ({
    id: gid(i),
    member_ids: [],
    coverage: new Set(),
  }))
  const placed = new Set()
  const cov = (id) => coverageByStudent.get(id) || new Set()

  const priority = clusters
    .filter((c) => c.relation_type === 'conflict' || c.relation_type === 'minority')
    .sort((a, b) => a.id.localeCompare(b.id))

  let cursor = 0
  for (const cluster of priority) {
    const holders = seededOrder(
      students.filter((s) => !placed.has(s.id) && cov(s.id).has(cluster.id)),
      seed + cluster.id.length,
    )
    for (const holder of holders) {
      // 空いている班を順番に使う。1つの班に同じクラスタの保有者を重ねない。
      let target = null
      for (let k = 0; k < groupCount; k += 1) {
        const g = groups[(cursor + k) % groupCount]
        if (g.member_ids.length >= size) continue
        if (g.coverage.has(cluster.id)) continue
        target = g
        cursor = (cursor + k + 1) % groupCount
        break
      }
      if (!target) break
      target.member_ids.push(holder.id)
      cov(holder.id).forEach((c) => target.coverage.add(c))
      placed.add(holder.id)
    }
  }

  for (const s of seededOrder(students.filter((x) => !placed.has(x.id)), seed + 7)) {
    const open = groups.filter((g) => g.member_ids.length < size)
    const scored = open.map((g) => ({
      g,
      gain: [...cov(s.id)].filter((c) => !g.coverage.has(c)).length,
    }))
    scored.sort(
      (a, b) => b.gain - a.gain || a.g.member_ids.length - b.g.member_ids.length || a.g.id.localeCompare(b.g.id),
    )
    const target = scored[0].g
    target.member_ids.push(s.id)
    cov(s.id).forEach((c) => target.coverage.add(c))
    placed.add(s.id)
  }

  return groups.map((g) => ({
    ...g,
    member_ids: [...g.member_ids].sort(),
    coverage: [...g.coverage].sort(),
  }))
}

/**
 * 班パケットを組む。班が自分たちで持っている断片に加えて、
 * 対立ペア・少数断片・空白区間を「再配分」として必ず1件ずつ載せる（FA-FR-009）。
 * 生徒名は載せない。人数帯と平均確信度だけを持たせる（FA-FR-010 / FA-FR-011）。
 */
export function buildPackets(groups, clusters, blanks, { seed = 1, attemptIdOf }) {
  const conflicts = conflictGroups(clusters)
  const minority = clusters
    .filter((c) => c.relation_type === 'minority' || c.people_count <= 4)
    .sort((a, b) => a.people_count - b.people_count || a.id.localeCompare(b.id))
  const shared = clusters
    .filter((c) => c.relation_type === 'agreement')
    .sort((a, b) => b.people_count - a.people_count || a.id.localeCompare(b.id))
  const pick = (arr, i) => (arr.length ? arr[i % arr.length] : null)

  return groups.map((g, i) => {
    const attemptIds = new Set(g.member_ids.map((id) => attemptIdOf(id)))
    const items = new Map()
    const put = (cluster, source) => {
      if (!cluster) return
      if (items.has(cluster.id)) {
        if (source === 'own') items.get(cluster.id).source = 'own'
        return
      }
      items.set(cluster.id, { cluster, source })
    }

    clusters
      .filter((c) => c.members.some((m) => attemptIds.has(m.attempt_id)))
      .forEach((c) => put(c, 'own'))

    const pair = pick(conflicts, seed + i)
    if (pair) pair.sides.forEach((side) => put(side, 'redistributed'))
    put(pick(minority, seed + i * 3), 'redistributed')
    put(pick(shared, seed + i * 5), 'redistributed')

    const blank = pick(blanks, seed + i)
    return {
      id: `FA-GP-${String(i + 1).padStart(2, '0')}`,
      group_id: g.id,
      member_ids: g.member_ids,
      allocation_seed: seed,
      conflict_group_id: pair ? pair.id : null,
      blank_segment_id: blank ? blank.id : null,
      items: [...items.values()].sort(
        (a, b) =>
          a.cluster.segment_id.localeCompare(b.cluster.segment_id) ||
          b.cluster.people_count - a.cluster.people_count,
      ),
    }
  })
}

/** 分散できているかの点検（教師用）。同じ断片だけに偏っていないかを数値で見せる。 */
export function allocationAudit(packets, clusters) {
  const counts = new Map(clusters.map((c) => [c.id, 0]))
  for (const p of packets) for (const it of p.items) counts.set(it.cluster.id, (counts.get(it.cluster.id) || 0) + 1)
  const values = [...counts.values()]
  return {
    clusters_total: clusters.length,
    clusters_delivered: values.filter((v) => v > 0).length,
    min_per_cluster: values.length ? Math.min(...values) : 0,
    max_per_cluster: values.length ? Math.max(...values) : 0,
    conflicts_per_packet: packets.map((p) => p.items.filter((i) => i.cluster.relation_type === 'conflict').length),
    minority_per_packet: packets.map((p) => p.items.filter((i) => i.cluster.relation_type === 'minority').length),
    redistributed_per_packet: packets.map((p) => p.items.filter((i) => i.source === 'redistributed').length),
  }
}
