"use client";

import { useId, useLayoutEffect, useRef, type ReactNode } from "react";
import { X } from "lucide-react";

type ModalProps = {
  title: string;
  subtitle?: ReactNode;
  children: ReactNode;
  actions?: ReactNode;
  tools?: ReactNode;
  size?: "compact" | "regular" | "wide";
  busy?: boolean;
  dismissOutside?: boolean;
  onClose: () => void;
  closeLabel?: string;
};

// Use the browser's focus containment, inert background and focus restoration.
export function Modal({
  title,
  subtitle,
  children,
  actions,
  tools,
  size = "regular",
  busy = false,
  dismissOutside = false,
  onClose,
  closeLabel = "Закрыть",
}: ModalProps) {
  const id = useId();
  const ref = useRef<HTMLDialogElement>(null);
  const outside = useRef(false);
  useLayoutEffect(() => {
    const element = ref.current!;
    element.showModal();
    element.querySelector<HTMLElement>("[data-initial-focus]")?.focus({ preventScroll: true });
    return () => element.close();
  }, []);
  return (
    <dialog
      ref={ref}
      className="modal"
      data-size={size}
      aria-labelledby={id}
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) onClose();
      }}
      onPointerDown={(e) => {
        outside.current = e.target === e.currentTarget;
      }}
      onClick={(e) => {
        if (dismissOutside && !busy && outside.current && e.target === e.currentTarget) onClose();
      }}
    >
      <div className="modal-panel">
        <header className="modal-head">
          <h2 id={id}>{title}</h2>
          {tools}
          <button type="button" className="modal-x" aria-label={closeLabel} title={closeLabel} disabled={busy} onClick={onClose}>
            <X size={19} />
          </button>
        </header>
        <div className="modal-content" tabIndex={0}>
          {subtitle && <p className="modal-subtitle">{subtitle}</p>}
          {children}
        </div>
        {actions && <footer className="modal-foot">{actions}</footer>}
      </div>
    </dialog>
  );
}

export function Removal({
  title,
  children,
  consequence,
  loading,
  error,
  onClose,
  onConfirm,
  dismissOutside,
}: {
  title: string;
  children: ReactNode;
  consequence: string;
  loading?: boolean;
  error?: string | null;
  onClose: () => void;
  onConfirm: () => void;
  dismissOutside?: boolean;
}) {
  return (
    <Modal
      title={title}
      size="compact"
      busy={loading}
      onClose={onClose}
      dismissOutside={dismissOutside}
      actions={
        <>
          <button disabled={loading} onClick={onClose}>
            Отмена
          </button>
          <button
            className="remove"
            disabled={loading}
            onClick={() => {
              if (!loading) onConfirm();
            }}
          >
            {loading ? "Удаление…" : "Удалить"}
          </button>
        </>
      }
    >
      <p className="remove-question">{children}</p>
      <p className="consequence">{consequence}</p>
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
    </Modal>
  );
}

export function Notice({ message, onClose }: { message: string; onClose: () => void }) {
  return (
    <Modal
      title="Уведомление"
      size="compact"
      onClose={onClose}
      actions={<button onClick={onClose}>Понятно</button>}
    >
      <p role="alert">{message}</p>
    </Modal>
  );
}
