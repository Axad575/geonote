"use client";

import { usePopover } from "@/components/ui/usePopover";

// Меню «⋯» в строке таблицы. items: [{ label, onClick, danger? }]
export function RowMenu({ label, items }) {
  const { open, setOpen, ref } = usePopover();
  return (
    <div ref={ref} className="relative" onClick={(e) => e.stopPropagation()}>
      <button
        type="button"
        className="gn-btn gn-btn-sm px-2"
        aria-label={label}
        aria-haspopup="true"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        ⋯
      </button>
      {open && (
        <ul className="gn-panel gn-popover right-0 m-0 w-[200px] list-none p-1">
          {items.map((it) => (
            <li key={it.label}>
              <button
                type="button"
                className={`gn-menu-item ${it.danger ? "!text-danger" : ""}`}
                onClick={() => {
                  setOpen(false);
                  it.onClick();
                }}
              >
                {it.label}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
