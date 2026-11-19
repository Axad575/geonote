"use client";

import { useState } from "react";

export function PasswordInput({ className = "", showLabel, hideLabel, ...props }) {
  const [visible, setVisible] = useState(false);

  return (
    <div className="relative">
      <input
        {...props}
        type={visible ? "text" : "password"}
        className={`gn-input pr-28 ${className}`}
      />
      <button
        type="button"
        className="gn-btn gn-btn-ghost absolute right-0.5 top-1/2 -translate-y-1/2"
        onClick={() => setVisible((v) => !v)}
        aria-pressed={visible}
      >
        {visible ? hideLabel : showLabel}
      </button>
    </div>
  );
}
