import React, { useRef } from 'react';

export interface SegmentOption<T extends string> {
  value: T;
  label: React.ReactNode;
}

interface SegmentedControlProps<T extends string> {
  /** Accessible name of the group, e.g. "Status". */
  label: string;
  options: SegmentOption<T>[];
  value: T;
  onChange: (value: T) => void;
  className?: string;
}

/**
 * A radio group drawn as joined buttons. One tab stop; arrow keys move and select,
 * like native radio buttons.
 */
export function SegmentedControl<T extends string>({
  label,
  options,
  value,
  onChange,
  className = '',
}: SegmentedControlProps<T>) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  // With no option selected (e.g. a custom value elsewhere), the first one keeps the tab stop.
  const hasSelection = options.some((o) => o.value === value);

  const handleKeyDown = (e: React.KeyboardEvent, index: number) => {
    const step = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    const next = (index + step + options.length) % options.length;
    onChange(options[next].value);
    refs.current[next]?.focus();
  };

  return (
    <div
      role="radiogroup"
      aria-label={label}
      className={`inline-flex h-10 p-1 gap-1 rounded-control border border-day-line bg-day-surface ${className}`}
    >
      {options.map((opt, i) => {
        const checked = opt.value === value;
        return (
          <button
            key={opt.value}
            ref={(el) => {
              refs.current[i] = el;
            }}
            type="button"
            role="radio"
            aria-checked={checked}
            tabIndex={checked || (!hasSelection && i === 0) ? 0 : -1}
            onClick={() => onChange(opt.value)}
            onKeyDown={(e) => handleKeyDown(e, i)}
            className={`flex-1 px-3 rounded-[7px] text-day-sm font-medium whitespace-nowrap transition-colors ${
              checked ? 'bg-day-ink text-day-surface' : 'text-day-muted hover:text-day-ink hover:bg-day-raised'
            }`}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}
