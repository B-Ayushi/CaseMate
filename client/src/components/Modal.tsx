import { useEffect, useId, useRef, type ReactNode } from 'react';

// A modal dialog built on <dialog>: focus stays inside, Escape closes it, and the page
// behind is inert. Render it while it should be open and stop rendering it to close it:
// Escape reports through onClose, and buttons inside call onClose themselves. When it
// goes away, focus returns to whatever opened it.
//
// Tailwind's reset sets margin: 0 on every element, which drops the browser's
// margin: auto that centres a modal <dialog>, so m-auto puts it back.
export function Modal({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  // Read during the first render, before the dialog takes focus.
  const openerRef = useRef(document.activeElement);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);

  useEffect(() => {
    const opener = openerRef.current;
    return () => {
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus();
    };
  }, []);

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      onClose={onClose}
      className="m-auto max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-[520px] overflow-y-auto overscroll-contain rounded-xl border border-slate-200 bg-white p-0 shadow-xl backdrop:bg-slate-900/40"
    >
      <div className="space-y-4 p-6">
        <h2 id={titleId} className="text-lg font-semibold text-slate-900">
          {title}
        </h2>
        {children}
      </div>
    </dialog>
  );
}
