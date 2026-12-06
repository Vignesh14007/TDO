import React, { useId, useState } from 'react';
import { Eye, EyeOff } from 'lucide-react';

interface PasswordInputProps extends Omit<React.InputHTMLAttributes<HTMLInputElement>, 'type'> {
  label: string;
  helperText?: string;
  error?: string;
  /** 'current-password' for sign-in and confirmations, 'new-password' when setting one. */
  autoComplete: 'current-password' | 'new-password';
}

/** Input's box with a show/hide toggle inside the right edge. */
export const PasswordInput: React.FC<PasswordInputProps> = ({
  label,
  helperText,
  error,
  id,
  className = '',
  ...props
}) => {
  const [visible, setVisible] = useState(false);
  const generatedId = useId();
  const inputId = id || generatedId;
  const messageId = `${inputId}-message`;
  const hasMessage = Boolean(error || helperText);

  return (
    <div className="w-full">
      <label htmlFor={inputId} className="block text-day-sm font-medium text-day-muted mb-1.5">
        {label}
      </label>
      <div className="relative">
        <input
          id={inputId}
          type={visible ? 'text' : 'password'}
          aria-invalid={error ? true : undefined}
          aria-describedby={hasMessage ? messageId : undefined}
          className={`w-full h-10 pl-3 pr-11 text-day-sm bg-day-surface text-day-ink border rounded-control placeholder:text-day-muted transition-colors focus:outline-none focus:ring-2 focus:ring-day-focus focus:ring-offset-2 focus:ring-offset-day-surface ${
            error ? 'border-day-danger' : 'border-day-line'
          } ${className}`}
          {...props}
        />
        <button
          type="button"
          onClick={() => setVisible((v) => !v)}
          aria-label={visible ? 'Hide password' : 'Show password'}
          aria-pressed={visible}
          aria-controls={inputId}
          className="absolute right-1 top-1/2 -translate-y-1/2 w-8 h-8 inline-flex items-center justify-center rounded-[7px] text-day-muted hover:text-day-ink hover:bg-day-raised transition-colors"
        >
          {visible ? <EyeOff className="w-4 h-4" aria-hidden="true" /> : <Eye className="w-4 h-4" aria-hidden="true" />}
        </button>
      </div>
      {error ? (
        <p id={messageId} className="mt-1.5 text-day-sm text-day-danger">
          {error}
        </p>
      ) : helperText ? (
        <p id={messageId} className="mt-1.5 text-day-sm text-day-muted">
          {helperText}
        </p>
      ) : null}
    </div>
  );
};
