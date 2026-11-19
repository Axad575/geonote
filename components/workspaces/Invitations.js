"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Panel, Tag } from "@/components/ui/Panel";
import { fill } from "@/lib/i18n/fill";
import { useProjects } from "@/lib/projects-store";
import { ME, fullDate, localText } from "@/lib/records";
import { useWorkspace } from "@/lib/workspace-store";
import { activeMembers, canManage, memberName, workspaceName } from "@/lib/workspaces";

// Входящие приглашения в организации: принять или отклонить.
// tw — словарь workspaces, tm — словарь команды (имена, роли)
export function IncomingInvitations({ lang, tw, tm, title, hideEmpty }) {
  const { invitations, accept, decline, switchTo } = useWorkspace();
  const router = useRouter();
  const [notice, setNotice] = useState(null); // { kind: "accepted" | "declined", id?, name }
  const [confirming, setConfirming] = useState(null);
  if (hideEmpty && !invitations.length && !notice) return null;

  return (
    <Panel title={title ?? tw.incomingTitle} action={invitations.length > 0 && <span className="text-muted">{invitations.length}</span>}>
      {notice && (
        <div
          role="status"
          className={`mb-2 flex flex-wrap items-center gap-2 rounded-[6px] border px-2.5 py-1.5 ${
            notice.kind === "accepted" ? "border-accent bg-accent-soft" : "border-border bg-bg"
          }`}
        >
          <span className="flex-1">{notice.kind === "accepted" ? fill(tw.acceptedNotice, { name: notice.name }) : tw.declinedNotice}</span>
          {notice.kind === "accepted" && (
            <button
              type="button"
              className="gn-btn gn-btn-sm"
              onClick={() => {
                switchTo(notice.id);
                router.push(`/${lang}`);
              }}
            >
              {tw.goTo} →
            </button>
          )}
        </div>
      )}

      {invitations.length === 0 ? (
        <p className="m-0 text-muted">{tw.noIncoming}</p>
      ) : (
        <ul className="m-0 list-none p-0">
          {invitations.map((inv) => {
            const name = localText(inv.workspace.name, lang);
            return (
              <li key={inv.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 border-t border-divider py-2.5 first:border-t-0">
                <span
                  aria-hidden="true"
                  className="inline-flex size-9 flex-none items-center justify-center rounded-[8px] bg-accent font-semibold text-on-accent"
                >
                  {name.replace(/[^\p{L}\p{N}]/gu, "").slice(0, 1).toUpperCase()}
                </span>
                <span className="min-w-[180px] flex-1">
                  <b>{name}</b>
                  <span className="block text-[12px] text-muted">
                    {[localText(inv.workspace.region, lang), fill(tw.membersCount, { n: inv.members })].filter(Boolean).join(" · ")}
                  </span>
                  <span className="block text-[12px] text-muted">
                    {fill(tw.inviteFrom, { who: memberName(inv.from, tm) })} · {fullDate(inv.at)}
                  </span>
                </span>
                <Tag tone="accent">{tm.roles[inv.role]}</Tag>
                {confirming === inv.id ? (
                  <span className="flex items-center gap-2">
                    <span className="text-muted">{tw.declineConfirm}</span>
                    <button type="button" className="gn-btn" onClick={() => setConfirming(null)}>
                      {tw.cancel}
                    </button>
                    <button
                      type="button"
                      className="gn-btn border-danger text-danger hover:text-danger"
                      onClick={() => {
                        decline(inv.id);
                        setConfirming(null);
                        setNotice({ kind: "declined" });
                      }}
                    >
                      {tw.decline}
                    </button>
                  </span>
                ) : (
                  <span className="flex gap-2">
                    <button type="button" className="gn-btn" onClick={() => setConfirming(inv.id)}>
                      {tw.decline}
                    </button>
                    <button
                      type="button"
                      className="gn-btn gn-btn-primary min-[900px]:min-h-8 min-[900px]:py-[5px] min-[900px]:px-3"
                      onClick={() => {
                        const id = accept(inv.id);
                        setNotice({ kind: "accepted", id, name });
                      }}
                    >
                      {tw.accept}
                    </button>
                  </span>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </Panel>
  );
}

// Подсказка в пустом пространстве: что здесь будет и с чего начать
export function WorkspaceIntro({ lang, tw }) {
  const { current, invitations, account } = useWorkspace();
  const { projects, ready } = useProjects();
  if (!ready || projects.length > 0 || !current) return null;

  const personal = current.kind === "personal";
  const manage = canManage(current, ME);

  return (
    <section className="gn-panel border-accent p-4">
      <h2 className="m-0 text-[15px] font-semibold">
        {personal ? (account?.name ? fill(tw.introWelcome, { name: account.name.split(" ")[0] }) : tw.introTitlePersonal) : fill(tw.introTitleOrg, { name: workspaceName(current, tw, lang) })}
      </h2>
      <p className="m-0 mt-1 text-muted">{personal ? tw.introTextPersonal : tw.introTextOrg}</p>
      <div className="mt-3 flex flex-wrap gap-2">
        <Link href={`/${lang}/projects/new`} className="gn-btn gn-btn-primary hover:no-underline min-[900px]:min-h-8 min-[900px]:py-[5px] min-[900px]:px-3">
          + {tw.introNewProject}
        </Link>
        {manage && (
          <Link href={`/${lang}/settings#team`} className="gn-btn hover:no-underline">
            {tw.introInvite}
          </Link>
        )}
        {invitations.length > 0 && (
          <Link href={`/${lang}/settings#invites`} className="gn-btn hover:no-underline">
            {fill(tw.introInvites, { n: invitations.length })}
          </Link>
        )}
      </div>
    </section>
  );
}

// Карточка текущего пространства на главной: название, участники, приглашение
export function WorkspaceCard({ lang, tw, tm }) {
  const { current, role } = useWorkspace();
  if (!current) return null;
  const members = activeMembers(current).length;
  const pending = current.members.length - members;
  return (
    <Panel title={workspaceName(current, tw, lang)}>
      <p className="m-0 text-muted">
        {current.kind === "personal" ? tw.personalShort : localText(current.region, lang)}
      </p>
      <p className="m-0 mt-1 text-muted">
        {fill(tw.membersCount, { n: members })}
        {pending > 0 && ` · ${fill(tw.pendingCount, { n: pending })}`} · {tm.roles[role]}
      </p>
      {canManage(current, ME) && (
        <Link href={`/${lang}/settings#team`} className="gn-btn mt-2 hover:no-underline">
          {tw.inviteColleagues}
        </Link>
      )}
    </Panel>
  );
}
