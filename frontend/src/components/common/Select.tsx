import React, { useId } from 'react';
import { ChevronDown } from 'lucide-react';

interface SelectProps extends React.SelectHTMLAttributes<HTMLSelectElement> {
  label?: string;
  /** Hide the visible label but keep it for screen readers (filter bars). */
  hideLabel?: boolean;
  wrapperClassName?: string;
}

/** Native select in Daylight styling; same box as Input. */
export const Select: React.FC<SelectProps> = ({
  label,
  hideLabel = false,
  wrapperClassName = '',
  className = '',
  id,
  children,
  ...props
}) => {
  const generatedId = useId();
  const selectId = id || props.name || generatedId;

  return (
    <div className={wrapperClassName}>
      {label && (
        <label
          htmlFor={selectId}
          className={hideLabel ? 'sr-only' : 'block text-day-sm font-medium text-day-muted mb-1.5'}
        >
          {label}
        </label>
      )}
      <div className="relative">
        <select
          id={selectId}
          className={`w-full h-10 pl-3 pr-9 text-day-sm bg-day-surface text-day-ink border border-day-line rounded-control appearance-none cursor-pointer transition-colors focus:outline-none focus:ring-2 focus:ring-day-focus focus:ring-offset-2 focus:ring-offset-day-surface ${className}`}
          {...props}
        >
          {children}
        </select>
        <ChevronDown
          aria-hidden="true"
          className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-day-muted"
        />
      </div>
    </div>
  );
};
