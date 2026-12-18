import { NextResponse } from "next/server";
import { SESSION_COOKIE, sessionCookieOptions, signSession, verifySession } from "@/lib/session";

// Прокси к geonote-api: браузер ходит на тот же адрес (/api/v1/…), а токен API лежит
// в подписанной httpOnly-cookie сессии и в JavaScript страницы не попадает.

const PASS_REQUEST = ["content-type", "x-file-type", "x-file-name"];
const PASS_RESPONSE = ["content-type", "content-length", "content-disposition", "cache-control", "x-content-type-options"];

async function forward(request, { params }) {
  const base = process.env.GN_API_URL;
  if (!base) return Response.json({ error: "api_not_configured" }, { status: 503 });

  const session = await verifySession(request.cookies.get(SESSION_COOKIE)?.value);
  if (!session?.token) return Response.json({ error: "unauthorized" }, { status: 401 });

  const { path } = await params;
  // Токен «войти как» не должен попасть в JavaScript страницы — только startImpersonation
  if (path[0] === "admin" && path.at(-1) === "impersonate") return Response.json({ error: "not_found" }, { status: 404 });
  const url = `${base.replace(/\/$/, "")}/v1/${path.map(encodeURIComponent).join("/")}${request.nextUrl.search}`;
  const headers = { authorization: `Bearer ${session.token}` };
  for (const h of PASS_REQUEST) {
    const v = request.headers.get(h);
    if (v) headers[h] = v;
  }
  const hasBody = !["GET", "HEAD"].includes(request.method);

  let res;
  try {
    res = await fetch(url, {
      method: request.method,
      headers,
      body: hasBody ? request.body : undefined,
      duplex: hasBody ? "half" : undefined,
      cache: "no-store",
    });
  } catch {
    return Response.json({ error: "api_unreachable" }, { status: 502 });
  }

  const out = new Headers();
  for (const h of PASS_RESPONSE) {
    const v = res.headers.get(h);
    if (v) out.set(h, v);
  }
  // Токен отозван или истёк на сервере — стираем cookie, иначе proxy.js считал бы
  // пользователя вошедшим и не пускал на страницу входа
  if (res.status === 401 && !session.impersonator) out.append("set-cookie", `${SESSION_COOKIE}=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax`);
  const reply = new NextResponse(res.body, { status: res.status, headers: out });
  // Истёк сеанс «войти как» — возвращаем разработчика в его собственную сессию
  if (res.status === 401 && session.impersonator) {
    reply.cookies.set(SESSION_COOKIE, await signSession(session.impersonator), sessionCookieOptions);
  }
  return reply;
}

export { forward as GET, forward as POST, forward as PUT, forward as PATCH, forward as DELETE };
