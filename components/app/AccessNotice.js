"use client";

import { useEffect, useState } from "react";
import { stopImpersonation } from "@/lib/auth-actions";
import { fill } from "@/lib/i18n/fill";
import { useWorkspace } from "@/lib/workspace-store";

const READ_ONLY = ["impersonation_read_only", "workspace_suspended"];

// Плашка внизу экрана, когда сервер принимает только чтение: разработчик вошёл как
// пользователь (viewingAs — его почта) или текущая организация приостановлена.
// Без неё правка выглядела бы сохранённой до перезагрузки страницы.
export function AccessNotice({ lang, t, viewingAs }) {
  const { current } = useWorkspace();
  const [refused, setRefused] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const onError = (e) => READ_ONLY.includes(e.detail?.code) && setRefused(true);
    window.addEventListener("gn-sync-error", onError);
    return () => window.removeEventListener("gn-sync-error", onError);
  }, []);

  if (!viewingAs && !current?.suspended && !refused) return null;

  const back = async () => {
    setBusy(true);
    try {
      const { home } = await stopImpersonation(lang);
      // Полная перезагрузка намеренно: сбросить данные пользователя из памяти вкладки
      location.assign(home);
    } catch {
      setBusy(false);
    }
  };

  return (
    <div
      role="status"
      className="gn-panel fixed bottom-4 left-1/2 z-[1500] flex max-w-[calc(100vw-32px)] -translate-x-1/2 items-center gap-3 !border-warn px-4 py-2 shadow-lg"
    >
      <span className="min-w-0">
        {viewingAs ? <b className="break-all">{fill(t.viewingAs, { email: viewingAs })}</b> : current?.suspended && <b>{t.suspended}</b>}
        {refused && <span className="block text-danger">{t.notSaved}</span>}
      </span>
      {viewingAs && (
        <button type="button" className="gn-btn flex-none whitespace-nowrap" disabled={busy} onClick={back}>
          {t.back}
        </button>
      )}
    </div>
  );
}
