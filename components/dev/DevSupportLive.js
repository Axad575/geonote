"use client";

import { useState } from "react";
import { DocDialog } from "@/components/library/LibraryDialogs";
import { withLabels } from "@/components/tickets/TicketsLive";
import { api } from "@/lib/api/client";
import { adminPost, useAdmin } from "@/lib/dev-api";
import { withUploads } from "@/lib/file-store";
import { localText } from "@/lib/records";
import { useTicketList } from "@/lib/tickets-store";
import { ActionDialog } from "./ActionDialog";
import { DevLibraryView } from "./DevLibraryView";
import { Pending } from "./DevLive";
import { DevTicketsView } from "./DevTicketsView";

// Тикеты и библиотека консоли в режиме сервера. tl — dict.dev.live

export function DevTicketsLive({ lang, t, tt, tl, personal }) {
  const { tickets, error, reload, send, sendWithFiles } = useTicketList("/admin/tickets");
  if (!tickets) return <Pending tl={tl} error={error} reload={reload} />;

  const orgName = (org) => (!org ? "—" : org.kind === "personal" ? personal : localText(org.name, lang) || "—");
  return (
    <DevTicketsView
      t={t}
      tt={tt}
      tickets={tickets.map((x) => ({ ...withLabels(x, lang), orgName: orgName(x.org) }))}
      onReply={(id, text, files) => sendWithFiles(`/${id}/messages`, { text }, files)}
      onPatch={(id, patch) => send("PATCH", `/${id}`, patch)}
    />
  );
}

// Диалоги с описанием документа: куда отправить и как назвать
const FORMS = {
  add: { title: "addTitle", submit: "save", send: (d, body) => adminPost("/library/docs", body) },
  edit: { title: "editTitle", submit: "save", send: (d, body) => api("PUT", `/admin/library/docs/${d.id}`, body) },
  approve: { title: "approveTitle", submit: "approve", send: (d, body) => adminPost(`/library/suggestions/${d.id}/approve`, body) },
};

// t — dict.dev.library, tLib — тексты библиотеки (lib/library-dict)
export function DevLibraryLive({ lang, t, tLib, tl }) {
  const { data, error, reload } = useAdmin("/library");
  const [dialog, setDialog] = useState(null); // { kind, doc }
  const [failed, setFailed] = useState(false);
  if (!data) return <Pending tl={tl} error={error} reload={reload} />;

  const close = () => setDialog(null);
  const done = async () => {
    await reload();
    close();
  };
  const onAction = (kind, doc) => {
    if (kind !== "show" && kind !== "hide") return setDialog({ kind, doc });
    setFailed(false);
    adminPost(`/library/docs/${doc.id}/visibility`, { hidden: kind === "hide" }).then(reload, () => setFailed(true));
  };

  const form = FORMS[dialog?.kind];
  const doc = dialog?.doc;
  return (
    <>
      {failed && (
        <p role="alert" className="m-0 px-4 pt-4 text-danger">
          {tl.errors.other.replace("{code}", "visibility")}
        </p>
      )}
      <DevLibraryView
        lang={lang}
        t={t}
        tl={tLib}
        canEdit
        docs={data.docs}
        suggestions={data.suggestions.map((s) => ({ ...s, source: s.fileId ? "file" : s.url ? "link" : s.status === "review" ? "none" : null }))}
        onAction={onAction}
      />
      {form && (
        <DocDialog
          t={tLib}
          lang={lang}
          doc={doc}
          catalog={t}
          title={t[form.title]}
          submitLabel={t[form.submit]}
          note={t.visible}
          onSave={async (meta, file) => {
            await withUploads("cat", file ? [file] : [], ([fileId]) => form.send(doc, { ...meta, fileId }));
            await done();
          }}
          onClose={close}
        />
      )}
      {dialog?.kind === "reject" && (
        <ActionDialog
          tl={tl}
          kind="rejectDoc"
          name={doc.title}
          needReason
          danger
          onSubmit={async (reason) => {
            await adminPost(`/library/suggestions/${doc.id}/reject`, { reason });
            await done();
          }}
          onClose={close}
        />
      )}
      {dialog?.kind === "remove" && (
        <ActionDialog
          tl={tl}
          kind="removeDoc"
          name={doc.title}
          danger
          onSubmit={async () => {
            await api("DELETE", `/admin/library/docs/${doc.id}`);
            await done();
          }}
          onClose={close}
        />
      )}
    </>
  );
}
