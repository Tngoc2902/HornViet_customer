"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { ChevronDown, Search } from "lucide-react";
import { cn } from "@/lib/utils";

export type SearchOption = { value: string; label: string };

/** Bỏ dấu, chữ thường: "Phường Ba Đình" → "phuong ba dinh" — gõ "ba dinh" hay "Ba Đình" đều tìm thấy. */
const fold = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .toLowerCase()
    .trim();

/**
 * Ô chọn có tìm kiếm (combobox): bấm vào → gõ vài chữ để lọc danh sách dài (hàng trăm phường / xã),
 * dùng ↑ ↓ Enter để chọn, Esc để đóng. Chỉ chọn được giá trị có trong danh sách — không nhập tự do.
 */
export function SearchSelect({
  value,
  options,
  onChange,
  placeholder,
  disabled,
  loading,
  invalid,
  ariaLabel,
}: {
  value: string;
  options: SearchOption[];
  onChange: (value: string) => void;
  placeholder: string;
  disabled?: boolean;
  loading?: boolean;
  invalid?: boolean;
  ariaLabel: string;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const boxRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const listId = useId();

  const selected = options.find((o) => o.value === value);
  const filtered = useMemo(() => {
    const q = fold(query);
    if (!q) return options;
    const words = q.split(/\s+/);
    return options.filter((o) => {
      const t = fold(o.label);
      return words.every((w) => t.includes(w));
    });
  }, [options, query]);

  // Bấm ra ngoài → đóng.
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!boxRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open]);

  // Giữ mục đang chọn bằng phím trong tầm nhìn.
  useEffect(() => {
    if (open) listRef.current?.children[active]?.scrollIntoView({ block: "nearest" });
  }, [active, open]);

  const openList = () => {
    if (disabled) return;
    setQuery("");
    setActive(Math.max(0, options.findIndex((o) => o.value === value)));
    setOpen(true);
    requestAnimationFrame(() => inputRef.current?.focus());
  };

  const pick = (o: SearchOption) => {
    onChange(o.value);
    setOpen(false);
  };

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActive((i) => Math.min(filtered.length - 1, i + 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((i) => Math.max(0, i - 1));
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (filtered[active]) pick(filtered[active]);
    } else if (e.key === "Escape") {
      setOpen(false);
    }
  };

  return (
    <div ref={boxRef} className="relative">
      <button
        type="button"
        disabled={disabled}
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => (open ? setOpen(false) : openList())}
        className={cn(
          "hsv-input flex h-11 w-full items-center justify-between gap-2 bg-white text-left text-sm disabled:opacity-60",
          invalid && "hsv-input-error"
        )}
      >
        <span className={cn("truncate", !selected && "text-faint")}>{selected?.label ?? (loading ? "Đang tải…" : placeholder)}</span>
        <ChevronDown className="h-4 w-4 shrink-0 text-muted2" />
      </button>

      {open && (
        <div className="absolute inset-x-0 top-full z-30 mt-1 rounded-card border border-line bg-white shadow-dropdown">
          <div className="flex items-center gap-2 border-b border-line px-3">
            <Search className="h-4 w-4 shrink-0 text-muted2" />
            <input
              ref={inputRef}
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setActive(0);
              }}
              onKeyDown={onKey}
              placeholder="Gõ để tìm…"
              role="combobox"
              aria-controls={listId}
              aria-expanded
              aria-activedescendant={filtered[active] ? `${listId}-${active}` : undefined}
              className="h-10 w-full bg-transparent text-sm outline-none"
            />
          </div>
          <ul ref={listRef} id={listId} role="listbox" aria-label={ariaLabel} className="max-h-60 overflow-y-auto py-1">
            {filtered.length === 0 && <li className="px-3 py-2 text-[13px] text-muted2">{loading ? "Đang tải…" : "Không tìm thấy"}</li>}
            {filtered.map((o, i) => (
              <li
                key={o.value}
                id={`${listId}-${i}`}
                role="option"
                aria-selected={o.value === value}
                onMouseDown={(e) => e.preventDefault()}
                onMouseEnter={() => setActive(i)}
                onClick={() => pick(o)}
                className={cn(
                  "cursor-pointer px-3 py-2 text-sm",
                  i === active && "bg-surface",
                  o.value === value && "font-semibold"
                )}
              >
                {o.label}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
