import { useId, useState } from 'react'
import type { ButtonHTMLAttributes, InputHTMLAttributes } from 'react'
import { Eye, EyeOff, LoaderCircle } from 'lucide-react'

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'secondary' | 'quiet' | 'danger'
  busy?: boolean
}
export function Button({ variant = 'secondary', type = 'button', busy, disabled, children, className = '', ...props }: ButtonProps) {
  return <button {...props} type={type} disabled={disabled || busy} aria-busy={busy}
    className={`button ${variant} ${className}`}>
    {busy && <LoaderCircle aria-hidden="true" className="spin" />}{children}
  </button>
}

type FieldProps = InputHTMLAttributes<HTMLInputElement> & { label: string; hint?: string; error?: string }
export function Field({ label, hint, error, id, type, ...props }: FieldProps) {
  const generated = useId()
  const inputId = id ?? generated
  const [visible, setVisible] = useState(false)
  const password = type === 'password'
  return <div className="field">
    <label htmlFor={inputId}>{label}</label>
    <div className="input-wrap">
      <input {...props} type={password && visible ? 'text' : type} id={inputId}
        aria-invalid={error ? true : undefined} aria-describedby={error || hint ? inputId + '-note' : undefined} />
      {password && <button type="button" className="icon-button" aria-label={visible ? 'Hide password' : 'Show password'}
        onClick={() => setVisible(!visible)}>{visible ? <EyeOff /> : <Eye />}</button>}
    </div>
    {(error || hint) && <small id={inputId + '-note'} className={error ? 'error-text' : 'muted'}>{error || hint}</small>}
  </div>
}
