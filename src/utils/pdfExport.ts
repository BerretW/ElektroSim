import { jsPDF } from 'jspdf';
import { CircuitProject, ComponentDefinition, Point2D } from '../types/circuit';
import { ComputedNetlist, getSchematicPinWorldPos } from '../engine/netlist';

export interface PdfExportOptions {
  paperSize: 'a4' | 'a3';
  theme: 'light' | 'dark';
  title: string;
  author: string;
  showGrid: boolean;
}

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return [100, 116, 139];
  const n = parseInt(clean, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export function exportSchematicToPdf(
  project: CircuitProject,
  compMap: Map<string, ComponentDefinition>,
  netlist: ComputedNetlist,
  options: PdfExportOptions,
): void {
  const doc = new jsPDF({
    orientation: 'landscape',
    unit: 'mm',
    format: options.paperSize,
  });

  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const margin = 10;
  const isDark = options.theme === 'dark';

  // Sheet background
  if (isDark) {
    doc.setFillColor(7, 9, 14);
    doc.rect(0, 0, pageW, pageH, 'F');
  } else {
    doc.setFillColor(255, 255, 255);
    doc.rect(0, 0, pageW, pageH, 'F');
  }

  // Outer engineering border
  const frameStroke: [number, number, number] = isDark ? [51, 65, 85] : [30, 41, 59];
  doc.setDrawColor(...frameStroke);
  doc.setLineWidth(0.5);
  doc.rect(margin, margin, pageW - margin * 2, pageH - margin * 2);
  doc.setLineWidth(0.2);
  doc.rect(margin + 1.5, margin + 1.5, pageW - (margin + 1.5) * 2, pageH - (margin + 1.5) * 2);

  // Compute bounding box of schematic in grid units
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  const expand = (x: number, y: number) => {
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
  };

  for (const inst of project.components) {
    const def = compMap.get(inst.defId);
    if (!def) continue;
    const w =
      inst.schRotation === 90 || inst.schRotation === 270
        ? def.schematicVisual.height
        : def.schematicVisual.width;
    const h =
      inst.schRotation === 90 || inst.schRotation === 270
        ? def.schematicVisual.width
        : def.schematicVisual.height;
    expand(inst.schX - 1, inst.schY - 1);
    expand(inst.schX + w + 1, inst.schY + h + 1);
  }
  for (const wire of project.schematicWires) {
    for (const p of wire.points) expand(p.x, p.y);
  }
  for (const lbl of project.netLabels) {
    expand(lbl.x, lbl.y);
    expand(lbl.x + 2, lbl.y);
  }

  if (!Number.isFinite(minX)) {
    minX = 0;
    minY = 0;
    maxX = 40;
    maxY = 25;
  }

  const drawAreaX = margin + 8;
  const drawAreaY = margin + 8;
  const drawAreaW = pageW - (margin + 8) * 2;
  const drawAreaH = pageH - (margin + 8) * 2 - 22; // leave space for title block

  const spanX = Math.max(10, maxX - minX);
  const spanY = Math.max(8, maxY - minY);
  const mmPerGrid = Math.min(7.2, Math.min(drawAreaW / spanX, drawAreaH / spanY));

  const offsetX = drawAreaX + (drawAreaW - spanX * mmPerGrid) / 2 - minX * mmPerGrid;
  const offsetY = drawAreaY + (drawAreaH - spanY * mmPerGrid) / 2 - minY * mmPerGrid;

  const gx = (x: number) => offsetX + x * mmPerGrid;
  const gy = (y: number) => offsetY + y * mmPerGrid;

  // Optional faint CAD grid
  if (options.showGrid) {
    doc.setDrawColor(...(isDark ? ([20, 29, 46] as [number, number, number]) : ([236, 240, 246] as [number, number, number])));
    doc.setLineWidth(0.1);
    for (let x = Math.floor(minX); x <= Math.ceil(maxX); x++) {
      doc.line(gx(x), drawAreaY, gx(x), drawAreaY + drawAreaH);
    }
    for (let y = Math.floor(minY); y <= Math.ceil(maxY); y++) {
      doc.line(drawAreaX, gy(y), drawAreaX + drawAreaW, gy(y));
    }
  }

  // Wires
  const wireColor: [number, number, number] = isDark ? [16, 185, 129] : [15, 118, 110];
  doc.setDrawColor(...wireColor);
  doc.setLineWidth(0.45);
  for (const wire of project.schematicWires) {
    for (let i = 1; i < wire.points.length; i++) {
      const a = wire.points[i - 1];
      const b = wire.points[i];
      doc.line(gx(a.x), gy(a.y), gx(b.x), gy(b.y));
    }
  }

  // Junction dots
  doc.setFillColor(...wireColor);
  for (const j of netlist.junctions) {
    doc.circle(gx(j.x), gy(j.y), 0.75, 'F');
  }

  // Components
  const bodyFill: [number, number, number] = isDark ? [17, 24, 39] : [248, 250, 252];
  const bodyStroke: [number, number, number] = isDark ? [56, 189, 248] : [15, 23, 42];
  const textMain: [number, number, number] = isDark ? [241, 245, 249] : [15, 23, 42];
  const textSub: [number, number, number] = isDark ? [148, 163, 184] : [71, 85, 105];

  for (const inst of project.components) {
    const def = compMap.get(inst.defId);
    if (!def) continue;
    const isRot90 = inst.schRotation === 90 || inst.schRotation === 270;
    const wGrid = isRot90 ? def.schematicVisual.height : def.schematicVisual.width;
    const hGrid = isRot90 ? def.schematicVisual.width : def.schematicVisual.height;

    const bx = gx(inst.schX + 0.45);
    const by = gy(inst.schY + 0.25);
    const bw = Math.max(2, (wGrid - 0.9) * mmPerGrid);
    const bh = Math.max(2, (hGrid - 0.5) * mmPerGrid);

    doc.setFillColor(...bodyFill);
    const customStroke = def.schematicVisual.accentColor && isDark
      ? hexToRgb(def.schematicVisual.accentColor)
      : bodyStroke;
    doc.setDrawColor(...customStroke);
    doc.setLineWidth(0.4);
    doc.roundedRect(bx, by, bw, bh, 0.8, 0.8, 'FD');

    // Designator & Part Name
    doc.setFont('courier', 'bold');
    doc.setFontSize(Math.max(6.5, mmPerGrid * 1.45));
    doc.setTextColor(...textMain);
    doc.text(inst.designator, gx(inst.schX + wGrid / 2), gy(inst.schY) - 1, { align: 'center' });

    doc.setFontSize(Math.max(6, mmPerGrid * 1.25));
    doc.text(def.shortName, bx + bw / 2, by + bh / 2 + 1, { align: 'center' });

    doc.setFont('courier', 'normal');
    doc.setFontSize(Math.max(4.5, mmPerGrid * 0.9));
    doc.setTextColor(...textSub);
    doc.text(def.package, bx + bw / 2, by + bh - 1.4, { align: 'center' });

    // Pins
    for (const pin of def.pins) {
      const wp: Point2D = getSchematicPinWorldPos(inst, def, pin);
      const px = gx(wp.x);
      const py = gy(wp.y);
      const cx = bx + bw / 2;
      const cy = by + bh / 2;
      // Draw stub toward body edge
      const stubX = Math.max(bx, Math.min(bx + bw, px));
      const stubY = Math.max(by, Math.min(by + bh, py));
      doc.setDrawColor(...bodyStroke);
      doc.setLineWidth(0.35);
      doc.line(px, py, stubX, stubY);
      doc.setFillColor(...bodyStroke);
      doc.circle(px, py, 0.55, 'F');

      // Pin label inside body
      const dx = cx - px;
      const dy = cy - py;
      let lx = stubX;
      let ly = stubY + 0.9;
      let align: 'left' | 'right' | 'center' = 'center';
      if (Math.abs(dx) >= Math.abs(dy)) {
        if (dx > 0) {
          lx = stubX + 1.1;
          align = 'left';
        } else {
          lx = stubX - 1.1;
          align = 'right';
        }
      } else {
        ly = dy > 0 ? stubY + 2.5 : stubY - 1.2;
      }
      doc.setFontSize(Math.max(4.8, mmPerGrid * 0.95));
      doc.setTextColor(...textMain);
      doc.text(pin.name, lx, ly, { align });
    }
  }

  // Net Labels
  for (const lbl of project.netLabels) {
    const lx = gx(lbl.x);
    const ly = gy(lbl.y);
    doc.setFillColor(...(isDark ? ([30, 41, 59] as [number, number, number]) : ([254, 243, 199] as [number, number, number])));
    doc.setDrawColor(217, 119, 6);
    doc.setLineWidth(0.3);
    doc.rect(lx + 1, ly - 2.1, Math.max(9, lbl.name.length * 1.9 + 3), 4.2, 'FD');
    doc.setFont('courier', 'bold');
    doc.setFontSize(6.5);
    doc.setTextColor(...(isDark ? ([253, 230, 138] as [number, number, number]) : ([146, 64, 14] as [number, number, number])));
    doc.text(lbl.name, lx + 2.3, ly + 0.9);
  }

  // Engineering Title Block (bottom-right)
  const tbW = 108;
  const tbH = 22;
  const tbX = pageW - margin - 1.5 - tbW;
  const tbY = pageH - margin - 1.5 - tbH;

  doc.setFillColor(...(isDark ? ([15, 20, 33] as [number, number, number]) : ([248, 250, 252] as [number, number, number])));
  doc.setDrawColor(...frameStroke);
  doc.setLineWidth(0.4);
  doc.rect(tbX, tbY, tbW, tbH, 'FD');
  doc.line(tbX, tbY + 9, tbX + tbW, tbY + 9);
  doc.line(tbX, tbY + 15.5, tbX + tbW, tbY + 15.5);
  doc.line(tbX + 64, tbY + 9, tbX + 64, tbY + tbH);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(...textMain);
  doc.text(options.title || project.name, tbX + 3, tbY + 6);

  doc.setFont('courier', 'normal');
  doc.setFontSize(7.2);
  doc.setTextColor(...textSub);
  doc.text(`Autor: ${options.author || project.author}`, tbX + 3, tbY + 13.3);
  doc.text(`Datum: ${new Date().toISOString().slice(0, 10)}`, tbX + 67, tbY + 13.3);
  doc.text(
    `Soucastky: ${project.components.length}  Uzly: ${netlist.nets.length}`,
    tbX + 3,
    tbY + 19.8,
  );
  doc.text(`Format: ${options.paperSize.toUpperCase()} · LogiLab`, tbX + 67, tbY + 19.8);

  const safeName = (options.title || project.name)
    .toLowerCase()
    .replace(/[^a-z0-9]+/gi, '_')
    .replace(/^_|_$/g, '');
  doc.save(`${safeName || 'schema'}.pdf`);
}
