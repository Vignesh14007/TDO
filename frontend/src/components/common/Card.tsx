import React from 'react';

interface CardProps {
  children: React.ReactNode;
  className?: string;
  onClick?: () => void;
}

export const Card: React.FC<CardProps> = ({ children, className = '', onClick }) => {
  // Clickable cards are keyboard-reachable and activate on Enter / Space.
  const interactiveProps = onClick
    ? {
        role: 'button',
        tabIndex: 0,
        onClick,
        onKeyDown: (e: React.KeyboardEvent<HTMLDivElement>) => {
          if (e.target !== e.currentTarget) return;
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onClick();
          }
        },
      }
    : {};

  return (
    <div
      {...interactiveProps}
      className={`bg-day-surface border border-day-line text-day-ink rounded-container p-4 sm:p-5 transition-colors ${
        onClick ? 'cursor-pointer hover:border-day-muted' : ''
      } ${className}`}
    >
      {children}
    </div>
  );
};
