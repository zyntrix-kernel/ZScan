import React, { useEffect, useState } from 'react';
import { Download, Share, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  variant?: 'compact' | 'filled' | 'card';
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({ variant = 'compact' }) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  useEffect(() => {
    if (!showGuide) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        setShowGuide(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [showGuide]);

  if (isInstalled) {
    if (variant === 'card') {
      return (
        <span className="text-sm font-medium text-[var(--md-primary)]">
          Installed on this device
        </span>
      );
    }
    return null;
  }

  const handleClick = async () => {
    if (isInstallable) {
      await install();
    } else {
      setShowGuide(true);
    }
  };

  if (variant === 'compact' && !isInstallable && !isIOS) {
    return null;
  }

  const buttonClasses =
    variant === 'filled'
      ? 'inline-flex items-center justify-center gap-2 rounded-full bg-[var(--md-primary)] text-[var(--md-on-primary)] px-5 py-2.5 min-h-[44px] text-sm font-semibold hover:opacity-92 active:scale-[0.98] transition cursor-pointer whitespace-nowrap shrink-0'
      : variant === 'card'
        ? 'inline-flex items-center justify-center gap-2 rounded-full bg-[var(--md-primary-container)] text-[var(--md-on-primary-container)] px-5 py-2.5 min-h-[44px] text-sm font-semibold hover:opacity-90 active:scale-[0.98] transition cursor-pointer whitespace-nowrap shrink-0'
        : 'inline-flex items-center justify-center gap-1.5 rounded-full bg-[var(--md-secondary-container)] text-[var(--md-on-secondary-container)] px-4 py-2 min-h-[40px] text-xs font-semibold hover:opacity-90 active:scale-[0.98] transition cursor-pointer whitespace-nowrap shrink-0';

  return (
    <>
      <button type="button" onClick={handleClick} className={buttonClasses} aria-label="Install ZScan app">
        <Download className="w-4 h-4 shrink-0" />
        <span>{isIOS ? 'Install on iOS' : 'Install App'}</span>
      </button>

      {showGuide && (
        <div
          className="fixed inset-0 z-[80] flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-sm p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Install ZScan"
          onClick={() => setShowGuide(false)}
        >
          <div
            className="w-full max-w-md rounded-3xl bg-[var(--md-surface-container-low)] text-[var(--md-on-surface)] p-6 shadow-2xl animate-m3-enter"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-4">
              <div>
                <h3 className="font-display text-lg font-bold">Install ZScan</h3>
                <p className="mt-1 text-sm text-[var(--md-on-surface-variant)]">
                  Run full-screen offline like a native app on your phone or computer.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                aria-label="Close install instructions"
                className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-full hover:bg-[var(--md-surface-container-high)] cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="mt-5 space-y-3 text-sm text-[var(--md-on-surface)]">
              {isIOS ? (
                <>
                  <p className="flex items-center gap-2">
                    <span className="font-semibold text-[var(--md-primary)]">1.</span>
                    Tap the <Share className="w-4 h-4 inline text-[var(--md-primary)]" /> <strong>Share</strong> button in Safari.
                  </p>
                  <p className="flex items-center gap-2">
                    <span className="font-semibold text-[var(--md-primary)]">2.</span>
                    Scroll down and tap <strong>Add to Home Screen</strong>.
                  </p>
                </>
              ) : (
                <>
                  <p>
                    <span className="font-semibold text-[var(--md-primary)]">Android Chrome:</span> Tap the menu (<strong>⋮</strong>) then choose <strong>Install app</strong> or <strong>Add to Home screen</strong>.
                  </p>
                  <p>
                    <span className="font-semibold text-[var(--md-primary)]">Desktop Chrome / Edge:</span> Click the install icon at the right edge of the address bar.
                  </p>
                </>
              )}
            </div>

            <button
              type="button"
              onClick={() => setShowGuide(false)}
              className="mt-6 w-full min-h-[44px] rounded-full bg-[var(--md-primary)] text-[var(--md-on-primary)] text-sm font-semibold hover:opacity-92 transition cursor-pointer"
            >
              Got it
            </button>
          </div>
        </div>
      )}
    </>
  );
};
