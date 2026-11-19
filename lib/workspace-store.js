"use client";

import { createContext, useCallback, useContext, useMemo, useSyncExternalStore } from "react";
import { seedForNewAccount, workspaceFromInvitation, workspaceSeed } from "./demo-data";
import { ME } from "./records";
import { activeMembers, memberName, myRole } from "./workspaces";

// Пространства пользователя, текущее пространство, входящие приглашения и аккаунт.
// Пока нет бэкенда — демо-состояние + изменения в localStorage. Заменить на API.

const KEY = "gn-workspaces-v1";
const Ctx = createContext(null);

let saved; // undefined — ещё не читали, null — пусто, объект — сохранённое состояние
const listeners = new Set();

function readSaved() {
  if (saved === undefined) {
    try {
      const v = JSON.parse(localStorage.getItem(KEY) || "null");
      saved = v && Array.isArray(v.workspaces) ? v : null;
    } catch {
      saved = null;
    }
  }
  return saved;
}

function writeSaved(state) {
  saved = state;
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
  } catch {}
  listeners.forEach((l) => l());
}

function subscribe(cb) {
  listeners.add(cb);
  const onStorage = (e) => {
    if (e.key === KEY) {
      saved = undefined;
      cb();
    }
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(cb);
    window.removeEventListener("storage", onStorage);
  };
}

const noop = () => () => {};
const mapWs = (id, fn) => (s) => ({ ...s, workspaces: s.workspaces.map((w) => (w.id === id ? fn(w) : w)) });
const personalOf = (s) => s.workspaces.find((w) => w.kind === "personal")?.id;
const uid = (p) => `${p}-${Date.now().toString(36)}`;

// Для страниц входа и регистрации — там нет провайдера, пишем состояние напрямую.
// Регистрация: новый аккаунт начинает с личного пространства (и демо-приглашений).
export function registerAccount(account) {
  writeSaved(seedForNewAccount(account, uid("personal")));
}

// Вход: запоминаем email; пространства остаются как были
export function loginAccount(email) {
  const s = readSaved() ?? workspaceSeed;
  writeSaved({ ...s, account: { name: s.account?.name ?? "", email } });
}

export function WorkspaceProvider({ children }) {
  const stored = useSyncExternalStore(subscribe, readSaved, () => null);
  const ready = useSyncExternalStore(noop, () => true, () => false);
  const state = stored ?? workspaceSeed;

  const change = useCallback((fn) => writeSaved(fn(readSaved() ?? workspaceSeed)), []);

  const actions = useMemo(
    () => ({
      switchTo: (id) => change((s) => ({ ...s, current: id })),

      createOrg: ({ name, region, description, invites = [] }) => {
        const id = uid("org");
        change((s) => ({
          ...s,
          current: id,
          workspaces: [
            ...s.workspaces,
            {
              id,
              kind: "org",
              name,
              region,
              description,
              members: [
                { id: ME, role: "owner", status: "active" },
                ...invites.map((email) => ({ id: email, email, role: "member", status: "invited" })),
              ],
            },
          ],
        }));
        return id;
      },

      updateWorkspace: (id, patch) => change(mapWs(id, (w) => ({ ...w, ...patch }))),

      // Удалить (владелец) или покинуть пространство — попадаем в личное
      removeWorkspace: (id) =>
        change((s) => {
          const workspaces = s.workspaces.filter((w) => w.id !== id);
          return { ...s, workspaces, current: s.current === id ? personalOf(s) : s.current };
        }),

      // Возвращает false, если такой участник уже есть
      invite: (wsId, email, role) => {
        const ws = (readSaved() ?? workspaceSeed).workspaces.find((w) => w.id === wsId);
        if (ws?.members.some((m) => m.id === email || m.email === email)) return false;
        change(mapWs(wsId, (w) => ({ ...w, members: [...w.members, { id: email, email, role, status: "invited" }] })));
        return true;
      },

      removeMember: (wsId, memberId) => change(mapWs(wsId, (w) => ({ ...w, members: w.members.filter((m) => m.id !== memberId) }))),

      setRole: (wsId, memberId, role) =>
        change(mapWs(wsId, (w) => ({ ...w, members: w.members.map((m) => (m.id === memberId ? { ...m, role } : m)) }))),

      // Принять приглашение: пространство добавляется в список, приглашение исчезает
      accept: (invId) => {
        let wsId = null;
        change((s) => {
          const inv = s.invitations.find((x) => x.id === invId);
          if (!inv) return s;
          wsId = inv.workspace.id;
          const exists = s.workspaces.some((w) => w.id === wsId);
          return {
            ...s,
            workspaces: exists ? s.workspaces : [...s.workspaces, workspaceFromInvitation(inv)],
            invitations: s.invitations.filter((x) => x.id !== invId),
          };
        });
        return wsId;
      },

      decline: (invId) => change((s) => ({ ...s, invitations: s.invitations.filter((x) => x.id !== invId) })),

    }),
    [change]
  );

  const current = state.workspaces.find((w) => w.id === state.current) ?? state.workspaces[0];
  const value = useMemo(
    () => ({
      ...actions,
      ready,
      account: state.account,
      workspaces: state.workspaces,
      invitations: state.invitations,
      current,
      role: myRole(current, ME),
      team: activeMembers(current).map((m) => ({ ...m, me: m.id === ME })),
    }),
    [state, current, actions, ready]
  );

  return <Ctx value={value}>{children}</Ctx>;
}

// Имя участника; для себя — имя из аккаунта, если оно известно
export function useMemberName(tm) {
  const { account } = useWorkspace();
  return (id) => (id === ME && account?.name ? account.name : memberName(id, tm));
}

export function useWorkspace() {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error("useWorkspace: нет WorkspaceProvider выше по дереву");
  return ctx;
}
