"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useRef, useState, useSyncExternalStore } from "react";
import { PageHeader, Panel, ProgressBar, Tag } from "@/components/ui/Panel";
import { remember, swapLocale } from "@/components/LanguageSwitcher";
import { setTheme, useTheme } from "@/components/ThemeToggle";
import { COORD_FORMATS, useCoordFormat } from "@/lib/coord-format-store";
import { coordText } from "@/lib/geo";
import { localeNames, locales } from "@/lib/i18n/config";
import { fill } from "@/lib/i18n/fill";
import { IncomingInvitations } from "@/components/workspaces/Invitations";
import { ME, localText } from "@/lib/records";
import { useMemberAvatar, useMemberName, useWorkspace } from "@/lib/workspace-store";
import { Avatar } from "@/components/ui/Avatar";
import { AvatarEditor } from "@/components/settings/AvatarEditor";
import { AVATAR_SOURCE_MAX_MB, checkAvatarFile } from "@/lib/avatar";
import { INVITABLE_ROLES, canManage, workspaceName } from "@/lib/workspaces";

const SECTIONS = ["profile", "appearance", "notifications", "organization", "team", "invites", "plan"];

// Раздел хранится в адресе (#team), чтобы на него можно было дать ссылку
function subscribeHash(cb) {
  window.addEventListener("hashchange", cb);
  return () => window.removeEventListener("hashchange", cb);
}
function useSection() {
  const hash = useSyncExternalStore(subscribeHash, () => location.hash.slice(1), () => "");
  return SECTIONS.includes(hash) ? hash : "profile";
}

// Фото профиля: выбор файла (кнопкой или перетаскиванием на аватар) → обрезка в
// диалоге → загрузка. Применяется сразу, без кнопки «Сохранить» формы профиля.
function ProfilePhoto({ t, closeLabel }) {
  const { account, ready, setAvatar, removeAvatar } = useWorkspace();
  const input = useRef(null);
  const [file, setFile] = useState(null);
  const [msg, setMsg] = useState(null); // { tone: "ok" | "error", text }
  const [over, setOver] = useState(false);
  const [busy, setBusy] = useState(false);
  const has = Boolean(account?.avatar);

  function pick(f) {
    const err = checkAvatarFile(f);
    if (err) return setMsg({ tone: "error", text: fill(t.errors[err], { mb: AVATAR_SOURCE_MAX_MB }) });
    setMsg(null);
    setFile(f);
  }

  async function remove() {
    setBusy(true);
    try {
      await removeAvatar();
      setMsg({ tone: "ok", text: t.removed });
    } catch {
      setMsg({ tone: "error", text: t.errors.save });
    }
    setBusy(false);
  }

  return (
    <div className="flex items-center gap-3">
      <button
        type="button"
        aria-label={has ? t.change : t.upload}
        disabled={!ready}
        onClick={() => input.current?.click()}
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setOver(false);
          pick(e.dataTransfer.files?.[0]);
        }}
        className={`group relative flex-none cursor-pointer rounded-full border-0 bg-transparent p-0 ${over ? "outline-2 outline-offset-2 outline-accent" : ""}`}
      >
        <Avatar avatar={account?.avatar} name={account?.name} email={account?.email} size={64} />
        <span
          aria-hidden="true"
          className="absolute inset-0 flex items-center justify-center rounded-full bg-black/45 text-white opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100"
        >
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2zM12 17a4 4 0 1 0 0-8 4 4 0 0 0 0 8z" />
          </svg>
        </span>
      </button>
      <div className="flex min-w-0 flex-col gap-1.5">
        <div className="flex flex-wrap gap-2">
          <button type="button" className="gn-btn" disabled={!ready || busy} onClick={() => input.current?.click()}>
            {has ? t.change : t.upload}
          </button>
          {has && (
            <button type="button" className="gn-btn gn-btn-ghost" disabled={busy} onClick={remove}>
              {t.remove}
            </button>
          )}
        </div>
        {msg ? (
          <span role={msg.tone === "error" ? "alert" : "status"} className={msg.tone === "error" ? "text-danger" : "text-accent"}>
            {msg.tone === "ok" && "✓ "}
            {msg.text}
          </span>
        ) : (
          <span className="text-[11px] text-muted">{fill(t.hint, { mb: AVATAR_SOURCE_MAX_MB })}</span>
        )}
      </div>
      <input
        ref={input}
        type="file"
        accept="image/jpeg,image/png,image/webp,image/gif,image/avif,image/heic,image/heif"
        hidden
        onChange={(e) => {
          pick(e.target.files?.[0]);
          e.target.value = ""; // чтобы тот же файл можно было выбрать снова
        }}
      />
      {file && (
        <AvatarEditor
          t={t}
          file={file}
          closeLabel={closeLabel}
          onClose={() => setFile(null)}
          onSave={async (out) => {
            await setAvatar(out);
            setFile(null);
            setMsg({ tone: "ok", text: t.saved });
          }}
        />
      )}
    </div>
  );
}

const PROFILE_KEYS = ["name", "position", "phone", "bio"];
const profileOf = (account) => Object.fromEntries(PROFILE_KEYS.map((k) => [k, account?.[k] ?? ""]));

// Поля профиля: заполняются из аккаунта, когда он загрузится (key — форма
// создаётся заново с новыми значениями). Email только для чтения.
function ProfileFields({ t }) {
  const { account, ready } = useWorkspace();
  return <ProfileForm key={ready ? account?.email ?? "-" : "loading"} t={t} account={account} ready={ready} />;
}

function ProfileForm({ t, account, ready }) {
  const p = t.profile;
  const { updateProfile } = useWorkspace();
  const initial = profileOf(account);
  const [v, setV] = useState(initial);
  const [status, setStatus] = useState(null); // null | "saving" | "saved" | текст ошибки
  const dirty = PROFILE_KEYS.some((k) => v[k] !== initial[k]);
  const bind = (k) => ({
    name: k,
    value: v[k],
    disabled: !ready,
    onChange: (e) => {
      setV((s) => ({ ...s, [k]: e.target.value }));
      setStatus(null);
    },
  });

  async function submit(e) {
    e.preventDefault();
    const patch = Object.fromEntries(PROFILE_KEYS.map((k) => [k, v[k].trim()]));
    if (!patch.name) return setStatus(p.errors.nameRequired);
    setStatus("saving");
    try {
      await updateProfile(patch);
      setV(patch);
      setStatus("saved");
    } catch {
      setStatus(p.errors.save);
    }
  }

  const error = status && !["saving", "saved"].includes(status) ? status : null;
  return (
    <form className="flex flex-col gap-3" onSubmit={submit} noValidate>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={p.name}>
          <input className="gn-input" autoComplete="name" placeholder={p.name} aria-invalid={error === p.errors.nameRequired || undefined} {...bind("name")} />
        </Field>
        <Field label={p.position}>
          <input className="gn-input" placeholder={p.positionPlaceholder} {...bind("position")} />
        </Field>
        <Field label={p.email} hint={p.emailHint}>
          <input className="gn-input text-muted" type="email" name="email" value={account?.email ?? ""} readOnly disabled={!ready} />
        </Field>
        <Field label={p.phone}>
          <input className="gn-input" type="tel" autoComplete="tel" placeholder="+998 90 123-45-67" {...bind("phone")} />
        </Field>
      </div>
      <Field label={p.bio}>
        <textarea className="gn-input h-[72px] resize-y" placeholder={p.bioPlaceholder} {...bind("bio")} />
      </Field>
      <div className="flex items-center gap-3 border-t border-divider pt-3">
        <button
          type="submit"
          disabled={!ready || !dirty || status === "saving"}
          className="gn-btn gn-btn-primary min-[900px]:min-h-8 min-[900px]:py-[5px] min-[900px]:px-3"
        >
          {t.save}
        </button>
        {status === "saved" && (
          <span role="status" className="text-accent">
            ✓ {t.saved}
          </span>
        )}
        {error && (
          <span role="alert" className="text-danger">
            {error}
          </span>
        )}
      </div>
    </form>
  );
}

// Кнопка «Сохранить» с подтверждением рядом
function SaveRow({ t }) {
  const [saved, setSaved] = useState(false);
  return (
    <div className="flex items-center gap-3 border-t border-divider pt-3">
      <button
        type="submit"
        className="gn-btn gn-btn-primary min-[900px]:min-h-8 min-[900px]:py-[5px] min-[900px]:px-3"
        onClick={() => setSaved(true)}
      >
        {t.save}
      </button>
      {saved && (
        <span role="status" className="text-accent">
          ✓ {t.saved}
        </span>
      )}
    </div>
  );
}

function Field({ label, hint, children }) {
  return (
    <label className="gn-label">
      <span>{label}</span>
      {children}
      {hint && <span className="text-[11px] text-muted">{hint}</span>}
    </label>
  );
}

// Форма-заглушка: сохранение пока только показывает подтверждение
function DemoForm({ children, className = "" }) {
  return (
    <form className={`flex flex-col gap-3 ${className}`} onSubmit={(e) => e.preventDefault()}>
      {children}
    </form>
  );
}

export function SettingsView({ lang, t, tw, usage }) {
  const section = useSection();

  return (
    <div className="flex flex-1 flex-col">
      <div className="px-4 pt-4">
        <PageHeader title={t.title} />
      </div>

      <div className="grid flex-1 items-start gap-4 p-4 lg:grid-cols-[200px_minmax(0,760px)]">
        <nav aria-label={t.title} className="flex gap-1 overflow-x-auto lg:sticky lg:top-16 lg:flex-col">
          {SECTIONS.map((s) => (
            <a
              key={s}
              href={`#${s}`}
              aria-current={section === s ? "page" : undefined}
              className={`whitespace-nowrap rounded-[6px] px-2 py-[7px] text-text hover:bg-surface hover:no-underline ${
                section === s ? "bg-accent-soft font-semibold hover:bg-accent-soft" : ""
              }`}
            >
              {t.sections[s]}
            </a>
          ))}
        </nav>

        <div className="flex min-w-0 flex-col gap-3">
          {section === "profile" && <ProfileSection t={t} />}
          {section === "appearance" && <AppearanceSection lang={lang} t={t} />}
          {section === "notifications" && <NotificationsSection t={t} />}
          {section === "organization" && <OrganizationSection lang={lang} t={t} tw={tw} />}
          {section === "team" && <TeamSection lang={lang} t={t} tw={tw} />}
          {section === "invites" && <IncomingInvitations lang={lang} tw={tw} tm={t.team} />}
          {section === "plan" && <PlanSection t={t} usage={usage} />}
        </div>
      </div>
    </div>
  );
}

function ProfileSection({ t }) {
  const p = t.profile;
  return (
    <>
      <Panel title={p.title}>
        <div className="flex flex-col gap-3">
          <ProfilePhoto t={p.photo} closeLabel={t.close} />
          <ProfileFields t={t} />
        </div>
      </Panel>

      <Panel title={p.passwordTitle}>
        <DemoForm>
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label={p.currentPassword}>
              <input className="gn-input" type="password" autoComplete="current-password" />
            </Field>
            <Field label={p.newPassword} hint={p.passwordHint}>
              <input className="gn-input" type="password" autoComplete="new-password" />
            </Field>
            <Field label={p.confirmPassword}>
              <input className="gn-input" type="password" autoComplete="new-password" />
            </Field>
          </div>
          <SaveRow t={t} />
        </DemoForm>
      </Panel>
    </>
  );
}

function ChoiceCard({ checked, onSelect, title, text, name }) {
  return (
    <label
      className={`flex cursor-pointer items-start gap-2 rounded-panel border p-3 ${
        checked ? "border-accent bg-accent-soft" : "border-border hover:bg-bg"
      }`}
    >
      <input type="radio" name={name} checked={checked} onChange={onSelect} className="mt-0.5 accent-accent" />
      <span>
        <b>{title}</b>
        {text && <span className="block text-muted">{text}</span>}
      </span>
    </label>
  );
}

function AppearanceSection({ lang, t }) {
  const a = t.appearance;
  const theme = useTheme();
  const pathname = usePathname();
  const [coordFormat, setCoordFormat] = useCoordFormat();

  return (
    <>
      <Panel title={a.theme}>
        <div className="grid gap-2 sm:grid-cols-3">
          {["system", "light", "dark"].map((v) => (
            <ChoiceCard
              key={v}
              name="theme"
              checked={theme === v}
              onSelect={() => setTheme(v)}
              title={a.themes[v]}
              text={a.themeHints[v]}
            />
          ))}
        </div>
      </Panel>

      <Panel title={a.language}>
        <p className="m-0 mb-2 text-muted">{a.languageHint}</p>
        <div className="grid gap-2 sm:grid-cols-3">
          {locales.map((l) => (
            <Link
              key={l}
              href={`${swapLocale(pathname, l)}#appearance`}
              lang={l}
              hrefLang={l}
              aria-current={l === lang ? "true" : undefined}
              onClick={() => remember(l)}
              className={`flex items-center gap-2 rounded-panel border p-3 text-text hover:no-underline ${
                l === lang ? "border-accent bg-accent-soft font-semibold" : "border-border hover:bg-bg"
              }`}
            >
              <span
                aria-hidden="true"
                className={`size-3.5 flex-none rounded-full border ${l === lang ? "border-[4px] border-accent" : "border-muted"}`}
              />
              {localeNames[l]}
            </Link>
          ))}
        </div>
      </Panel>

      <Panel title={a.coords}>
        <p className="m-0 mb-2 text-muted">{a.coordsHint}</p>
        <div className="grid gap-2 sm:grid-cols-3">
          {COORD_FORMATS.map((v) => (
            <ChoiceCard
              key={v}
              name="coord-format"
              checked={coordFormat === v}
              onSelect={() => setCoordFormat(v)}
              title={a.coordFormats[v]}
              text={<span className="tabular-nums">{coordText(SAMPLE_POINT.lat, SAMPLE_POINT.lon, v)}</span>}
            />
          ))}
        </div>
      </Panel>
    </>
  );
}

// Пример для карточек формата координат (Ташкент)
const SAMPLE_POINT = { lat: 41.31234, lon: 69.24012 };

function NotificationsSection({ t }) {
  const n = t.notifications;
  const [state, setState] = useState({ records: true, tickets: true, invites: true, news: false, digest: true });

  return (
    <Panel title={n.title}>
      <DemoForm className="!gap-0">
        {Object.keys(state).map((k) => (
          <label key={k} className="flex cursor-pointer items-center gap-3 border-t border-divider py-2.5 first:border-t-0">
            <span className="flex-1">
              <b>{n.items[k].title}</b>
              <span className="block text-muted">{n.items[k].text}</span>
            </span>
            <input
              type="checkbox"
              role="switch"
              className="gn-switch"
              checked={state[k]}
              onChange={() => setState((s) => ({ ...s, [k]: !s[k] }))}
            />
          </label>
        ))}
        <SaveRow t={t} />
      </DemoForm>
    </Panel>
  );
}

// Настройки текущего пространства: название, регион, описание; выход и удаление.
// key — чтобы при переключении пространства поля формы заполнились заново
function OrganizationSection(props) {
  const { current } = useWorkspace();
  return <OrganizationForm key={current.id} {...props} />;
}

function OrganizationForm({ lang, t, tw }) {
  const o = t.organization;
  const { current, role, updateWorkspace, removeWorkspace } = useWorkspace();
  const personal = current.kind === "personal";
  const manage = canManage(current, ME);
  const [v, setV] = useState(() => ({
    name: localText(current.name, lang),
    region: localText(current.region, lang),
    description: localText(current.description, lang),
  }));
  const [saved, setSaved] = useState(false);
  const [confirm, setConfirm] = useState(null); // "leave" | "delete"
  const bind = (k) => ({
    value: v[k],
    onChange: (e) => {
      setV((s) => ({ ...s, [k]: e.target.value }));
      setSaved(false);
    },
  });
  const wsLabel = workspaceName(current, tw, lang);

  return (
    <>
      <Panel title={wsLabel} action={<Tag tone="accent">{fill(tw.yourRole, { role: t.team.roles[role] })}</Tag>}>
        <form
          className="flex flex-col gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            updateWorkspace(current.id, {
              ...(personal ? {} : { name: v.name.trim() || current.name }),
              region: v.region.trim(),
              description: v.description.trim(),
            });
            setSaved(true);
          }}
        >
          {personal && <p className="m-0 rounded-[6px] bg-bg px-2.5 py-2 text-muted">{tw.personalHint}</p>}
          <div className="grid gap-3 sm:grid-cols-2">
            {!personal && (
              <Field label={o.name}>
                <input className="gn-input" placeholder={o.namePlaceholder} disabled={!manage} {...bind("name")} />
              </Field>
            )}
            <Field label={o.region}>
              <input className="gn-input" placeholder={o.regionPlaceholder} disabled={!manage} {...bind("region")} />
            </Field>
          </div>
          <Field label={o.description}>
            <textarea className="gn-input h-[72px] resize-y" placeholder={o.descriptionPlaceholder} disabled={!manage} {...bind("description")} />
          </Field>
          {manage && (
            <div className="flex items-center gap-3 border-t border-divider pt-3">
              <button type="submit" className="gn-btn gn-btn-primary min-[900px]:min-h-8 min-[900px]:py-[5px] min-[900px]:px-3">
                {t.save}
              </button>
              {saved && (
                <span role="status" className="text-accent">
                  ✓ {t.saved}
                </span>
              )}
            </div>
          )}
        </form>
      </Panel>

      {!personal && (
        <section className="gn-panel border-danger p-3">
          <h2 className="m-0 mb-1.5 text-[13px] font-semibold text-danger">{o.dangerTitle}</h2>
          {role === "owner" ? (
            <DangerRow
              text={confirm === "delete" ? fill(tw.deleteConfirm, { name: wsLabel }) : o.deleteText}
              label={o.delete}
              confirming={confirm === "delete"}
              onAsk={() => setConfirm("delete")}
              onCancel={() => setConfirm(null)}
              onConfirm={() => removeWorkspace(current.id)}
              cancel={tw.cancel}
            />
          ) : (
            <DangerRow
              text={confirm === "leave" ? fill(tw.leaveConfirm, { name: wsLabel }) : o.leaveText}
              label={o.leave}
              confirming={confirm === "leave"}
              onAsk={() => setConfirm("leave")}
              onCancel={() => setConfirm(null)}
              onConfirm={() => removeWorkspace(current.id)}
              cancel={tw.cancel}
            />
          )}
        </section>
      )}
    </>
  );
}

function DangerRow({ text, label, confirming, onAsk, onCancel, onConfirm, cancel }) {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <p className="m-0 min-w-[240px] flex-1 text-muted">{text}</p>
      {confirming ? (
        <>
          <button type="button" className="gn-btn" onClick={onCancel}>
            {cancel}
          </button>
          <button
            type="button"
            className="gn-btn border-danger bg-danger font-semibold text-white hover:bg-danger hover:text-white"
            onClick={onConfirm}
            autoFocus
          >
            {label}
          </button>
        </>
      ) : (
        <button type="button" className="gn-btn !border-danger !text-danger" onClick={onAsk}>
          {label}
        </button>
      )}
    </div>
  );
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// Участники текущего пространства и отправка приглашений по email
function TeamSection({ lang, t, tw }) {
  const m = t.team;
  const { current, invite, removeMember, setRole } = useWorkspace();
  const nameOf = useMemberName(m);
  const avatarOf = useMemberAvatar();
  const manage = canManage(current, ME);
  const [email, setEmail] = useState("");
  const [role, setRoleValue] = useState("member");
  const [error, setError] = useState("");
  const [sent, setSent] = useState("");
  const members = current.members;

  function submit(e) {
    e.preventDefault();
    const value = email.trim().toLowerCase();
    if (!EMAIL_RE.test(value)) return setError(m.errEmail);
    // TODO: отправить приглашение через API (письмо со ссылкой)
    if (!invite(current.id, value, role)) return setError(tw.errExists);
    setError("");
    setSent(fill(tw.inviteSent, { email: value }));
    setEmail("");
  }

  return (
    <>
      <Panel title={fill(tw.inviteTo, { name: workspaceName(current, tw, lang) })}>
        {manage ? (
          <>
            <form className="flex flex-wrap items-start gap-2" onSubmit={submit} noValidate>
              <input
                type="email"
                className="gn-input min-w-[220px] flex-1"
                aria-label={m.email}
                placeholder={m.emailPlaceholder}
                value={email}
                onChange={(e) => {
                  setEmail(e.target.value);
                  setSent("");
                }}
                aria-invalid={Boolean(error) || undefined}
              />
              <select className="gn-input !w-auto" aria-label={m.role} value={role} onChange={(e) => setRoleValue(e.target.value)}>
                {INVITABLE_ROLES.map((r) => (
                  <option key={r} value={r}>
                    {m.roles[r]}
                  </option>
                ))}
              </select>
              <button type="submit" className="gn-btn gn-btn-primary min-[900px]:min-h-8 min-[900px]:py-[5px] min-[900px]:px-3">
                {m.invite}
              </button>
            </form>
            {error && (
              <p role="alert" className="m-0 mt-2 text-danger">
                {error}
              </p>
            )}
            {sent && (
              <p role="status" className="m-0 mt-2 text-accent">
                ✓ {sent}
              </p>
            )}
            <p className="m-0 mt-2 text-[11px] text-muted">{current.kind === "personal" ? tw.personalInviteHint : m.rolesHint}</p>
          </>
        ) : (
          <p className="m-0 text-muted">{tw.noRights}</p>
        )}
      </Panel>

      <Panel title={fill(m.title, { n: members.length })}>
        <div className="overflow-x-auto">
          <table className="gn-table min-w-[560px] [&_tbody_tr]:cursor-default">
            <thead>
              <tr>
                <th scope="col">{m.member}</th>
                <th scope="col">{m.role}</th>
                <th scope="col">{m.status}</th>
                <th scope="col">
                  <span className="sr-only">{m.actions}</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {members.map((x) => {
                const me = x.id === ME;
                const label = nameOf(x.id);
                return (
                  <tr key={x.id}>
                    <td>
                      <span className="flex items-center gap-2">
                        <Avatar avatar={avatarOf(x.id)} name={label} email={x.email ?? (me ? undefined : x.id)} size={28} />
                        <span>
                          <b>{label}</b>
                          {me && <span className="text-muted"> · {m.you}</span>}
                          {x.status === "invited" && <span className="block text-muted">{m.pendingInvite}</span>}
                        </span>
                      </span>
                    </td>
                    <td>
                      {x.role === "owner" || me || !manage ? (
                        m.roles[x.role]
                      ) : (
                        <select
                          className="gn-input !w-auto !min-h-7 !py-0.5"
                          aria-label={`${m.role}: ${label}`}
                          value={x.role}
                          onChange={(e) => setRole(current.id, x.id, e.target.value)}
                        >
                          {INVITABLE_ROLES.map((r) => (
                            <option key={r} value={r}>
                              {m.roles[r]}
                            </option>
                          ))}
                        </select>
                      )}
                    </td>
                    <td>
                      <Tag tone={x.status === "active" ? "accent" : undefined}>{m.statuses[x.status]}</Tag>
                    </td>
                    <td className="text-right">
                      {manage && !me && x.role !== "owner" && (
                        <button
                          type="button"
                          className="gn-btn gn-btn-ghost !min-h-7 !py-0.5 text-danger"
                          onClick={() => removeMember(current.id, x.id)}
                        >
                          {x.status === "invited" ? m.cancelInvite : m.remove}
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Panel>
    </>
  );
}

const PLANS = ["free", "pro", "org"];

function PlanSection({ t, usage }) {
  const p = t.plan;
  const current = "free";

  return (
    <>
      <Panel title={p.usageTitle} action={<Tag tone="accent">{fill(p.current, { plan: p.plans.free.name })}</Tag>}>
        <ul className="m-0 grid list-none gap-4 p-0 sm:grid-cols-3">
          {Object.entries(usage).map(([k, u]) => (
            <li key={k}>
              <span className="text-muted">{p.usage[k]}</span>
              <ProgressBar value={(u.used / u.limit) * 100} />
              <span className="tabular-nums">
                {fill(k === "storage" ? p.ofGb : p.of, { used: u.used, limit: u.limit })}
              </span>
            </li>
          ))}
        </ul>
      </Panel>

      <div className="grid gap-3 md:grid-cols-3">
        {PLANS.map((id) => {
          const plan = p.plans[id];
          const isCurrent = id === current;
          return (
            <section key={id} className={`gn-panel flex flex-col gap-2 p-3 ${isCurrent ? "!border-accent" : ""}`}>
              <div className="flex items-center gap-2">
                <h2 className="m-0 flex-1 text-[15px] font-semibold">{plan.name}</h2>
                {isCurrent && <Tag tone="accent">{p.currentBadge}</Tag>}
              </div>
              <p className="m-0 text-lg font-semibold">{plan.price}</p>
              <p className="m-0 text-muted">{plan.text}</p>
              <ul className="m-0 flex flex-1 flex-col gap-1 pl-4">
                {plan.features.map((f) => (
                  <li key={f}>{f}</li>
                ))}
              </ul>
              <button
                type="button"
                disabled={isCurrent}
                className={`gn-btn ${id === "pro" ? "gn-btn-primary min-[900px]:min-h-8 min-[900px]:py-[5px]" : ""}`}
              >
                {isCurrent ? p.currentBadge : id === "org" ? p.contact : p.upgrade}
              </button>
            </section>
          );
        })}
      </div>
    </>
  );
}
