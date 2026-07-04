import { SettingItem } from '../../stores/settings'

interface Props {
  item: SettingItem
  /** Staged value if the user touched this key (undefined = untouched). */
  staged: string | null | undefined
  onStage: (value: string | null) => void
  onUnstage: () => void
}

const inputClass =
  'w-full rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-sm ' +
  'text-slate-100 outline-none focus:border-sky-500 disabled:opacity-50'

export default function SettingField({
  item,
  staged,
  onStage,
  onUnstage
}: Props) {
  const touched = staged !== undefined
  const effective = touched ? staged : item.value

  function renderInput() {
    if (item.secret) {
      return (
        <input
          type="password"
          className={inputClass}
          placeholder={item.is_set ? item.value ?? '(set)' : '(not set)'}
          value={touched ? staged ?? '' : ''}
          onChange={(e) =>
            e.target.value === '' ? onUnstage() : onStage(e.target.value)
          }
        />
      )
    }
    if (item.type === 'bool') {
      const checked = String(effective ?? item.default ?? 'false')
        .toLowerCase()
        .startsWith('t')
      return (
        <button
          type="button"
          onClick={() => onStage(checked ? 'false' : 'true')}
          className={`relative h-6 w-11 rounded-full transition-colors ${
            checked ? 'bg-sky-500' : 'bg-slate-700'
          }`}
          aria-pressed={checked}
        >
          <span
            className={`absolute top-0.5 h-5 w-5 rounded-full bg-white transition-all ${
              checked ? 'left-[22px]' : 'left-0.5'
            }`}
          />
        </button>
      )
    }
    if (item.type === 'enum' && item.enum_choices) {
      return (
        <select
          className={inputClass}
          value={effective ?? ''}
          onChange={(e) =>
            e.target.value === '' ? onStage(null) : onStage(e.target.value)
          }
        >
          <option value="">(default{item.default ? `: ${item.default}` : ''})</option>
          {item.enum_choices.map((choice) => (
            <option key={choice} value={choice}>
              {choice}
            </option>
          ))}
        </select>
      )
    }
    if (item.type === 'json') {
      return (
        <textarea
          className={`${inputClass} min-h-16 font-mono text-xs`}
          value={effective ?? ''}
          placeholder={item.default ?? ''}
          onChange={(e) =>
            e.target.value === '' ? onStage(null) : onStage(e.target.value)
          }
        />
      )
    }
    return (
      <input
        type={item.type === 'int' || item.type === 'float' ? 'number' : 'text'}
        step={item.type === 'float' ? 'any' : undefined}
        className={inputClass}
        value={effective ?? ''}
        placeholder={item.default ?? ''}
        onChange={(e) =>
          e.target.value === '' ? onStage(null) : onStage(e.target.value)
        }
      />
    )
  }

  return (
    <div
      className={`rounded-xl border p-4 ${
        touched
          ? 'border-sky-500/40 bg-sky-500/5'
          : 'border-slate-800 bg-slate-900'
      }`}
    >
      <div className="mb-1 flex items-center gap-2">
        <code className="text-sm font-medium text-slate-200">{item.key}</code>
        {item.drift && (
          <span
            className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] text-amber-400"
            title={`Running value: ${item.live_value ?? '?'} — restart to apply .env`}
          >
            drift
          </span>
        )}
        {item.is_set && !touched && (
          <span className="rounded bg-slate-700/60 px-1.5 py-0.5 text-[10px] text-slate-300">
            set
          </span>
        )}
        {touched && (
          <button
            onClick={onUnstage}
            className="ml-auto text-[10px] text-sky-400 hover:text-sky-300"
          >
            undo
          </button>
        )}
      </div>
      {item.description && (
        <p className="mb-2 line-clamp-2 text-xs text-slate-500" title={item.description}>
          {item.description}
        </p>
      )}
      {renderInput()}
      {touched && staged === null && (
        <div className="mt-1 text-[10px] text-amber-400">
          will be removed from .env (revert to default
          {item.default ? `: ${item.default}` : ''})
        </div>
      )}
    </div>
  )
}
