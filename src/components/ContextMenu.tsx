import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { PERFBOARD_WIRE_COLORS, WireColorName } from '../types/circuit';

export type ContextMenuItem =
  | {
      kind: 'action';
      id: string;
      label: string;
      icon?: React.ReactNode;
      shortcut?: string;
      danger?: boolean;
      accent?: boolean;
      disabled?: boolean;
      onClick: () => void;
    }
  | {
      kind: 'divider';
      id: string;
    }
  | {
      kind: 'color-picker';
      id: string;
      label: string;
      activeColor: WireColorName;
      onSelectColor: (color: WireColorName) => void;
    };

export interface ContextMenuState {
  x: number;
  y: number;
  title: string;
  subtitle?: string;
  items: ContextMenuItem[];
}

interface ContextMenuProps {
  menu: ContextMenuState | null;
  onClose: () => void;
}

export const ContextMenu: React.FC<ContextMenuProps> = ({ menu, onClose }) => {
  const menuRef = useRef<HTMLDivElement | null>(null);
  const [pos, setPos] = useState<{ left: number; top: number }>({ left: 0, top: 0 });

  useLayoutEffect(() => {
    if (!menu) return;
    const el = menuRef.current;
    const w = el?.offsetWidth ?? 224;
    const h = el?.offsetHeight ?? 200;
    const pad = 8;
    const left = Math.max(pad, Math.min(window.innerWidth - w - pad, menu.x));
    const top = Math.max(pad, Math.min(window.innerHeight - h - pad, menu.y));
    setPos({ left, top });
  }, [menu]);

  useEffect(() => {
    if (!menu) return;
    const onPointerDown = (e: MouseEvent) => {
      if (menuRef.current && menuRef.current.contains(e.target as Node)) return;
      onClose();
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    const onScrollOrResize = () => onClose();

    window.addEventListener('mousedown', onPointerDown, true);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('resize', onScrollOrResize);
    return () => {
      window.removeEventListener('mousedown', onPointerDown, true);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('resize', onScrollOrResize);
    };
  }, [menu, onClose]);

  if (!menu) return null;

  return (
    <div
      ref={menuRef}
      style={{ left: pos.left, top: pos.top }}
      onContextMenu={(e) => e.preventDefault()}
      onMouseDown={(e) => e.stopPropagation()}
      className="fixed z-50 min-w-[224px] max-w-[280px] bg-[#0F1421]/98 backdrop-blur-md border border-slate-700/90 rounded-md shadow-2xl py-1 select-none"
      role="menu"
    >
      {/* Header */}
      <div className="px-3 py-1.5 border-b border-slate-800/90 mb-1">
        <div className="text-xs font-semibold text-slate-100 truncate">{menu.title}</div>
        {menu.subtitle && (
          <div className="text-[10.5px] font-mono text-slate-400 truncate mt-0.5">
            {menu.subtitle}
          </div>
        )}
      </div>

      {/* Menu items */}
      {menu.items.map((item) => {
        if (item.kind === 'divider') {
          return <div key={item.id} className="my-1 border-t border-slate-800/90" />;
        }

        if (item.kind === 'color-picker') {
          return (
            <div key={item.id} className="px-3 py-1.5 space-y-1.5">
              <div className="text-[10.5px] font-mono text-slate-400">{item.label}</div>
              <div className="flex flex-wrap items-center gap-1.5">
                {PERFBOARD_WIRE_COLORS.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    title={c.label}
                    onClick={() => {
                      item.onSelectColor(c.id);
                      onClose();
                    }}
                    className={`w-4 h-4 rounded-full transition-transform ${
                      item.activeColor === c.id
                        ? 'ring-2 ring-cyan-400 ring-offset-1 ring-offset-[#0F1421] scale-110'
                        : 'opacity-85 hover:opacity-100 hover:scale-110'
                    }`}
                    style={{ backgroundColor: c.hex }}
                  />
                ))}
              </div>
            </div>
          );
        }

        return (
          <button
            key={item.id}
            type="button"
            disabled={item.disabled}
            onClick={() => {
              item.onClick();
              onClose();
            }}
            role="menuitem"
            className={`w-full px-3 py-1.5 flex items-center justify-between gap-3 text-xs transition-colors text-left disabled:opacity-40 disabled:pointer-events-none ${
              item.danger
                ? 'text-rose-400 hover:bg-rose-500/15 hover:text-rose-300'
                : item.accent
                  ? 'text-emerald-300 hover:bg-emerald-500/15 hover:text-emerald-200'
                  : 'text-slate-200 hover:bg-cyan-500/15 hover:text-cyan-200'
            }`}
          >
            <span className="inline-flex items-center gap-2 min-w-0">
              {item.icon && <span className="shrink-0 opacity-90">{item.icon}</span>}
              <span className="truncate">{item.label}</span>
            </span>
            {item.shortcut && (
              <span className="text-[10px] font-mono text-slate-500 shrink-0">
                {item.shortcut}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
};
