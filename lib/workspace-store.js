"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useSyncExternalStore } from "react";
import { API_MODE, api, getBoot, reloadBoot, setBoot, setCurrentWorkspace, subscribeBoot, useBootReady } from "./api/client";
import { deleteFile, putFile } from "./file-store";
import { seedForNewAccount, workspaceFromInvitation, workspaceSeed } from "./demo-data";
import { ME } from "./records";
import { activeMembers, memberName, myRole } from "./workspaces";

// Пространства пользователя, текущее пространство, входящие приглашения и аккаунт.
// Демо-режим — демо-состояние + изменения в localStorage. Режим сервера — данные из
// /bootstrap (lib/api/client), действия — запросы к API; текущее пространство
// запоминается в браузере.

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
  if (API_MODE) return;
  writeSaved(seedForNewAccount(account, uid("personal")));
}

// Вход: запоминаем email; пространства остаются как были
export function loginAccount(email) {
  if (API_MODE) return;
  const s = readSaved() ?? workspaceSeed;
  // Фото и поля профиля остаются, только если входит тот же человек
  const same = s.account?.email === email;
  writeSaved({ ...s, account: same ? { ...s.account, email } : { name: s.account?.name ?? "", email } });
}

// ---------- Режим сервера ----------

const CURRENT_KEY = "gn-workspace-current";
let currentId; // undefined — ещё не читали
const currentListeners = new Set();

function readCurrent() {
  if (currentId === undefined) {
    try {
      currentId = localStorage.getItem(CURRENT_KEY);
    } catch {
      currentId = null;
    }
  }
  return currentId;
}

function writeCurrent(id) {
  currentId = id;
  try {
    localStorage.setItem(CURRENT_KEY, id);
  } catch {}
  currentListeners.forEach((l) => l());
}

function subscribeApi(cb) {
  currentListeners.add(cb);
  const off = subscribeBoot(cb);
  return () => {
    currentListeners.delete(cb);
    off();
  };
}

// Пока данные загружаются — пустое личное пространство (страницы показывают загрузку)
const LOADING = {
  account: null,
  current: "loading",
  workspaces: [{ id: "loading", kind: "personal", name: "", region: "", description: "", members: [{ id: ME, role: "owner", status: "active" }] }],
  invitations: [],
};

// Состояние в той же форме, что в демо-режиме; тот же объект, пока ничего не менялось
let apiState = { boot: null, current: null, value: LOADING };
function readApi() {
  const b = getBoot();
  if (!b || b.error) return LOADING;
  const cur = readCurrent();
  if (apiState.boot !== b || apiState.current !== cur) {
    const personal = b.workspaces.find((w) => w.kind === "personal")?.id;
    apiState = {
      boot: b,
      current: cur,
      value: {
        account: {
          name: b.user.name,
          email: b.user.email,
          avatar: b.user.avatar ?? null,
          position: b.user.position ?? "",
          phone: b.user.phone ?? "",
          bio: b.user.bio ?? "",
        },
        current: b.workspaces.some((w) => w.id === cur) ? cur : personal,
        workspaces: b.workspaces,
        invitations: b.invitations,
      },
    };
  }
  return apiState.value;
}

const report = (e) => {
  console.error("Geo-Note: действие не выполнено на сервере", e);
  window.dispatchEvent(new CustomEvent("gn-sync-error", { detail: e }));
};
// Сразу меняем кэш, потом запрос; после ответа — свежие данные с сервера
const setWorkspaces = (fn) => setBoot("workspaces", fn(getBoot()?.workspaces ?? []));
const send = (method, path, body) => api(method, path, body).catch(report).finally(reloadBoot);
// Своё фото — в аккаунте и в списках участников всех пространств
function setMyAvatar(avatar) {
  const b = getBoot();
  if (!b) return;
  setBoot("user", { ...b.user, avatar });
  setWorkspaces((list) => list.map((w) => ({ ...w, members: w.members.map((m) => (m.id === ME ? { ...m, avatar } : m)) })));
}

const emailOf = (memberId) => (memberId === ME ? getBoot()?.user?.email : memberId);

const apiActions = {
  switchTo: (id) => writeCurrent(id),

  // Фото профиля: file — уже обрезанный квадрат (lib/avatar.js). Ошибку получает диалог
  setAvatar: async (file) => {
    const { avatar } = await api("PUT", "/me/avatar", undefined, {
      body: file,
      headers: { "content-type": "application/octet-stream" },
    });
    setMyAvatar(avatar);
  },

  removeAvatar: async () => {
    await api("DELETE", "/me/avatar");
    setMyAvatar(null);
  },

  // Профиль: { name, position, phone, bio }. Ошибку получает форма
  updateProfile: async (patch) => {
    const { user } = await api("PATCH", "/me", patch);
    setBoot("user", { ...getBoot().user, ...user });
    setWorkspaces((list) => list.map((w) => ({ ...w, members: w.members.map((m) => (m.id === ME ? { ...m, name: user.name } : m)) })));
  },

  createOrg: ({ name, region, description, invites = [] }) => {
    const id = uid("org");
    const me = getBoot()?.user;
    setWorkspaces((list) => [
      ...list,
      {
        id,
        kind: "org",
        name,
        region,
        description,
        members: [
          { id: ME, email: me?.email, name: me?.name, role: "owner", status: "active" },
          ...invites.map((email) => ({ id: email, email, role: "member", status: "invited" })),
        ],
      },
    ]);
    writeCurrent(id);
    send("POST", "/workspaces", { id, name, region, description, invites });
    return id;
  },

  updateWorkspace: (id, patch) => {
    setWorkspaces((list) => list.map((w) => (w.id === id ? { ...w, ...patch } : w)));
    send("PATCH", `/workspaces/${encodeURIComponent(id)}`, patch);
  },

  removeWorkspace: (id) => {
    setWorkspaces((list) => list.filter((w) => w.id !== id));
    send("DELETE", `/workspaces/${encodeURIComponent(id)}`);
  },

  invite: (wsId, email, role) => {
    const ws = getBoot()?.workspaces.find((w) => w.id === wsId);
    if (ws?.members.some((m) => m.id === email || m.email === email)) return false;
    setWorkspaces((list) =>
      list.map((w) => (w.id === wsId ? { ...w, members: [...w.members, { id: email, email, role, status: "invited" }] } : w))
    );
    send("POST", `/workspaces/${encodeURIComponent(wsId)}/members`, { email, role });
    return true;
  },

  removeMember: (wsId, memberId) => {
    setWorkspaces((list) => list.map((w) => (w.id === wsId ? { ...w, members: w.members.filter((m) => m.id !== memberId) } : w)));
    send("DELETE", `/workspaces/${encodeURIComponent(wsId)}/members/${encodeURIComponent(emailOf(memberId))}`);
  },

  setRole: (wsId, memberId, role) => {
    setWorkspaces((list) =>
      list.map((w) => (w.id === wsId ? { ...w, members: w.members.map((m) => (m.id === memberId ? { ...m, role } : m)) } : w))
    );
    send("PATCH", `/workspaces/${encodeURIComponent(wsId)}/members/${encodeURIComponent(emailOf(memberId))}`, { role });
  },

  // Пространство появится в списке после ответа сервера (reloadBoot)
  accept: (invId) => {
    setBoot("invitations", (getBoot()?.invitations ?? []).filter((x) => x.id !== invId));
    send("POST", `/invitations/${encodeURIComponent(invId)}/accept`);
    return invId;
  },

  decline: (invId) => {
    setBoot("invitations", (getBoot()?.invitations ?? []).filter((x) => x.id !== invId));
    send("POST", `/invitations/${encodeURIComponent(invId)}/decline`);
  },
};

export function WorkspaceProvider({ children }) {
  return API_MODE ? <ApiWorkspaceProvider>{children}</ApiWorkspaceProvider> : <DemoWorkspaceProvider>{children}</DemoWorkspaceProvider>;
}

function ApiWorkspaceProvider({ children }) {
  const state = useSyncExternalStore(subscribeApi, readApi, () => LOADING);
  const ready = useBootReady();
  const cur = state.current;
  useEffect(() => setCurrentWorkspace(cur === "loading" ? null : cur), [cur]);
  return (
    <WorkspaceValue state={state} actions={apiActions} ready={ready}>
      {children}
    </WorkspaceValue>
  );
}

// ---------- Демо-режим ----------

function DemoWorkspaceProvider({ children }) {
  const stored = useSyncExternalStore(subscribe, readSaved, () => null);
  const ready = useSyncExternalStore(noop, () => true, () => false);
  const state = stored ?? workspaceSeed;

  const change = useCallback((fn) => writeSaved(fn(readSaved() ?? workspaceSeed)), []);

  const actions = useMemo(
    () => ({
      switchTo: (id) => change((s) => ({ ...s, current: id })),

      // Фото профиля — файл в IndexedDB, в аккаунте только его id; старый файл удаляем
      setAvatar: async (file) => {
        const id = `av-${Date.now().toString(36)}`;
        await putFile(id, file, { personal: true });
        const old = (readSaved() ?? workspaceSeed).account?.avatar;
        change((s) => ({ ...s, account: { name: "", email: "", ...s.account, avatar: id } }));
        if (old) deleteFile(old).catch(() => {});
      },

      updateProfile: async (patch) => {
        change((s) => ({ ...s, account: { name: "", email: "", ...s.account, ...patch } }));
      },

      removeAvatar: async () => {
        const old = (readSaved() ?? workspaceSeed).account?.avatar;
        change((s) => ({ ...s, account: s.account ? { ...s.account, avatar: null } : s.account }));
        if (old) await deleteFile(old).catch(() => {});
      },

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

  return (
    <WorkspaceValue state={state} actions={actions} ready={ready}>
      {children}
    </WorkspaceValue>
  );
}

function WorkspaceValue({ state, actions, ready, children }) {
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

// Имя участника: для себя — из аккаунта; для остальных — имя из списка участников
// пространств (в режиме сервера), иначе email или «[участник N]»
export function useMemberName(tm) {
  const { account, workspaces } = useWorkspace();
  const names = useMemo(() => {
    const m = new Map();
    for (const w of workspaces) for (const x of w.members) if (x.name) m.set(x.id, x.name);
    return m;
  }, [workspaces]);
  return (id) => (id === ME && account?.name ? account.name : names.get(id) || memberName(id, tm));
}

// Фото участника (id файла или null): своё — из аккаунта, чужое — из списков участников
export function useMemberAvatar() {
  const { account, workspaces } = useWorkspace();
  const avatars = useMemo(() => {
    const m = new Map();
    for (const w of workspaces) for (const x of w.members) if (x.avatar) m.set(x.id, x.avatar);
    return m;
  }, [workspaces]);
  return (id) => (id === ME ? account?.avatar ?? null : avatars.get(id) ?? null);
}

export function useWorkspace() {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error("useWorkspace: нет WorkspaceProvider выше по дереву");
  // Режим сервера: пока гидратируется сам компонент — состояние «загрузка», как на сервере
  const hydrated = useSyncExternalStore(noop, () => true, () => false);
  return API_MODE && !hydrated ? loadingValue(ctx) : ctx;
}

// Значение контекста для состояния LOADING (те же действия)
let loadingCache = { actions: null, value: null };
function loadingValue(ctx) {
  if (loadingCache.actions !== ctx.switchTo) {
    const current = LOADING.workspaces[0];
    loadingCache = {
      actions: ctx.switchTo,
      value: { ...ctx, ready: false, account: null, workspaces: LOADING.workspaces, invitations: [], current, role: myRole(current, ME), team: activeMembers(current).map((m) => ({ ...m, me: true })) },
    };
  }
  return loadingCache.value;
}
