import React, { useEffect, useId, useRef } from 'react';
import { X } from 'lucide-react';

interface ModalProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  children: React.ReactNode;
}

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export const Modal: React.FC<ModalProps> = ({ isOpen, onClose, title, children }) => {
  const dialogRef = useRef<HTMLDivElement>(null);
  const titleId = useId();

  // Remember the opener during the render where isOpen turns true: before any child mounts and
  // moves focus (an effect would run too late and save the first field instead of the opener).
  const openerRef = useRef<HTMLElement | null>(null);
  const wasOpenRef = useRef(false);
  if (isOpen && !wasOpenRef.current) {
    const active = document.activeElement;
    openerRef.current = active instanceof HTMLElement && active !== document.body ? active : null;
  }
  wasOpenRef.current = isOpen;

  // Keep the latest onClose without re-running the open/close effect,
  // so an inline onClose from the parent doesn't steal focus on every render.
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    if (!isOpen) return;

    const dialog = dialogRef.current;

    // Move focus into the modal: first field or control in the body, else the dialog itself.
    const focusables = dialog?.querySelectorAll<HTMLElement>(FOCUSABLE);
    const firstBodyControl = Array.from(focusables ?? []).find(
      (el) => !el.hasAttribute('data-modal-close')
    );
    (firstBodyControl ?? dialog)?.focus();

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onCloseRef.current();
        return;
      }
      // Keep Tab inside the dialog.
      if (e.key === 'Tab' && dialog) {
        const items = Array.from(dialog.querySelectorAll<HTMLElement>(FOCUSABLE));
        if (items.length === 0) {
          e.preventDefault();
          return;
        }
        const first = items[0];
        const last = items[items.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', handleKeyDown);

    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', handleKeyDown);
      // Back to the opener, unless it has left the page (e.g. a row that was deleted).
      const opener = openerRef.current;
      if (opener?.isConnected) opener.focus();
    };
  }, [isOpen]);

  if (!isOpen) return null;

  return (
    // !m-0: parents use space-y-*, which would push this fixed overlay down.
    // Scrim uses the light palette's ink so it darkens in both modes.
    <div className="fixed inset-0 z-50 !m-0 flex items-center justify-center p-4 bg-[rgb(var(--day-l-ink)/0.45)]">
      <div
        ref={dialogRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="w-full max-w-lg max-h-[calc(100dvh-2rem)] flex flex-col bg-day-surface text-day-ink rounded-container border border-day-line shadow-modal overflow-hidden focus:outline-none"
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-day-line">
          <h3 id={titleId} className="font-display text-day-lg font-semibold text-day-ink">
            {title}
          </h3>
          <button
            type="button"
            data-modal-close
            onClick={onClose}
            className="inline-flex items-center justify-center w-8 h-8 rounded-control text-day-muted hover:text-day-ink hover:bg-day-raised transition-colors"
            aria-label="Close dialog"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
        <div className="p-5 overflow-y-auto">{children}</div>
      </div>
    </div>
  );
};
