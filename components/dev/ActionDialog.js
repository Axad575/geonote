"use client";

import { useCallback, useState } from "react";
import { Modal } from "@/components/library/LibraryDialogs";
import { fill } from "@/lib/i18n/fill";

// Подтверждение действия консоли. tl — dict.dev.live, kind — ключ tl.actions.
// needReason — без причины не отправить (сервер тоже проверит).
// onSubmit(reason) — промис; ошибка с полем code показывается в диалоге.
export function ActionDialog({ tl, kind, name, needReason, danger, onSubmit, onClose }) {
  const ta = tl.actions[kind];
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const close = useCallback(() => !busy && onClose(), [busy, onClose]);

  const submit = async (e) => {
    e.preventDefault();
    if (needReason && reason.trim().length < 3) return setError(tl.reasonShort);
    setBusy(true);
    setError("");
    try {
      await onSubmit(reason.trim());
    } catch (err) {
      setError(tl.errors[err.code] ?? fill(tl.errors.other, { code: err.code ?? "error" }));
      setBusy(false);
    }
  };

  return (
    <Modal
      title={fill(ta.title, { name })}
      closeLabel={tl.close}
      onClose={close}
      width={460}
      footer={
        <>
          <button type="button" className="gn-btn" disabled={busy} onClick={close}>
            {tl.cancel}
          </button>
          <span className="flex-1" />
          <button
            type="submit"
            form="dev-action"
            className={`gn-btn gn-btn-primary min-h-8 py-[5px] ${danger ? "!border-danger !bg-danger !text-white" : ""}`}
            disabled={busy}
          >
            {ta.confirm}
          </button>
        </>
      }
    >
      <form id="dev-action" className="flex flex-col gap-3" onSubmit={submit} noValidate>
        <p className="m-0">{ta.text}</p>
        {needReason && (
          <label className="gn-label">
            <span>{tl.reason}</span>
            <input className="gn-input" value={reason} maxLength={500} autoFocus aria-invalid={Boolean(error) || undefined} onChange={(e) => setReason(e.target.value)} />
          </label>
        )}
        {error && (
          <p className="m-0 text-danger" role="alert">
            {error}
          </p>
        )}
      </form>
    </Modal>
  );
}
