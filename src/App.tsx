import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  Cable,
  CircleDot,
  Code2,
  Cpu,
  Download,
  Eye,
  FileDown,
  FilePlus2,
  MousePointer2,
  Pause,
  Play,
  RotateCcw,
  SkipForward,
  Tag,
  Trash2,
  Upload,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { BUILTIN_COMPONENTS, buildComponentMap, getActiveBoardDef } from './data/componentLibrary';
import { DEMO_PROJECTS, createBlankProject } from './data/demoProjects';
import { labAudioEngine } from './engine/audioEngine';
import {
  buildSyncedSchematicWiresForBoardWire,
  computeDualNetlists,
  findFreePerfboardPosition,
} from './engine/netlist';
import { CircuitSimulator } from './engine/simulator';
import {
  CircuitProject,
  ComponentDefinition,
  ComponentInstance,
  PERFBOARD_WIRE_COLORS,
  PerfboardWire,
  Point2D,
  SimulationSnapshot,
  WireColorName,
} from './types/circuit';
import { ComponentInspector } from './components/ComponentInspector';
import { ComponentLibrarySidebar } from './components/ComponentLibrarySidebar';
import { InstrumentsDock } from './components/InstrumentsDock';
import { JsonComponentStudio } from './components/JsonComponentStudio';
import { PdfExportModal } from './components/PdfExportModal';
import { PerfboardCanvas, PerfboardTool } from './components/PerfboardCanvas';
import { SchematicCanvas, SchematicTool } from './components/SchematicCanvas';

const STORAGE_PROJECT_KEY = 'logilab_project_v1';
const STORAGE_CUSTOM_COMPS_KEY = 'logilab_custom_components_v1';

type WorkspaceView = 'schematic' | 'perfboard' | 'json_studio' | 'demos';

function loadInitialProject(): CircuitProject {
  try {
    const raw = localStorage.getItem(STORAGE_PROJECT_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as CircuitProject;
      if (parsed && Array.isArray(parsed.components)) {
        if (!Array.isArray(parsed.schematicJunctions)) {
          const matchingDemo = DEMO_PROJECTS.find((d) => d.id === parsed.id);
          parsed.schematicJunctions = matchingDemo
            ? structuredClone(matchingDemo.schematicJunctions ?? [])
            : [];
        }
        return parsed;
      }
    }
  } catch {
    // fallback to demo 0
  }
  return structuredClone(DEMO_PROJECTS[0]);
}

function loadCustomComponents(): ComponentDefinition[] {
  try {
    const raw = localStorage.getItem(STORAGE_CUSTOM_COMPS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as ComponentDefinition[];
      if (Array.isArray(parsed)) return parsed;
    }
  } catch {
    // ignore
  }
  return [];
}

export default function App() {
  const [view, setView] = useState<WorkspaceView>('schematic');
  const [project, setProject] = useState<CircuitProject>(loadInitialProject);
  const [customComponents, setCustomComponents] = useState<ComponentDefinition[]>(loadCustomComponents);

  // Tools
  const [schTool, setSchTool] = useState<SchematicTool>('select');
  const [boardTool, setBoardTool] = useState<PerfboardTool>('select');
  const [wireColor, setWireColor] = useState<WireColorName>('red');
  const [wireLayer, setWireLayer] = useState<'top' | 'bottom'>('top');
  const [showRatsnest, setShowRatsnest] = useState(true);
  const [showPinStates, setShowPinStates] = useState(true);
  const [liveBoardToSchSync, setLiveBoardToSchSync] = useState(true);
  const [requireBoardPower, setRequireBoardPower] = useState(false);

  // Selection
  const [selectedType, setSelectedType] = useState<
    'component' | 'wire' | 'label' | 'junction' | 'boardWire' | null
  >('component');
  const [selectedId, setSelectedId] = useState<string | null>(
    () => project.components[4]?.instanceId ?? project.components[0]?.instanceId ?? null,
  );

  // Simulation controls
  const [running, setRunning] = useState(true);
  const [simSpeed, setSimSpeed] = useState<number>(1);
  const [audioEnabled, setAudioEnabled] = useState(false);
  const [audioVolume, setAudioVolume] = useState(0.25);
  const [dockExpanded, setDockExpanded] = useState(true);

  // Modals & Studio state
  const [pdfOpen, setPdfOpen] = useState(false);
  const [studioInitialDefId, setStudioInitialDefId] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const importProjectInputRef = useRef<HTMLInputElement | null>(null);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => setToast((curr) => (curr === msg ? null : curr)), 2400);
  }, []);

  // Combined component library
  const allComponents = useMemo(
    () => [...BUILTIN_COMPONENTS, ...customComponents],
    [customComponents],
  );
  const compMap = useMemo(() => buildComponentMap(customComponents), [customComponents]);
  const boardDefs = useMemo(
    () => allComponents.filter((c) => c.category === 'board' || Boolean(c.boardSpec)),
    [allComponents],
  );
  const activeBoardDef = useMemo(
    () => getActiveBoardDef(project, compMap),
    [project, compMap],
  );

  // Persist project & custom components to localStorage
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_PROJECT_KEY, JSON.stringify(project));
    } catch {
      // ignore quota error
    }
  }, [project]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_CUSTOM_COMPS_KEY, JSON.stringify(customComponents));
    } catch {
      // ignore
    }
  }, [customComponents]);

  // Compute strictly separate netlists for Schematic vs. Perfboard 30×30 (with shared live Ratsnest)
  const dualNetlists = useMemo(() => computeDualNetlists(project, compMap), [project, compMap]);
  const isBoardView = view === 'perfboard';
  const activeNetlist = isBoardView ? dualNetlists.perfboard : dualNetlists.schematic;

  // Two completely separate real-time simulation engines: Schematic vs. Perfboard
  const schSimRef = useRef<CircuitSimulator | null>(null);
  if (!schSimRef.current) schSimRef.current = new CircuitSimulator();
  const boardSimRef = useRef<CircuitSimulator | null>(null);
  if (!boardSimRef.current) boardSimRef.current = new CircuitSimulator();

  const [schSnapshot, setSchSnapshot] = useState<SimulationSnapshot | null>(null);
  const [boardSnapshot, setBoardSnapshot] = useState<SimulationSnapshot | null>(null);
  const activeSnapshot = isBoardView ? boardSnapshot : schSnapshot;

  const projectRef = useRef(project);
  projectRef.current = project;
  const compMapRef = useRef(compMap);
  compMapRef.current = compMap;
  const dualNetlistsRef = useRef(dualNetlists);
  dualNetlistsRef.current = dualNetlists;
  const viewRef = useRef(view);
  viewRef.current = view;
  const requireBoardPowerRef = useRef(requireBoardPower);
  requireBoardPowerRef.current = requireBoardPower;

  // Silence audio momentarily when switching between Schematic and Perfboard simulations
  useEffect(() => {
    labAudioEngine.silenceAll();
  }, [view]);

  // Real-time 30Hz simulation loop stepping the active simulation domain independently
  useEffect(() => {
    if (!running) return;
    const intervalMs = 33;
    const id = window.setInterval(() => {
      const dt = intervalMs * simSpeed;
      if (viewRef.current === 'perfboard') {
        if (!boardSimRef.current) return;
        const snap = boardSimRef.current.step(
          projectRef.current,
          compMapRef.current,
          dualNetlistsRef.current.perfboard,
          dt,
          { mode: 'perfboard', requireBoardPower: requireBoardPowerRef.current },
        );
        setBoardSnapshot(snap);
      } else {
        if (!schSimRef.current) return;
        const snap = schSimRef.current.step(
          projectRef.current,
          compMapRef.current,
          dualNetlistsRef.current.schematic,
          dt,
          { mode: 'schematic' },
        );
        setSchSnapshot(snap);
      }
    }, intervalMs);
    return () => window.clearInterval(id);
  }, [running, simSpeed]);

  // Immediate propagation when wiring/switches change in either simulation domain
  useEffect(() => {
    if (view === 'perfboard') {
      if (boardSimRef.current) {
        setBoardSnapshot(
          boardSimRef.current.step(project, compMap, dualNetlists.perfboard, running ? 0 : 1, {
            mode: 'perfboard',
            requireBoardPower,
          }),
        );
      }
    } else if (schSimRef.current) {
      setSchSnapshot(
        schSimRef.current.step(project, compMap, dualNetlists.schematic, running ? 0 : 1, {
          mode: 'schematic',
        }),
      );
    }
  }, [project, compMap, dualNetlists, view, requireBoardPower]);

  const handleSingleStep = () => {
    if (view === 'perfboard') {
      if (boardSimRef.current) {
        setBoardSnapshot(
          boardSimRef.current.step(project, compMap, dualNetlists.perfboard, 50, {
            mode: 'perfboard',
            requireBoardPower,
          }),
        );
      }
    } else if (schSimRef.current) {
      setSchSnapshot(
        schSimRef.current.step(project, compMap, dualNetlists.schematic, 50, {
          mode: 'schematic',
        }),
      );
    }
  };

  const handleResetSim = () => {
    if (view === 'perfboard') {
      boardSimRef.current?.reset();
      if (boardSimRef.current) {
        setBoardSnapshot(
          boardSimRef.current.step(project, compMap, dualNetlists.perfboard, 0, {
            mode: 'perfboard',
            requireBoardPower,
          }),
        );
      }
      showToast('Simulace desky 30×30 resetována');
    } else {
      schSimRef.current?.reset();
      if (schSimRef.current) {
        setSchSnapshot(
          schSimRef.current.step(project, compMap, dualNetlists.schematic, 0, {
            mode: 'schematic',
          }),
        );
      }
      showToast('Simulace schématu resetována');
    }
  };

  const handleToggleAudio = () => {
    const next = labAudioEngine.toggle();
    setAudioEnabled(next);
    showToast(next ? 'Web Audio výstup aktivován' : 'Zvuk ztlumen');
  };

  // Component CRUD
  const generateDesignator = useCallback(
    (def: ComponentDefinition, existing: ComponentInstance[]) => {
      const prefix = def.designatorPrefix || 'U';
      let n = 1;
      const used = new Set(existing.map((c) => c.designator));
      while (used.has(`${prefix}${n}`)) n++;
      return `${prefix}${n}`;
    },
    [],
  );

  const handleSelectBoardDef = useCallback(
    (boardDefId: string) => {
      const def = compMap.get(boardDefId);
      if (!def?.boardSpec) return;
      const maxCols = Math.max(4, def.boardSpec.cols);
      const maxRows = Math.max(4, def.boardSpec.rows);
      setProject((prev) => ({
        ...prev,
        boardDefId: def.id,
        components: prev.components.map((c) => {
          const cd = compMap.get(c.defId);
          const effW = cd
            ? c.boardRotation === 90 || c.boardRotation === 270
              ? cd.perfboardVisual.heightHoles
              : cd.perfboardVisual.widthHoles
            : 0;
          const effH = cd
            ? c.boardRotation === 90 || c.boardRotation === 270
              ? cd.perfboardVisual.widthHoles
              : cd.perfboardVisual.heightHoles
            : 0;
          return {
            ...c,
            boardX: Math.max(0, Math.min(Math.max(0, maxCols - 1 - effW), c.boardX)),
            boardY: Math.max(0, Math.min(Math.max(0, maxRows - 1 - effH), c.boardY)),
          };
        }),
      }));
      boardSimRef.current?.reset();
      showToast(`Aktivní deska: ${def.name}`);
    },
    [compMap, showToast],
  );

  const addComponentAt = useCallback(
    (defId: string, schPos?: Point2D, boardPos?: Point2D) => {
      const def = compMap.get(defId);
      if (!def) return;
      // If user clicked or dropped a JSON board component, switch the active board instead of placing a chip
      if (def.category === 'board' || def.boardSpec) {
        handleSelectBoardDef(def.id);
        setView('perfboard');
        return;
      }
      setProject((prev) => {
        const curBoard = getActiveBoardDef(prev, compMap).boardSpec;
        const maxCol = Math.max(0, (curBoard?.cols ?? 30) - 1);
        const maxRow = Math.max(0, (curBoard?.rows ?? 30) - 1);
        const autoBoard = boardPos ?? findFreePerfboardPosition(prev.components, compMap, def, curBoard);
        const autoSch = schPos ?? {
          x: 6 + ((prev.components.length * 4) % 24),
          y: 4 + ((prev.components.length * 3) % 14),
        };
        const newInst: ComponentInstance = {
          instanceId: `c_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
          defId: def.id,
          designator: generateDesignator(def, prev.components),
          schX: autoSch.x,
          schY: autoSch.y,
          schRotation: 0,
          boardX: Math.max(0, Math.min(maxCol, autoBoard.x)),
          boardY: Math.max(0, Math.min(maxRow, autoBoard.y)),
          boardRotation: 0,
          config: structuredClone(def.behavior.defaultConfig ?? {}),
        };
        setSelectedType('component');
        setSelectedId(newInst.instanceId);
        return {
          ...prev,
          components: [...prev.components, newInst],
        };
      });
    },
    [compMap, generateDesignator, handleSelectBoardDef],
  );

  const handleMoveSchComponent = useCallback((instanceId: string, schX: number, schY: number) => {
    setProject((prev) => ({
      ...prev,
      components: prev.components.map((c) =>
        c.instanceId === instanceId ? { ...c, schX, schY } : c,
      ),
    }));
  }, []);

  const handleMoveBoardComponent = useCallback((instanceId: string, boardX: number, boardY: number) => {
    setProject((prev) => ({
      ...prev,
      components: prev.components.map((c) =>
        c.instanceId === instanceId ? { ...c, boardX, boardY } : c,
      ),
    }));
  }, []);

  const handleUpdateComponentConfig = useCallback(
    (instanceId: string, patch: Record<string, unknown>) => {
      setProject((prev) => ({
        ...prev,
        components: prev.components.map((c) =>
          c.instanceId === instanceId ? { ...c, config: { ...c.config, ...patch } } : c,
        ),
      }));
    },
    [],
  );

  const handleRenameComponent = useCallback((instanceId: string, designator: string) => {
    setProject((prev) => ({
      ...prev,
      components: prev.components.map((c) =>
        c.instanceId === instanceId ? { ...c, designator } : c,
      ),
    }));
  }, []);

  const handleRotateComponentById = useCallback(
    (instanceId: string) => {
      setProject((prev) => ({
        ...prev,
        components: prev.components.map((c) => {
          if (c.instanceId !== instanceId) return c;
          if (view === 'perfboard') {
            return {
              ...c,
              boardRotation: (((c.boardRotation + 90) % 360) as 0 | 90 | 180 | 270),
            };
          }
          return {
            ...c,
            schRotation: (((c.schRotation + 90) % 360) as 0 | 90 | 180 | 270),
          };
        }),
      }));
    },
    [view],
  );

  const handleDuplicateComponentById = useCallback(
    (instanceId: string) => {
      setProject((prev) => {
        const orig = prev.components.find((c) => c.instanceId === instanceId);
        if (!orig) return prev;
        const def = compMap.get(orig.defId);
        if (!def) return prev;
        const curBoard = getActiveBoardDef(prev, compMap).boardSpec;
        const autoBoard = findFreePerfboardPosition(prev.components, compMap, def, curBoard);
        const clone: ComponentInstance = {
          ...structuredClone(orig),
          instanceId: `c_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
          designator: generateDesignator(def, prev.components),
          schX: orig.schX + 2,
          schY: orig.schY + 2,
          boardX: autoBoard.x,
          boardY: autoBoard.y,
        };
        setSelectedType('component');
        setSelectedId(clone.instanceId);
        showToast(`Duplikováno jako ${clone.designator}`);
        return { ...prev, components: [...prev.components, clone] };
      });
    },
    [compMap, generateDesignator, showToast],
  );

  const handleDeleteComponentById = useCallback((instanceId: string) => {
    setProject((prev) => ({
      ...prev,
      components: prev.components.filter((c) => c.instanceId !== instanceId),
    }));
    setSelectedId((curr) => (curr === instanceId ? null : curr));
  }, []);

  const handleDeleteWireById = useCallback((wireId: string) => {
    setProject((prev) => ({
      ...prev,
      schematicWires: prev.schematicWires.filter((w) => w.id !== wireId),
    }));
    setSelectedId((curr) => (curr === wireId ? null : curr));
  }, []);

  const handleDeleteNetLabelById = useCallback((labelId: string) => {
    setProject((prev) => ({
      ...prev,
      netLabels: prev.netLabels.filter((l) => l.id !== labelId),
    }));
    setSelectedId((curr) => (curr === labelId ? null : curr));
  }, []);

  const handleToggleJunction = useCallback(
    (x: number, y: number) => {
      setProject((prev) => {
        const list = prev.schematicJunctions ?? [];
        const existing = list.find((j) => j.x === x && j.y === y);
        if (existing) {
          showToast(`Uzel (${x}, ${y}) odebrán`);
          return {
            ...prev,
            schematicJunctions: list.filter((j) => j.id !== existing.id),
          };
        }
        const newJ = { id: `j_${Date.now()}_${Math.floor(Math.random() * 1000)}`, x, y };
        showToast(`Uzel vložen na (${x}, ${y})`);
        return {
          ...prev,
          schematicJunctions: [...list, newJ],
        };
      });
    },
    [showToast],
  );

  const handleDeleteJunctionById = useCallback((junctionId: string) => {
    setProject((prev) => ({
      ...prev,
      schematicJunctions: (prev.schematicJunctions ?? []).filter((j) => j.id !== junctionId),
    }));
    setSelectedId((curr) => (curr === junctionId ? null : curr));
  }, []);

  const handleDeleteBoardWireById = useCallback(
    (wireId: string) => {
      setProject((prev) => ({
        ...prev,
        perfboardWires: prev.perfboardWires.filter((w) => w.id !== wireId),
        schematicWires: liveBoardToSchSync
          ? prev.schematicWires.filter((w) => w.sourceBoardWireId !== wireId)
          : prev.schematicWires,
      }));
      setSelectedId((curr) => (curr === wireId ? null : curr));
    },
    [liveBoardToSchSync],
  );

  const handleUpdateBoardWire = useCallback(
    (wireId: string, patch: Partial<Pick<PerfboardWire, 'color' | 'layer'>>) => {
      setProject((prev) => ({
        ...prev,
        perfboardWires: prev.perfboardWires.map((w) => (w.id === wireId ? { ...w, ...patch } : w)),
      }));
    },
    [],
  );

  const handleRotateSelected = useCallback(() => {
    if (selectedType !== 'component' || !selectedId) return;
    handleRotateComponentById(selectedId);
  }, [selectedType, selectedId, handleRotateComponentById]);

  const handleDeleteSelected = useCallback(() => {
    if (!selectedType || !selectedId) return;
    if (selectedType === 'component') handleDeleteComponentById(selectedId);
    else if (selectedType === 'wire') handleDeleteWireById(selectedId);
    else if (selectedType === 'label') handleDeleteNetLabelById(selectedId);
    else if (selectedType === 'junction') handleDeleteJunctionById(selectedId);
    else if (selectedType === 'boardWire') handleDeleteBoardWireById(selectedId);
    setSelectedType(null);
    setSelectedId(null);
  }, [
    selectedType,
    selectedId,
    handleDeleteComponentById,
    handleDeleteWireById,
    handleDeleteNetLabelById,
    handleDeleteJunctionById,
    handleDeleteBoardWireById,
  ]);

  // Keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.key === 'r' || e.key === 'R') {
        e.preventDefault();
        handleRotateSelected();
      } else if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        handleDeleteSelected();
      } else if (e.key === 'Escape') {
        setSchTool('select');
        setBoardTool('select');
      } else if (e.key === 'w' || e.key === 'W') {
        if (view === 'schematic') setSchTool('wire');
        if (view === 'perfboard') setBoardTool('wire');
      } else if (e.key === 'j' || e.key === 'J') {
        if (view === 'schematic') setSchTool('junction');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleRotateSelected, handleDeleteSelected, view]);

  // Attach probes quickly
  const handleAttachScopePin = useCallback(
    (target: string, label: string) => {
      setProject((prev) => {
        const idx = prev.scopeProbes.findIndex((p) => !p.target || !p.enabled);
        const slot = idx !== -1 ? idx : 3;
        const next = prev.scopeProbes.map((p, i) =>
          i === slot ? { ...p, target, label, enabled: true } : p,
        );
        showToast(`Připojeno na Osciloskop CH${slot + 1} (${label})`);
        return { ...prev, scopeProbes: next };
      });
      setDockExpanded(true);
    },
    [showToast],
  );

  const handleAttachAnalyzerPin = useCallback(
    (target: string, label: string) => {
      setProject((prev) => {
        const idx = prev.analyzerChannels.findIndex((c) => !c.target || !c.enabled);
        const slot = idx !== -1 ? idx : 15;
        const next = prev.analyzerChannels.map((c, i) =>
          i === slot ? { ...c, target, label, enabled: true } : c,
        );
        showToast(`Připojeno na Log. analyzátor D${slot} (${label})`);
        return { ...prev, analyzerChannels: next };
      });
      setDockExpanded(true);
    },
    [showToast],
  );

  // Project JSON Export / Import
  const handleExportProjectJson = () => {
    const payload = {
      format: 'logilab-project-v1',
      project,
      customComponents,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${project.name.toLowerCase().replace(/[^a-z0-9]+/gi, '_') || 'obvod'}.json`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('Projekt exportován jako JSON');
  };

  const handleImportProjectJson = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const data = JSON.parse(String(reader.result ?? ''));
        const loadedProject: CircuitProject = data.project ?? data;
        if (loadedProject && Array.isArray(loadedProject.components)) {
          schSimRef.current?.reset();
          boardSimRef.current?.reset();
          setProject(loadedProject);
          if (Array.isArray(data.customComponents)) {
            setCustomComponents((prev) => {
              const map = new Map(prev.map((c) => [c.id, c]));
              for (const cc of data.customComponents) map.set(cc.id, cc);
              return Array.from(map.values());
            });
          }
          setSelectedType(null);
          setSelectedId(null);
          setView('schematic');
          showToast(`Načten projekt "${loadedProject.name}"`);
        } else {
          showToast('Neplatný formát souboru projektu');
        }
      } catch {
        showToast('Chyba při čtení JSON souboru');
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handleLoadProject = (nextProj: CircuitProject) => {
    schSimRef.current?.reset();
    boardSimRef.current?.reset();
    const cloned = structuredClone(nextProj);
    setProject(cloned);
    setSelectedType('component');
    setSelectedId(cloned.components[0]?.instanceId ?? null);
    setView('schematic');
    showToast(`Načtena ukázka: ${cloned.name}`);
  };

  return (
    <div className="h-screen w-screen flex flex-col bg-[#07090E] text-slate-100 overflow-hidden">
      {/* ================= TOP BAR (Strict 3-Zone Contract) ================= */}
      <header className="h-12 px-5 border-b border-slate-800 bg-[#0B0E17] flex items-center justify-between gap-8 shrink-0">
        {/* Zone 1: Single-line Brand Wordmark */}
        <button
          onClick={() => setView('schematic')}
          className="text-base font-bold tracking-tight text-slate-100 whitespace-nowrap shrink-0 hover:text-cyan-300 transition-colors"
        >
          LogiLab Bench
        </button>

        {/* Zone 2: 4 Clean Single-Line Navigation Links */}
        <nav className="flex items-center gap-7 text-sm font-medium">
          {(
            [
              { id: 'schematic', label: 'Schéma' },
              {
                id: 'perfboard',
                label: `Deska ${activeBoardDef.boardSpec?.cols ?? 30}×${activeBoardDef.boardSpec?.rows ?? 30}`,
              },
              { id: 'json_studio', label: 'JSON Studio' },
              { id: 'demos', label: 'Ukázky' },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              onClick={() => setView(item.id)}
              className={`relative py-3 whitespace-nowrap shrink-0 transition-colors ${
                view === item.id
                  ? 'text-cyan-300'
                  : 'text-slate-400 hover:text-slate-100'
              }`}
            >
              {item.label}
              {view === item.id && (
                <span className="absolute bottom-0 left-0 right-0 h-0.5 bg-cyan-400" />
              )}
            </button>
          ))}
        </nav>

        {/* Zone 3: Single Primary Action */}
        <div className="shrink-0">
          <button
            onClick={() => setPdfOpen(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold bg-cyan-600 hover:bg-cyan-500 text-white rounded transition-colors whitespace-nowrap shrink-0"
          >
            <FileDown className="w-3.5 h-3.5" />
            Export PDF
          </button>
        </div>
      </header>

      {/* ================= WORKSPACE INSTRUMENTATION TOOLBAR ================= */}
      {(view === 'schematic' || view === 'perfboard') && (
        <div className="h-10 px-3 border-b border-slate-800 bg-[#0F1421] flex items-center justify-between gap-3 shrink-0 overflow-x-auto">
          {/* Left: Simulation Run / Step / Audio */}
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              onClick={() => setRunning((r) => !r)}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded text-xs font-medium border transition-colors whitespace-nowrap ${
                running
                  ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                  : 'bg-slate-900 border-slate-700 text-slate-300 hover:border-slate-500'
              }`}
            >
              {running ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
              <span>{running ? 'Běží' : 'Pozastaveno'}</span>
            </button>
            <button
              onClick={handleSingleStep}
              className="inline-flex items-center gap-1 px-2 py-1 rounded text-xs text-slate-300 bg-slate-900 border border-slate-800 hover:border-slate-600 whitespace-nowrap"
              title="Jeden krok simulace"
            >
              <SkipForward className="w-3.5 h-3.5" />
              Krok
            </button>
            <button
              onClick={handleResetSim}
              className="p-1.5 rounded text-slate-400 hover:text-slate-100 bg-slate-900 border border-slate-800 hover:border-slate-600"
              title="Reset simulace"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>

            <select
              value={simSpeed}
              onChange={(e) => setSimSpeed(Number(e.target.value))}
              className="bg-[#07090E] border border-slate-800 rounded px-1.5 py-1 text-xs font-mono text-slate-300 tabular-nums"
              title="Rychlost simulace"
            >
              <option value={0.5}>0.5×</option>
              <option value={1}>1.0×</option>
              <option value={2}>2.0×</option>
              <option value={5}>5.0×</option>
            </select>

            <div className="w-px h-5 bg-slate-800 mx-1" />

            <button
              onClick={handleToggleAudio}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded text-xs font-medium border transition-colors whitespace-nowrap ${
                audioEnabled
                  ? 'bg-cyan-500/15 border-cyan-500/40 text-cyan-300'
                  : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200'
              }`}
              title="Zapnout/vypnout Web Audio syntézu (SN76489AN, SAA1099, Buzzer)"
            >
              {audioEnabled ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
              <span>{audioEnabled ? 'Zvuk ZAP' : 'Zvuk VYP'}</span>
            </button>
            {audioEnabled && (
              <input
                type="range"
                min={0.05}
                max={0.8}
                step={0.05}
                value={audioVolume}
                onChange={(e) => {
                  const v = Number(e.target.value);
                  setAudioVolume(v);
                  labAudioEngine.setVolume(v);
                }}
                className="w-16 accent-cyan-500"
                title="Hlasitost Web Audio"
              />
            )}
          </div>

          {/* Center: Mode-specific Canvas Tools */}
          {view === 'schematic' ? (
            <div className="flex items-center gap-1 bg-[#07090E] p-0.5 rounded border border-slate-800 shrink-0">
              {(
                [
                  { id: 'select', label: 'Výběr', Icon: MousePointer2 },
                  { id: 'wire', label: 'Vodič (W)', Icon: Cable },
                  { id: 'junction', label: 'Uzel (J)', Icon: CircleDot },
                  { id: 'label', label: 'Štítek', Icon: Tag },
                  { id: 'probe', label: 'Sonda', Icon: Activity },
                ] as const
              ).map(({ id, label, Icon }) => (
                <button
                  key={id}
                  onClick={() => setSchTool(id)}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded text-xs font-medium transition-colors whitespace-nowrap ${
                    schTool === id
                      ? 'bg-cyan-600/25 text-cyan-300'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{label}</span>
                </button>
              ))}
              <button
                onClick={() => setShowPinStates((v) => !v)}
                className={`inline-flex items-center gap-1 px-2 py-1 rounded text-xs transition-colors whitespace-nowrap ${
                  showPinStates ? 'text-emerald-300' : 'text-slate-500 hover:text-slate-300'
                }`}
                title="Zobrazit/skrýt logické stavy 1/0/Z na pinech"
              >
                <Eye className="w-3.5 h-3.5" />
                <span>Stavy</span>
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-2 shrink-0">
              {/* Active JSON Board Selector + Edit JSON */}
              <div className="flex items-center gap-1 bg-[#07090E] p-0.5 rounded border border-slate-800">
                <select
                  value={activeBoardDef.id}
                  onChange={(e) => handleSelectBoardDef(e.target.value)}
                  className="bg-transparent text-xs font-mono text-emerald-300 px-1.5 py-0.5 focus:outline-none max-w-[135px]"
                  title="Vybrat JSON prototypovou desku"
                >
                  {boardDefs.map((b) => (
                    <option key={b.id} value={b.id} className="bg-[#0B0E17] text-slate-200">
                      {b.shortName}
                    </option>
                  ))}
                </select>
                <button
                  onClick={() => {
                    setStudioInitialDefId(activeBoardDef.id);
                    setView('json_studio');
                  }}
                  className="p-1 text-slate-400 hover:text-cyan-300 rounded"
                  title="Upravit JSON definici této desky v JSON Studiu"
                >
                  <Code2 className="w-3.5 h-3.5" />
                </button>
              </div>

              <div className="flex items-center gap-1 bg-[#07090E] p-0.5 rounded border border-slate-800">
                <button
                  onClick={() => setBoardTool('select')}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded text-xs font-medium whitespace-nowrap ${
                    boardTool === 'select'
                      ? 'bg-cyan-600/25 text-cyan-300'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <MousePointer2 className="w-3.5 h-3.5" />
                  Výběr
                </button>
                <button
                  onClick={() => setBoardTool('wire')}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded text-xs font-medium whitespace-nowrap ${
                    boardTool === 'wire'
                      ? 'bg-cyan-600/25 text-cyan-300'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <Cable className="w-3.5 h-3.5" />
                  Drát (W)
                </button>
              </div>

              {/* Wire Color Palette */}
              <div className="flex items-center gap-1 bg-[#07090E] px-2 py-1 rounded border border-slate-800">
                {PERFBOARD_WIRE_COLORS.map((c) => (
                  <button
                    key={c.id}
                    onClick={() => {
                      setWireColor(c.id);
                      setBoardTool('wire');
                    }}
                    title={c.label}
                    className={`w-4 h-4 rounded-full transition-transform ${
                      wireColor === c.id
                        ? 'ring-2 ring-cyan-400 ring-offset-1 ring-offset-[#07090E] scale-110'
                        : 'opacity-80 hover:opacity-100'
                    }`}
                    style={{ backgroundColor: c.hex }}
                  />
                ))}
              </div>

              {/* Layer & Ratsnest Toggle */}
              <div className="flex items-center gap-1 bg-[#07090E] p-0.5 rounded border border-slate-800">
                <button
                  onClick={() => setWireLayer('top')}
                  className={`px-2 py-0.5 rounded text-[11px] font-mono whitespace-nowrap ${
                    wireLayer === 'top' ? 'bg-slate-800 text-slate-100' : 'text-slate-400'
                  }`}
                >
                  Horní drát
                </button>
                <button
                  onClick={() => setWireLayer('bottom')}
                  className={`px-2 py-0.5 rounded text-[11px] font-mono whitespace-nowrap ${
                    wireLayer === 'bottom' ? 'bg-slate-800 text-slate-100' : 'text-slate-400'
                  }`}
                >
                  Spodní spoj
                </button>
              </div>

              <button
                onClick={() => setShowRatsnest((v) => !v)}
                className={`px-2 py-1 rounded text-xs font-mono border whitespace-nowrap ${
                  showRatsnest
                    ? 'bg-amber-500/15 border-amber-500/40 text-amber-300'
                    : 'bg-slate-900 border-slate-800 text-slate-500'
                }`}
              >
                Ratsnest
              </button>

              <button
                onClick={() => {
                  setLiveBoardToSchSync((v) => {
                    const next = !v;
                    showToast(
                      next
                        ? 'Live změna schématu z desky ZAPNUTA'
                        : 'Live změna schématu z desky VYPNUTA',
                    );
                    return next;
                  });
                }}
                className={`px-2 py-1 rounded text-xs font-mono border whitespace-nowrap ${
                  liveBoardToSchSync
                    ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                    : 'bg-slate-900 border-slate-800 text-slate-500'
                }`}
                title="Při natažení drátu mezi piny na desce 30×30 automaticky promítnout spoj do schématu"
              >
                Live → Schéma
              </button>

              <button
                onClick={() => {
                  setRequireBoardPower((v) => {
                    const next = !v;
                    showToast(
                      next
                        ? 'Deska vyžaduje fyzické zapojení VCC (+5V) a GND u obvodů'
                        : 'Fyzické napájení VCC/GND volitelné (stačí signálové dráty)',
                    );
                    return next;
                  });
                }}
                className={`px-2 py-1 rounded text-xs font-mono border whitespace-nowrap ${
                  requireBoardPower
                    ? 'bg-rose-500/15 border-rose-500/40 text-rose-300'
                    : 'bg-slate-900 border-slate-800 text-slate-500 hover:text-slate-300'
                }`}
                title="Pokud je aktivní, IO na desce fungují teprve po fyzickém propojení pinů VCC a GND"
              >
                VCC/GND
              </button>

              {project.perfboardWires.length > 0 && (
                <button
                  onClick={() => {
                    setProject((prev) => ({ ...prev, perfboardWires: [] }));
                    boardSimRef.current?.reset();
                    showToast('Všechny fyzické dráty na desce odstraněny');
                  }}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded text-xs font-mono border bg-slate-900 border-slate-800 text-slate-400 hover:text-rose-300 hover:border-rose-500/40 whitespace-nowrap"
                  title="Odstranit všechny natažené dráty na desce 30×30 (schéma zůstane beze změny)"
                >
                  <Trash2 className="w-3 h-3" />
                  Smazat dráty
                </button>
              )}
            </div>
          )}

          {/* Right: Project JSON Import / Export / New */}
          <div className="flex items-center gap-1.5 shrink-0">
            <input
              ref={importProjectInputRef}
              type="file"
              accept=".json"
              onChange={handleImportProjectJson}
              className="hidden"
            />
            <button
              onClick={() => importProjectInputRef.current?.click()}
              className="inline-flex items-center gap-1 px-2 py-1 rounded text-xs text-slate-300 bg-slate-900 border border-slate-800 hover:border-slate-600 whitespace-nowrap"
              title="Načíst projekt z JSON"
            >
              <Upload className="w-3.5 h-3.5" />
              Import
            </button>
            <button
              onClick={handleExportProjectJson}
              className="inline-flex items-center gap-1 px-2 py-1 rounded text-xs text-slate-300 bg-slate-900 border border-slate-800 hover:border-slate-600 whitespace-nowrap"
              title="Uložit projekt do JSON"
            >
              <Download className="w-3.5 h-3.5" />
              Uložit JSON
            </button>
            <button
              onClick={() => handleLoadProject(createBlankProject())}
              className="inline-flex items-center gap-1 px-2 py-1 rounded text-xs text-slate-300 bg-slate-900 border border-slate-800 hover:border-slate-600 whitespace-nowrap"
              title="Prázdný projekt"
            >
              <FilePlus2 className="w-3.5 h-3.5" />
              Nový
            </button>
          </div>
        </div>
      )}

      {/* ================= MAIN WORKSPACE AREA ================= */}
      {(view === 'schematic' || view === 'perfboard') && (
        <div className="flex-1 flex flex-col min-h-0">
          <div className="flex-1 flex min-h-0">
            {/* Left Component Library */}
            <ComponentLibrarySidebar
              components={allComponents}
              activeBoardDefId={activeBoardDef.id}
              onQuickAdd={(defId) => addComponentAt(defId)}
            />

            {/* Center Canvas */}
            {view === 'schematic' ? (
              <SchematicCanvas
                project={project}
                compMap={compMap}
                netlist={dualNetlists.schematic}
                snapshot={schSnapshot}
                tool={schTool}
                selectedId={selectedId}
                selectedType={
                  selectedType === 'boardWire' ? null : selectedType
                }
                showPinStates={showPinStates}
                onSelect={(type, id) => {
                  setSelectedType(type);
                  setSelectedId(id);
                }}
                onMoveComponent={handleMoveSchComponent}
                onDropNewComponent={(defId, x, y) => addComponentAt(defId, { x, y }, undefined)}
                onAddWire={(points) =>
                  setProject((prev) => ({
                    ...prev,
                    schematicWires: [
                      ...prev.schematicWires,
                      { id: `w_${Date.now()}_${Math.random()}`, points },
                    ],
                  }))
                }
                onToggleJunction={handleToggleJunction}
                onDeleteJunction={handleDeleteJunctionById}
                onAddNetLabel={(name, x, y) =>
                  setProject((prev) => ({
                    ...prev,
                    netLabels: [
                      ...prev.netLabels,
                      { id: `nl_${Date.now()}_${Math.random()}`, name, x, y },
                    ],
                  }))
                }
                onUpdateComponentConfig={handleUpdateComponentConfig}
                onAttachProbe={handleAttachScopePin}
                onRotateComponent={handleRotateComponentById}
                onDuplicateComponent={handleDuplicateComponentById}
                onDeleteComponent={handleDeleteComponentById}
                onDeleteWire={handleDeleteWireById}
                onDeleteNetLabel={handleDeleteNetLabelById}
                onOpenInJsonStudio={(defId) => {
                  setStudioInitialDefId(defId);
                  setView('json_studio');
                }}
              />
            ) : (
              <PerfboardCanvas
                project={project}
                compMap={compMap}
                netlist={dualNetlists.perfboard}
                snapshot={boardSnapshot}
                tool={boardTool}
                wireColor={wireColor}
                wireLayer={wireLayer}
                showRatsnest={showRatsnest}
                selectedId={selectedId}
                selectedType={
                  selectedType === 'component' || selectedType === 'boardWire'
                    ? selectedType
                    : null
                }
                onSelect={(type, id) => {
                  setSelectedType(type);
                  setSelectedId(id);
                }}
                onMoveComponent={handleMoveBoardComponent}
                onDropNewComponent={(defId, x, y) => addComponentAt(defId, undefined, { x, y })}
                onAddBoardWire={(points, color, layer) => {
                  const newId = `bw_${Date.now()}_${Math.floor(Math.random() * 10000)}`;
                  setProject((prev) => {
                    const nextWithBoardWire: CircuitProject = {
                      ...prev,
                      perfboardWires: [
                        ...prev.perfboardWires,
                        { id: newId, points, color, layer },
                      ],
                    };
                    if (!liveBoardToSchSync) return nextWithBoardWire;
                    const addedSchWires = buildSyncedSchematicWiresForBoardWire(
                      nextWithBoardWire,
                      compMap,
                      newId,
                    );
                    if (addedSchWires.length > 0) {
                      showToast(`Schéma živě aktualizováno (+${addedSchWires.length} spoj)`);
                    }
                    return {
                      ...nextWithBoardWire,
                      schematicWires: [...nextWithBoardWire.schematicWires, ...addedSchWires],
                    };
                  });
                }}
                onUpdateComponentConfig={handleUpdateComponentConfig}
                onRotateComponent={handleRotateComponentById}
                onDuplicateComponent={handleDuplicateComponentById}
                onDeleteComponent={handleDeleteComponentById}
                onDeleteBoardWire={handleDeleteBoardWireById}
                onUpdateBoardWire={handleUpdateBoardWire}
                onOpenInJsonStudio={(defId) => {
                  setStudioInitialDefId(defId);
                  setView('json_studio');
                }}
              />
            )}

            {/* Right Precision Inspector */}
            <ComponentInspector
              project={project}
              compMap={compMap}
              netlist={activeNetlist}
              snapshot={activeSnapshot}
              simMode={isBoardView ? 'perfboard' : 'schematic'}
              selectedType={selectedType}
              selectedId={selectedId}
              onUpdateComponentConfig={handleUpdateComponentConfig}
              onRenameComponent={handleRenameComponent}
              onRotateSelected={handleRotateSelected}
              onDeleteSelected={handleDeleteSelected}
              onOpenInJsonStudio={(defId) => {
                setStudioInitialDefId(defId);
                setView('json_studio');
              }}
              onAttachScopePin={handleAttachScopePin}
              onAttachAnalyzerPin={handleAttachAnalyzerPin}
            />
          </div>

          {/* Bottom Virtual Oscilloscope & Logic Analyzer Dock */}
          <InstrumentsDock
            project={project}
            compMap={compMap}
            simMode={isBoardView ? 'perfboard' : 'schematic'}
            samples={
              isBoardView
                ? boardSimRef.current?.getSamples() ?? []
                : schSimRef.current?.getSamples() ?? []
            }
            simTick={activeSnapshot?.tick ?? 0}
            expanded={dockExpanded}
            onToggleExpand={() => setDockExpanded((e) => !e)}
            onUpdateScopeProbe={(ch, patch) =>
              setProject((prev) => ({
                ...prev,
                scopeProbes: prev.scopeProbes.map((p) =>
                  p.channel === ch ? { ...p, ...patch } : p,
                ),
              }))
            }
            onUpdateAnalyzerChannel={(ch, patch) =>
              setProject((prev) => ({
                ...prev,
                analyzerChannels: prev.analyzerChannels.map((c) =>
                  c.channel === ch ? { ...c, ...patch } : c,
                ),
              }))
            }
          />
        </div>
      )}

      {/* ================= JSON COMPONENT STUDIO VIEW ================= */}
      {view === 'json_studio' && (
        <JsonComponentStudio
          allComponents={allComponents}
          initialDefId={studioInitialDefId}
          onSaveCustomComponent={(def) => {
            setCustomComponents((prev) => {
              const filtered = prev.filter((c) => c.id !== def.id);
              return [...filtered, def];
            });
            showToast(`Součástka ${def.shortName} uložena do knihovny`);
          }}
          onDeleteCustomComponent={(defId) => {
            setCustomComponents((prev) => prev.filter((c) => c.id !== defId));
            showToast('Vlastní součástka odstraněna');
          }}
        />
      )}

      {/* ================= DEMO PROJECTS GALLERY VIEW ================= */}
      {view === 'demos' && (
        <main className="flex-1 overflow-y-auto p-8 bg-[#07090E]">
          <div className="max-w-5xl mx-auto space-y-6">
            <div className="space-y-1">
              <h1 className="text-2xl font-semibold text-slate-100">
                Ukázkové obvody a laboratoře
              </h1>
              <p className="text-sm text-slate-400">
                Vyberte předpřipravené zapojení se schématem, deskou 30×30 a připojenými sondami
                osciloskopu i logického analyzátoru, nebo založte prázdný projekt.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {DEMO_PROJECTS.map((demo) => (
                <div
                  key={demo.id}
                  className="p-5 bg-[#0F1421] border border-slate-800 rounded-lg flex flex-col justify-between gap-4 hover:border-cyan-500/50 transition-colors"
                >
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <h2 className="text-base font-semibold text-slate-100">{demo.name}</h2>
                    </div>
                    <p className="text-xs text-slate-400 leading-relaxed">{demo.description}</p>
                    <div className="text-[11px] font-mono text-slate-500 pt-1">
                      {demo.components.length} součástek · {demo.schematicWires.length} vodičů ·{' '}
                      {demo.scopeProbes.filter((p) => p.enabled).length} CH osciloskop
                    </div>
                  </div>
                  <div className="flex items-center justify-end">
                    <button
                      onClick={() => handleLoadProject(demo)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold bg-cyan-600 hover:bg-cyan-500 text-white rounded"
                    >
                      <Cpu className="w-3.5 h-3.5" />
                      Otevřít v laboratoři
                    </button>
                  </div>
                </div>
              ))}

              <div className="p-5 bg-[#0B0E17] border border-dashed border-slate-700 rounded-lg flex flex-col justify-between gap-4 hover:border-slate-500 transition-colors">
                <div className="space-y-2">
                  <h2 className="text-base font-semibold text-slate-200">
                    Prázdný projekt (Čisté plátno &amp; Deska 30×30)
                  </h2>
                  <p className="text-xs text-slate-400 leading-relaxed">
                    Začněte od nuly s prázdným schematickým listem a čistou prototypovou deskou
                    30×30 prokovů (rozteč 2,54 mm).
                  </p>
                </div>
                <div className="flex items-center justify-end">
                  <button
                    onClick={() => handleLoadProject(createBlankProject())}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium bg-slate-800 hover:bg-slate-700 text-slate-100 rounded"
                  >
                    <FilePlus2 className="w-3.5 h-3.5" />
                    Vytvořit prázdný obvod
                  </button>
                </div>
              </div>
            </div>
          </div>
        </main>
      )}

      {/* PDF Export Modal */}
      <PdfExportModal
        open={pdfOpen}
        project={project}
        compMap={compMap}
        netlist={dualNetlists.schematic}
        onClose={() => setPdfOpen(false)}
      />

      {/* Non-intrusive Toast Notification */}
      {toast && (
        <div className="fixed bottom-12 right-5 z-50 px-3.5 py-2 bg-[#111622] border border-cyan-500/50 rounded text-xs font-mono text-cyan-200 shadow-xl">
          {toast}
        </div>
      )}
    </div>
  );
}
