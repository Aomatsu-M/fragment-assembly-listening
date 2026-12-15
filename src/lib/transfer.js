// C8 / FA-FR-016: 3日〜4週間後に、同一知覚課題を含む未知話者・未知文脈の音声を支援なしで提示する。
// due_date の生成・一覧・結果入力（支援なし成功／支援あり成功／再発／保留）・欠席繰越まで扱う。

const DAY = 24 * 60 * 60 * 1000

export const addDays = (isoDate, days) => {
  const d = new Date(`${isoDate}T00:00:00+09:00`)
  return new Date(d.getTime() + days * DAY).toISOString().slice(0, 10)
}

/**
 * 遅延課題の一覧を作る。
 * @param {object} session 授業回（date と transfer_offsets_days を持つ）
 * @param {object[]} transferAudios 遅延音声
 * @param {object} recorded localStorage に記録済みの結果 { [transfer_audio_id]: {...} }
 * @param {string} today YYYY-MM-DD
 */
export function buildTransferQueue(session, transferAudios, recorded, today) {
  return transferAudios
    .map((ta) => {
      const due = addDays(session.date, ta.offset_days)
      const rec = recorded[ta.id] || null
      const overdue = !rec && due < today
      return {
        transfer_audio: ta,
        due_date: due,
        offset_days: ta.offset_days,
        opens_at: addDays(session.date, ta.offset_days),
        result: rec ? rec.result : overdue ? 'carried_over' : 'pending',
        recorded: rec,
        overdue,
        // FA-AC-007: 期日前は過去断片・原文・検索を出さない
        content_visible: today >= due,
        carried_over_to: overdue ? addDays(due, 7) : null,
      }
    })
    .sort((a, b) => a.due_date.localeCompare(b.due_date))
}

export const todayIso = () => new Date().toISOString().slice(0, 10)
