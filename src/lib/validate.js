// §8 バリデーション：1件80字以内、最大4件（確実3・不確か1）、空文字と全文貼付けの禁止。
// FA-FR-003 の必須項目（本文・区間ID・確実／不確か・確信度・知覚根拠タグ）を全部そろえる。

export const FRAGMENT_FIELDS = ['text', 'segment_id', 'certainty_type', 'confidence', 'evidence_tags']

export function validateFragment(draft, limits) {
  const errors = {}
  const text = (draft.text || '').trim()
  if (!text) errors.text = '断片本文を入れてください。'
  else if (text.length > limits.max_chars) errors.text = `${limits.max_chars}字以内にしてください（現在 ${text.length}字）。`
  else if (text.split(/\s+/).length > 16) errors.text = '文の丸写しになっています。意味のかたまりまで圧縮してください。'

  if (!draft.segment_id) errors.segment_id = '区間を選んでください。'
  if (!draft.certainty_type) errors.certainty_type = '確実／不確かを選んでください。'
  if (draft.confidence === null || draft.confidence === undefined || Number.isNaN(draft.confidence)) {
    errors.confidence = '確信度（0〜100）を入れてください。'
  } else if (draft.confidence < 0 || draft.confidence > 100) {
    errors.confidence = '確信度は0〜100です。'
  }
  if (!draft.evidence_tags || draft.evidence_tags.length === 0) {
    errors.evidence_tags = '知覚根拠タグを1つ以上選んでください。'
  }
  return errors
}

export const hasErrors = (errors) => Object.keys(errors).length > 0

/** 追加できるかを型ごとに判定する（§4 転記禁止ルール）。 */
export function capacity(fragments, limits) {
  const certain = fragments.filter((f) => f.certainty_type === 'certain').length
  const uncertain = fragments.filter((f) => f.certainty_type === 'uncertain').length
  return {
    certain,
    uncertain,
    total: fragments.length,
    canAddCertain: certain < limits.max_certain && fragments.length < limits.max_total,
    canAddUncertain: uncertain < limits.max_uncertain && fragments.length < limits.max_total,
    full: fragments.length >= limits.max_total,
  }
}

export function validateVerdict(draft, verdictDef) {
  const errors = {}
  if (!draft.verdict) errors.verdict = '採用・修正・棄却・保留のどれかを選んでください。'
  if (verdictDef?.requires_evidence_segment && !draft.evidence_segment_id) {
    errors.evidence_segment_id = '根拠にした区間を選んでください。'
  }
  if (verdictDef?.requires_revised_text && !(draft.revised_text || '').trim()) {
    errors.revised_text = 'どう直すのかを書いてください。'
  }
  if (verdictDef?.requires_reason && !draft.reason_code) {
    errors.reason_code = '棄却の理由コードを選んでください。'
  }
  if (draft.verdict === 'hold' && !draft.reason_code) {
    errors.reason_code = '保留の理由コードを選んでください。'
  }
  return errors
}
