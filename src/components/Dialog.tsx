import { useId, useLayoutEffect, useRef } from 'react';
import type { ReactNode } from 'react';
import { BackIcon, CloseIcon } from './Icons.tsx';

interface DialogProps {
  title: string;
  onClose: () => void;
  /** Shows a Back button before the title. */
  onBack?: () => void;
  children: ReactNode;
}

/**
 * A box over the page, open for as long as it's on it. It's the browser's own
 * <dialog>, so it keeps the focus inside, closes with Escape or the phone's Back
 * button, and gives the focus back afterwards. On phones it's a sheet at the bottom.
 */
export function Dialog({ title, onClose, onBack, children }: DialogProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useLayoutEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);

  return (
    <dialog
      ref={ref}
      className="dialog"
      aria-labelledby={titleId}
      onClose={() => { if (!ref.current?.open) onClose(); }}
      onClick={(e) => { if (e.target === ref.current) onClose(); }}
    >
      <div className="dialog-inner">
        <header className="dialog-header">
          {onBack && <button type="button" className="icon-button" onClick={onBack} aria-label="Back"><BackIcon /></button>}
          <h2 id={titleId}>{title}</h2>
          <button type="button" className="icon-button" onClick={onClose} aria-label="Close"><CloseIcon /></button>
        </header>
        <div className="dialog-body">{children}</div>
      </div>
    </dialog>
  );
}
