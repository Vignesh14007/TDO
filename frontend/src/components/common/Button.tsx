import React from 'react';

interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger';
  size?: 'sm' | 'md' | 'lg';
  isLoading?: boolean;
}

export const Button: React.FC<ButtonProps> = ({
  children,
  variant = 'primary',
  size = 'md',
  isLoading = false,
  className = '',
  disabled,
  ...props
}) => {
  // Focus ring comes from the global :focus-visible style (2px focus outline, 2px offset).
  const baseStyles =
    'inline-flex items-center justify-center gap-2 font-medium rounded-control border transition-colors select-none disabled:opacity-50 disabled:cursor-not-allowed';

  const sizeStyles = {
    sm: 'h-8 px-3 text-day-xs',
    md: 'h-10 px-4 text-day-sm',
    lg: 'h-12 px-5 text-day-md',
  };

  const variantStyles = {
    primary: 'bg-day-ink text-day-surface border-transparent hover:bg-day-ink/90',
    secondary: 'bg-day-surface text-day-ink border-day-line hover:bg-day-raised',
    ghost: 'bg-transparent text-day-ink border-transparent hover:bg-day-raised',
    danger: 'bg-day-danger text-day-surface border-transparent hover:bg-day-danger/90',
  };

  return (
    <button
      className={`${baseStyles} ${sizeStyles[size]} ${variantStyles[variant]} ${className}`}
      disabled={disabled || isLoading}
      aria-busy={isLoading || undefined}
      {...props}
    >
      {isLoading ? (
        <span
          aria-hidden="true"
          className="inline-block w-4 h-4 border-2 border-current border-t-transparent rounded-full animate-spin"
        />
      ) : null}
      {children}
    </button>
  );
};
