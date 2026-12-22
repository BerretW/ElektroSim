import React, { useMemo, useState } from 'react';
import { ChevronDown, ChevronRight, Plus, Search } from 'lucide-react';
import { CATEGORY_LABELS } from '../data/componentLibrary';
import { ComponentCategory, ComponentDefinition } from '../types/circuit';

interface ComponentLibrarySidebarProps {
  components: ComponentDefinition[];
  activeBoardDefId?: string;
  onQuickAdd: (defId: string) => void;
}

const CATEGORY_ORDER: ComponentCategory[] = [
  'retro_cpu',
  'retro_periph',
  'inputs',
  'outputs',
  '74hct',
  'gal',
  'mcu_audio',
  'modules',
  'board',
  'custom',
];

export const ComponentLibrarySidebar: React.FC<ComponentLibrarySidebarProps> = ({
  components,
  activeBoardDefId,
  onQuickAdd,
}) => {
  const [query, setQuery] = useState('');
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});

  const grouped = useMemo(() => {
    const q = query.trim().toLowerCase();
    const map = new Map<ComponentCategory, ComponentDefinition[]>();
    for (const cat of CATEGORY_ORDER) map.set(cat, []);
    for (const c of components) {
      if (
        q &&
        !c.name.toLowerCase().includes(q) &&
        !c.shortName.toLowerCase().includes(q) &&
        !c.package.toLowerCase().includes(q) &&
        !c.description.toLowerCase().includes(q)
      ) {
        continue;
      }
      const list = map.get(c.category);
      if (list) list.push(c);
      else map.get('custom')!.push(c);
    }
    return map;
  }, [components, query]);

  return (
    <aside className="w-[268px] border-r border-slate-800 bg-[#0B0E17] flex flex-col shrink-0 min-h-0">
      <div className="p-2.5 border-b border-slate-800 bg-[#0F1421]">
        <div className="relative">
          <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Hledat 65C02, Z80, 68000, 74HCT..."
            className="w-full bg-[#07090E] border border-slate-800 rounded pl-8 pr-2.5 py-1.5 text-xs text-slate-200 placeholder:text-slate-500 focus:outline-none focus:border-cyan-500"
          />
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-2 space-y-2">
        {CATEGORY_ORDER.map((cat) => {
          const items = grouped.get(cat) ?? [];
          if (items.length === 0) return null;
          const isCollapsed = Boolean(collapsed[cat]) && !query;
          return (
            <div key={cat} className="space-y-1">
              <button
                onClick={() => setCollapsed((prev) => ({ ...prev, [cat]: !prev[cat] }))}
                className="w-full flex items-center justify-between px-1.5 py-1 text-[11px] font-semibold text-slate-400 hover:text-slate-200"
              >
                <span className="flex items-center gap-1">
                  {isCollapsed ? (
                    <ChevronRight className="w-3.5 h-3.5" />
                  ) : (
                    <ChevronDown className="w-3.5 h-3.5" />
                  )}
                  {CATEGORY_LABELS[cat]}
                </span>
                <span className="font-mono text-[10px] text-slate-500 tabular-nums">
                  {items.length}
                </span>
              </button>

              {!isCollapsed && (
                <div className="space-y-1">
                  {items.map((comp) => (
                    <div
                      key={comp.id}
                      draggable
                      onDragStart={(e) => {
                        e.dataTransfer.setData('application/x-logilab-component', comp.id);
                        e.dataTransfer.effectAllowed = 'copy';
                      }}
                      className={`group flex items-center justify-between gap-2 px-2 py-1.5 rounded border cursor-grab active:cursor-grabbing transition-colors ${
                        comp.category === 'board' && comp.id === activeBoardDefId
                          ? 'border-emerald-500/50 bg-emerald-500/10'
                          : 'border-slate-800/80 bg-[#0F1421]/60 hover:bg-[#141B2D] hover:border-slate-700'
                      }`}
                      title={
                        comp.category === 'board'
                          ? `${comp.description} (Klikněte na + nebo přetáhněte na desku pro aktivaci)`
                          : `${comp.description} (Přetáhněte na plátno nebo klikněte na +)`
                      }
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="text-xs font-medium text-slate-100 truncate">
                            {comp.shortName}
                          </span>
                          <span className="text-[10px] font-mono text-slate-500 shrink-0">
                            {comp.package}
                          </span>
                        </div>
                        <div className="text-[10.5px] text-slate-400 truncate">
                          {comp.name}
                        </div>
                      </div>
                      <button
                        onClick={() => onQuickAdd(comp.id)}
                        className="p-1 text-slate-400 hover:text-cyan-300 hover:bg-cyan-500/15 rounded shrink-0"
                        title={comp.category === 'board' ? 'Použít tuto desku' : 'Vložit na plochu'}
                      >
                        <Plus className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </div>

      <div className="px-3 py-2 border-t border-slate-800 text-[10.5px] text-slate-500">
        Přetáhněte součástku na schéma nebo na desku 30×30.
      </div>
    </aside>
  );
};
