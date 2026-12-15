import { useId } from 'react'
import { round1 } from '../lib/aggregate'

export function Head({ e, t, p }) {
  return (
    <div className="hero">
      <div>
        <div className="eyebrow">{e}</div>
        <h1>{t}</h1>
        {p && <p>{p}</p>}
      </div>
    </div>
  )
}

export function Metric({ n, l, d, span = 3 }) {
  return (
    <div className={`card span${span} metric`}>
      <div className="label">{l}</div>
      <div className="value">{n}</div>
      {d && <div className="delta">{d}</div>}
    </div>
  )
}

export function Notice({ children, tone = 'info' }) {
  return (
    <p className={`notice${tone === 'warn' ? ' notice-warn' : ''}`} role={tone === 'warn' ? 'alert' : undefined}>
      {children}
    </p>
  )
}

export function LockedBanner({ children }) {
  return (
    <div className="locked-banner" role="status">
      {children}
    </div>
  )
}

/** 単一選択。初期選択なし（C1）。色以外に「選択中」の文字を出す（C9）。 */
export function ChoiceGroup({ label, options, value, onChange, describe, columns = 2, error, disabled }) {
  const labelId = useId()
  return (
    <div className="field">
      <span className="field-label" id={labelId}>
        {label}
      </span>
      <div className="option-grid" role="radiogroup" aria-labelledby={labelId} style={{ '--cols': columns }}>
        {options.map((o) => {
          const selected = value === o.id
          return (
            <button
              type="button"
              key={o.id}
              role="radio"
              aria-checked={selected}
              disabled={disabled}
              className={`option${selected ? ' selected' : ''}`}
              onClick={() => onChange(o.id)}
            >
              <b>{o.label_ja}</b>
              {describe && o[describe] && <span className="option-sub">{o[describe]}</span>}
              {selected && <span className="sr-only">選択中</span>}
            </button>
          )
        })}
      </div>
      {error && <p className="notice notice-warn" role="alert">{error}</p>}
    </div>
  )
}

/** 複数選択。初期選択なし（C1）。 */
export function MultiChoice({ label, options, values, onToggle, max, columns = 3, describe, error, disabled }) {
  const labelId = useId()
  return (
    <div className="field">
      <span className="field-label" id={labelId}>
        {label}
        {max ? <span className="muted"> （最大{max}件）</span> : null}
      </span>
      <div className="option-grid" role="group" aria-labelledby={labelId} style={{ '--cols': columns }}>
        {options.map((o) => {
          const selected = values.includes(o.id)
          const full = !!max && values.length >= max && !selected
          return (
            <button
              type="button"
              key={o.id}
              aria-pressed={selected}
              disabled={disabled || full}
              className={`option${selected ? ' selected' : ''}`}
              onClick={() => onToggle(o.id)}
            >
              <b>{o.label_ja}</b>
              {describe && o[describe] && <span className="option-sub">{o[describe]}</span>}
              {selected && <span className="sr-only">選択中</span>}
            </button>
          )
        })}
      </div>
      {error && <p className="notice notice-warn" role="alert">{error}</p>}
    </div>
  )
}

/** 確信度 0〜100（§8.2 の型に合わせる）。値は必ず数値でも表示する（C9）。 */
export function ConfidenceInput({ value, onChange, error, disabled, id }) {
  const autoId = useId()
  const inputId = id || autoId
  return (
    <div className="field">
      <label className="field-label" htmlFor={inputId}>
        確信度（0〜100）
      </label>
      <div className="conf-row">
        <input
          id={inputId}
          type="range"
          min="0"
          max="100"
          step="5"
          value={value === null || value === undefined ? 50 : value}
          disabled={disabled}
          aria-describedby={`${inputId}-out`}
          onChange={(ev) => onChange(Number(ev.target.value))}
        />
        <output className="conf-out" id={`${inputId}-out`}>
          {value === null || value === undefined ? '未入力' : `${value}`}
        </output>
      </div>
      <p className="muted small">
        0＝まったく自信がない／100＝間違いなく聞こえた。ここは「正しさ」ではなく「自分の確からしさ」です。
      </p>
      {error && <p className="notice notice-warn" role="alert">{error}</p>}
    </div>
  )
}

/**
 * FA-FR-010: 出現人数と平均確信度を「別々に」出す。
 * 「確実 · 9人」のように連結して1つのラベルにしない。多い方を正解色にもしない。
 */
export function ClusterStats({ cluster, showBandOnly = false }) {
  return (
    <div className="gap-nums" role="group" aria-label="この断片の集計">
      <span className="kv">
        <b>出現人数</b>
        <span>{showBandOnly ? cluster.people_band : `${cluster.people_count}人（${cluster.people_band}）`}</span>
      </span>
      <span className="kv">
        <b>平均確信度</b>
        <span>{round1(cluster.avg_confidence)} / 100</span>
      </span>
      <span className="kv">
        <b>確実 / 不確か</b>
        <span>
          {cluster.certain_count} / {cluster.uncertain_count}
        </span>
      </span>
    </div>
  )
}

/** 棒の高さだけでなく数値を必ず併記する（C9）。 */
export function DensityChart({ rows, caption }) {
  const max = Math.max(1, ...rows.map((r) => r.value))
  return (
    <figure className="hist">
      <div
        className="bar-chart"
        role="img"
        aria-label={`${caption}: ${rows.map((r) => `${r.label}が${r.value}`).join('、')}`}
      >
        {rows.map((r) => (
          <div className="bar-wrap" key={r.label}>
            <span className="bar-value">{r.value}</span>
            <div className={`bar${r.alt ? ' alt' : ''}`} style={{ height: `${(r.value / max) * 100}%` }} />
            <span className="bar-label">{r.label}</span>
          </div>
        ))}
      </div>
      {caption && <figcaption className="muted">{caption}</figcaption>}
    </figure>
  )
}

export function BottomTabs({ items, view, setView }) {
  return (
    <nav className="bottom-tabs" aria-label="画面切り替え">
      {items.map(({ id, label, Icon, disabled, reason }) => (
        <button
          key={id}
          type="button"
          className={view === id ? 'active' : ''}
          aria-current={view === id ? 'page' : undefined}
          disabled={disabled}
          title={disabled ? reason : undefined}
          onClick={() => setView(id)}
        >
          <Icon size={17} aria-hidden="true" />
          <span>{label}</span>
        </button>
      ))}
    </nav>
  )
}
