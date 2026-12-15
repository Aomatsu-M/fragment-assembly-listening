// FA-FR-007: 教師登録済みの正規化辞書で、大文字小文字、句読点、既知の表記揺れを統合する。
// 辞書は 教材データ等/12/normalization_rules.json が正本。ここに語を書き足さない。

const PUNCT = /[.,!?;:"'`’“”「」『』()（）\-—–…。、・/\\]/g

/** pipeline 規則（NR-01〜04）に相当する共通前処理。 */
export function baseNormalize(text) {
  return String(text ?? '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(PUNCT, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

const ASCII_ONLY = /^[a-z0-9 ]+$/

function compileRules(rules) {
  const out = []
  for (const rule of rules) {
    if (rule.kind === 'pipeline') continue
    for (const surface of rule.surface_forms || []) {
      const form = baseNormalize(surface)
      if (!form || form === rule.canonical) continue
      out.push({
        form,
        canonical: rule.canonical,
        rule_id: rule.id,
        re: ASCII_ONLY.test(form)
          ? new RegExp(`(?<![a-z0-9])${form.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![a-z0-9])`, 'g')
          : null,
      })
    }
  }
  // 長い表記から順に当てる（"platform 14" を "platform 4" より先に処理する）
  out.sort((a, b) => b.form.length - a.form.length)
  return out
}

const cache = new WeakMap()
function compiled(rules) {
  if (!cache.has(rules)) cache.set(rules, compileRules(rules))
  return cache.get(rules)
}

/**
 * 断片本文を正規化する。決定論的で、同じ入力からは常に同じ結果を返す（FA-FR-006）。
 * @returns {{ normalized: string, applied: string[] }} applied は適用した rule_id
 */
export function normalizeFragmentText(text, rules) {
  let s = baseNormalize(text)
  const applied = []
  for (const r of compiled(rules)) {
    if (r.re) {
      const next = s.replace(r.re, r.canonical)
      if (next !== s) {
        s = next
        applied.push(r.rule_id)
      }
    } else if (s.includes(r.form)) {
      s = s.split(r.form).join(r.canonical)
      applied.push(r.rule_id)
    }
  }
  return { normalized: s.replace(/\s+/g, ' ').trim(), applied }
}
