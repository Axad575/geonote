"use client";
/* eslint-disable @next/next/no-img-element -- фото профиля: /api/v1/avatars/… или blob: из IndexedDB */

import { useState } from "react";
import { API_MODE } from "@/lib/api/client";
import { avatarHue, initials, serverAvatarUrl } from "@/lib/avatar";
import { usePhotoUrl } from "@/components/records/Photos";

// Круглый аватар: фото, если есть, иначе инициалы на цветном фоне (цвет постоянный
// для человека). avatar — id файла фото или null; size — диаметр в px.
export function Avatar({ avatar, name, email, size = 28, className = "", label }) {
  const demoUrl = usePhotoUrl(API_MODE ? null : avatar);
  const url = API_MODE ? serverAvatarUrl(avatar) : demoUrl;
  const [broken, setBroken] = useState(null); // id файла, который не загрузился
  const style = { width: size, height: size, fontSize: Math.max(10, Math.round(size * 0.4)) };
  const a11y = label ? { role: "img", "aria-label": label } : { "aria-hidden": true };

  if (url && broken !== avatar) {
    return (
      <img
        src={url}
        alt={label ?? ""}
        aria-hidden={label ? undefined : true}
        width={size}
        height={size}
        style={style}
        className={`flex-none rounded-full bg-surface object-cover ${className}`}
        onError={() => setBroken(avatar)}
        draggable={false}
      />
    );
  }

  const hue = avatarHue(email || name);
  return (
    <span
      {...a11y}
      style={{ ...style, background: `hsl(${hue} 45% 88%)`, color: `hsl(${hue} 45% 28%)` }}
      className={`inline-flex flex-none select-none items-center justify-center rounded-full font-semibold leading-none ${className}`}
    >
      {initials(name, email)}
    </span>
  );
}
