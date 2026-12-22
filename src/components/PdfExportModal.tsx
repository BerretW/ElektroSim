import React, { useState } from 'react';
import { FileDown, X } from 'lucide-react';
import { CircuitProject, ComponentDefinition } from '../types/circuit';
import { ComputedNetlist } from '../engine/netlist';
import { exportSchematicToPdf } from '../utils/pdfExport';

interface PdfExportModalProps {
  open: boolean;
  project: CircuitProject;
  compMap: Map<string, ComponentDefinition>;
  netlist: ComputedNetlist;
  onClose: () => void;
}

export const PdfExportModal: React.FC<PdfExportModalProps> = ({
  open,
  project,
  compMap,
  netlist,
  onClose,
}) => {
  const [title, setTitle] = useState(project.name);
  const [author, setAuthor] = useState(project.author || 'LogiLab Bench');
  const [paperSize, setPaperSize] = useState<'a4' | 'a3'>('a4');
  const [theme, setTheme] = useState<'light' | 'dark'>('light');
  const [showGrid, setShowGrid] = useState(true);

  if (!open) return null;

  const handleExport = () => {
    exportSchematicToPdf(project, compMap, netlist, {
      title,
      author,
      paperSize,
      theme,
      showGrid,
    });
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
      onMouseDown={onClose}
    >
      <div
        className="w-full max-w-md bg-[#0F1421] border border-slate-700 rounded-lg shadow-2xl overflow-hidden"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-3.5 border-b border-slate-800 flex items-center justify-between">
          <h2 className="text-sm font-semibold text-slate-100">Export schématu do PDF</h2>
          <button
            onClick={onClose}
            className="p-1 text-slate-400 hover:text-slate-100 rounded hover:bg-slate-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <div className="space-y-1.5">
            <label className="text-xs font-medium text-slate-300">Název výkresu</label>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="w-full bg-[#07090E] border border-slate-700 rounded px-3 py-1.5 text-sm text-slate-100 focus:outline-none focus:border-cyan-500"
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-medium text-slate-300">Autor (razítko výkresu)</label>
            <input
              type="text"
              value={author}
              onChange={(e) => setAuthor(e.target.value)}
              className="w-full bg-[#07090E] border border-slate-700 rounded px-3 py-1.5 text-sm text-slate-100 focus:outline-none focus:border-cyan-500"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-slate-300">Formát listu</label>
              <div className="flex gap-1 bg-[#07090E] p-1 rounded border border-slate-800">
                {(['a4', 'a3'] as const).map((sz) => (
                  <button
                    key={sz}
                    onClick={() => setPaperSize(sz)}
                    className={`flex-1 py-1 text-xs font-mono rounded ${
                      paperSize === sz
                        ? 'bg-cyan-600 text-white'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {sz.toUpperCase()} na šířku
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-slate-300">Barevný režim</label>
              <div className="flex gap-1 bg-[#07090E] p-1 rounded border border-slate-800">
                <button
                  onClick={() => setTheme('light')}
                  className={`flex-1 py-1 text-xs rounded ${
                    theme === 'light'
                      ? 'bg-cyan-600 text-white'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  Tisk (bílý)
                </button>
                <button
                  onClick={() => setTheme('dark')}
                  className={`flex-1 py-1 text-xs rounded ${
                    theme === 'dark'
                      ? 'bg-cyan-600 text-white'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  Tmavý lab
                </button>
              </div>
            </div>
          </div>

          <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={showGrid}
              onChange={(e) => setShowGrid(e.target.checked)}
              className="accent-cyan-500"
            />
            Zahrnout pomocný rastr schématu
          </label>
        </div>

        <div className="px-5 py-3.5 bg-[#0B0E17] border-t border-slate-800 flex items-center justify-end gap-2">
          <button
            onClick={onClose}
            className="px-3.5 py-1.5 text-xs font-medium text-slate-300 hover:text-white rounded"
          >
            Zrušit
          </button>
          <button
            onClick={handleExport}
            className="inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-semibold bg-cyan-600 hover:bg-cyan-500 text-white rounded"
          >
            <FileDown className="w-3.5 h-3.5" />
            Stáhnout vektorové PDF
          </button>
        </div>
      </div>
    </div>
  );
};
