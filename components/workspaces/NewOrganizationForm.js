"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { FormError } from "@/components/auth/FormError";
import { Panel } from "@/components/ui/Panel";
import { fill } from "@/lib/i18n/fill";
import { useWorkspace } from "@/lib/workspace-store";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// Создание организации: название, регион, описание и сразу приглашения коллегам.
// tw — словарь workspaces, to — settings.organization (подписи полей)
export function NewOrganizationForm({ lang, tw, to }) {
  const { createOrg } = useWorkspace();
  const router = useRouter();
  const [v, setV] = useState({ name: "", region: "", description: "", invites: "" });
  const [error, setError] = useState(null);
  const bind = (k) => ({ value: v[k], onChange: (e) => setV((s) => ({ ...s, [k]: e.target.value })) });

  const emails = [...new Set(v.invites.split(/[\s,;]+/).map((x) => x.trim().toLowerCase()).filter(Boolean))];
  const bad = emails.filter((x) => !EMAIL_RE.test(x));

  function submit(e) {
    e.preventDefault();
    if (!v.name.trim()) return setError(tw.errName);
    if (bad.length) return setError(fill(tw.errEmails, { list: bad.join(", ") }));
    createOrg({ name: v.name.trim(), region: v.region.trim(), description: v.description.trim(), invites: emails });
    // Новая организация становится текущей — открываем команду, чтобы было видно приглашённых
    router.push(`/${lang}/settings#team`);
  }

  return (
    <div className="flex flex-1 flex-col items-start gap-3 p-4 lg:flex-row">
      <form onSubmit={submit} noValidate className="flex w-full min-w-0 max-w-[760px] flex-1 flex-col gap-3">
        <h1 className="m-0 text-xl font-semibold">{tw.newOrgTitle}</h1>
        <Panel title={tw.basics}>
          <div className="flex flex-col gap-3">
            <label className="gn-label">
              <span>{to.name} *</span>
              <input className="gn-input" placeholder={tw.namePlaceholder} autoFocus aria-invalid={(error === tw.errName) || undefined} {...bind("name")} />
            </label>
            <label className="gn-label">
              <span>{to.region}</span>
              <input className="gn-input" placeholder={to.regionPlaceholder} {...bind("region")} />
            </label>
            <label className="gn-label">
              <span>{to.description}</span>
              <textarea className="gn-input h-[72px] resize-y" placeholder={to.descriptionPlaceholder} {...bind("description")} />
            </label>
          </div>
        </Panel>
        <Panel title={tw.invitesTitle}>
          <textarea className="gn-input h-[72px] resize-y" aria-label={tw.invitesTitle} placeholder={tw.invitesPlaceholder} {...bind("invites")} />
          <p className="m-0 mt-1.5 text-[12px] text-muted">
            {emails.length ? fill(tw.invitesCount, { n: emails.length }) : tw.invitesHint}
          </p>
        </Panel>
        <FormError>{error}</FormError>
        <div className="gn-panel flex items-center gap-2 p-3">
          <Link href={`/${lang}`} className="gn-btn hover:no-underline">
            {tw.cancel}
          </Link>
          <span className="flex-1" />
          <button type="submit" className="gn-btn gn-btn-primary min-[900px]:min-h-8 min-[900px]:py-[5px] min-[900px]:px-3">
            {tw.create}
          </button>
        </div>
      </form>
      <aside className="flex w-full flex-none flex-col gap-3 lg:w-[300px]">
        <Panel title={tw.whatTitle}>
          <ul className="m-0 list-none p-0">
            {tw.whatItems.map((x) => (
              <li key={x} className="border-t border-divider py-[7px] text-muted">
                {x}
              </li>
            ))}
          </ul>
        </Panel>
      </aside>
    </div>
  );
}
