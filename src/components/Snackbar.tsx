import React from 'react';
import { X } from 'lucide-react';

export interface SnackbarState {
  message: string;
  actionLabel?: string;
  onAction?: () => void;
}

interface SnackbarProps {
  snackbar: SnackbarState | null;
  onDismiss: () => void;
}

export const Snackbar: React.FC<SnackbarProps> = ({ snackbar, onDismiss }) => {
  if (!snackbar) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-20 lg:bottom-6 left-1/2 -translate-x-1/2 z-[90] w-[calc(100%-2rem)] max-w-md rounded-2xl bg-[var(--md-on-surface)] text-[var(--md-surface)] px-4 py-3 shadow-2xl flex items-center justify-between gap-3 animate-m3-enter"
    >
      <span className="text-sm font-medium leading-snug">{snackbar.message}</span>
      <div className="flex items-center gap-1 shrink-0">
        {snackbar.actionLabel && snackbar.onAction && (
          <button
            type="button"
            onClick={() => {
              snackbar.onAction?.();
              onDismiss();
            }}
            className="min-h-[36px] px-3 rounded-full text-sm font-semibold text-[var(--md-primary-container)] hover:opacity-85 cursor-pointer whitespace-nowrap"
          >
            {snackbar.actionLabel}
          </button>
        )}
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Dismiss message"
          className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-full opacity-75 hover:opacity-100 cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
};
