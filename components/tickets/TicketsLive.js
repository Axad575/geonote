"use client";

import { currentWorkspace } from "@/lib/api/client";
import { agoText } from "@/lib/dev-api";
import { useRecords } from "@/lib/records-store";
import { useTicketList } from "@/lib/tickets-store";
import { TicketsView } from "./TicketsView";

export const withLabels = (x, lang) => ({
  ...x,
  updatedLabel: agoText(x.updatedAt, lang),
  messages: x.messages.map((m) => ({ ...m, atLabel: agoText(m.at, lang) })),
});

// Тикеты в режиме сервера
export function TicketsLive({ t, lang }) {
  const { tickets, error, reload, send, sendWithFiles, markRead } = useTicketList("/tickets");
  const { records } = useRecords();

  if (!tickets) {
    return (
      <div className="p-4">
        {error ? (
          <div className="gn-panel flex items-center gap-3 p-4" role="alert">
            <span className="flex-1">{t.loadFailed}</span>
            <button type="button" className="gn-btn" onClick={reload}>
              {t.retry}
            </button>
          </div>
        ) : (
          <p className="m-0 text-muted">{t.loading}</p>
        )}
      </div>
    );
  }

  return (
    <TicketsView
      t={t}
      tickets={tickets.map((x) => withLabels(x, lang))}
      records={records.map((r) => r.id)}
      onCreate={async ({ files, ...data }) => (await sendWithFiles("", { ...data, workspace: currentWorkspace() }, files)).id}
      onReply={(id, text, files) => sendWithFiles(`/${id}/messages`, { text }, files)}
      onStatus={(id, status) => send("POST", `/${id}/status`, { status })}
      onRead={markRead}
    />
  );
}
