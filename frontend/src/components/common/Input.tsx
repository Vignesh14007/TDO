import React, { useId } from 'react';

interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  error?: string;
  helperText?: string;
}

export const Input: React.FC<InputProps> = ({
  label,
  error,
  helperText,
  className = '',
  id,
  ...props
}) => {
  const generatedId = useId();
  const inputId = id || props.name || generatedId;
  const messageId = `${inputId}-message`;
  const hasMessage = Boolean(error || helperText);

  return (
    <div className="w-full">
      {label && (
        <label htmlFor={inputId} className="block text-day-sm font-medium text-day-muted mb-1.5">
          {label}
        </label>
      )}
      <input
        id={inputId}
        aria-invalid={error ? true : undefined}
        aria-describedby={hasMessage ? messageId : undefined}
        className={`w-full h-10 px-3 text-day-sm bg-day-surface text-day-ink border rounded-control placeholder:text-day-muted transition-colors focus:outline-none focus:ring-2 focus:ring-day-focus focus:ring-offset-2 focus:ring-offset-day-surface ${
          error ? 'border-day-danger' : 'border-day-line'
        } ${className}`}
        {...props}
      />
      {error && (
        <p id={messageId} className="mt-1.5 text-day-xs text-day-danger">
          {error}
        </p>
      )}
      {helperText && !error && (
        <p id={messageId} className="mt-1.5 text-day-xs text-day-muted">
          {helperText}
        </p>
      )}
    </div>
  );
};
