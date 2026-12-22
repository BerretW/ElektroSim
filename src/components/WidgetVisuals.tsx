import React from 'react';
import { ComponentDefinition, ComponentInstance, LogicLevel, VisualPrimitive } from '../types/circuit';

export function logicLevelColor(level: LogicLevel | undefined): string {
  switch (level) {
    case '1':
      return '#10B981'; // Signal Emerald (HIGH)
    case '0':
      return '#475569'; // Cool Slate (LOW)
    case 'X':
      return '#F43F5E'; // Crimson (Conflict)
    default:
      return '#A855F7'; // Violet (Hi-Z / Floating)
  }
}

export function logicLevelTextColor(level: LogicLevel | undefined): string {
  switch (level) {
    case '1':
      return '#34D399';
    case '0':
      return '#94A3B8';
    case 'X':
      return '#FB7185';
    default:
      return '#C084FC';
  }
}

export function logicLevelGlyph(level: LogicLevel | undefined): string {
  switch (level) {
    case '1':
      return '1';
    case '0':
      return '0';
    case 'X':
      return '!';
    default:
      return 'Z';
  }
}

export function renderPrimitive(p: VisualPrimitive, idx: number): React.ReactNode {
  switch (p.type) {
    case 'rect':
      return (
        <rect
          key={idx}
          x={p.x}
          y={p.y}
          width={p.w}
          height={p.h}
          rx={p.rx ?? 0}
          fill={p.fill ?? 'none'}
          stroke={p.stroke ?? 'none'}
          strokeWidth={p.strokeWidth ?? 1}
        />
      );
    case 'circle':
      return (
        <circle
          key={idx}
          cx={p.cx}
          cy={p.cy}
          r={p.r}
          fill={p.fill ?? 'none'}
          stroke={p.stroke ?? 'none'}
          strokeWidth={p.strokeWidth ?? 1}
        />
      );
    case 'line':
      return (
        <line
          key={idx}
          x1={p.x1}
          y1={p.y1}
          x2={p.x2}
          y2={p.y2}
          stroke={p.stroke ?? '#94A3B8'}
          strokeWidth={p.strokeWidth ?? 1.5}
          strokeLinecap="round"
        />
      );
    case 'polyline':
      return (
        <polyline
          key={idx}
          points={p.points}
          fill={p.fill ?? 'none'}
          stroke={p.stroke ?? '#94A3B8'}
          strokeWidth={p.strokeWidth ?? 1.5}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      );
    case 'text':
      return (
        <text
          key={idx}
          x={p.x}
          y={p.y}
          fontSize={p.size ?? 10}
          fill={p.fill ?? '#E2E8F0'}
          textAnchor={p.anchor ?? 'start'}
          fontWeight={p.weight ?? 'normal'}
          fontFamily="IBM Plex Mono, monospace"
          className="select-none pointer-events-none"
        >
          {p.text}
        </text>
      );
  }
}

interface SevenSegState {
  a?: boolean;
  b?: boolean;
  c?: boolean;
  d?: boolean;
  e?: boolean;
  f?: boolean;
  g?: boolean;
  dp?: boolean;
}

function SevenSegmentSvg({
  x,
  y,
  w,
  h,
  segs,
  color,
}: {
  x: number;
  y: number;
  w: number;
  h: number;
  segs: SevenSegState;
  color: string;
}) {
  const off = '#1E293B';
  const strokeW = Math.max(2.6, w * 0.11);
  const padX = w * 0.18;
  const padY = h * 0.12;
  const xL = x + padX;
  const xR = x + w - padX - w * 0.08;
  const yT = y + padY;
  const yM = y + h * 0.5;
  const yB = y + h - padY;
  const g = strokeW * 0.55;

  return (
    <g className="pointer-events-none">
      {/* A top */}
      <line x1={xL + g} y1={yT} x2={xR - g} y2={yT} stroke={segs.a ? color : off} strokeWidth={strokeW} strokeLinecap="round" />
      {/* B top-right */}
      <line x1={xR} y1={yT + g} x2={xR} y2={yM - g} stroke={segs.b ? color : off} strokeWidth={strokeW} strokeLinecap="round" />
      {/* C bottom-right */}
      <line x1={xR} y1={yM + g} x2={xR} y2={yB - g} stroke={segs.c ? color : off} strokeWidth={strokeW} strokeLinecap="round" />
      {/* D bottom */}
      <line x1={xL + g} y1={yB} x2={xR - g} y2={yB} stroke={segs.d ? color : off} strokeWidth={strokeW} strokeLinecap="round" />
      {/* E bottom-left */}
      <line x1={xL} y1={yM + g} x2={xL} y2={yB - g} stroke={segs.e ? color : off} strokeWidth={strokeW} strokeLinecap="round" />
      {/* F top-left */}
      <line x1={xL} y1={yT + g} x2={xL} y2={yM - g} stroke={segs.f ? color : off} strokeWidth={strokeW} strokeLinecap="round" />
      {/* G middle */}
      <line x1={xL + g} y1={yM} x2={xR - g} y2={yM} stroke={segs.g ? color : off} strokeWidth={strokeW} strokeLinecap="round" />
      {/* DP */}
      <circle cx={xR + w * 0.12} cy={yB} r={strokeW * 0.52} fill={segs.dp ? color : off} />
    </g>
  );
}

export function renderSchematicWidget(
  def: ComponentDefinition,
  inst: ComponentInstance,
  instState: Record<string, unknown>,
  onUpdateConfig: (instanceId: string, patch: Record<string, unknown>) => void,
): React.ReactNode {
  const widget = def.schematicVisual.widget;
  if (!widget || widget === 'none') return null;

  const stopProp = (e: React.MouseEvent) => {
    e.stopPropagation();
  };

  switch (widget) {
    case 'toggle': {
      const on = Boolean(inst.config.value);
      return (
        <g
          className="cursor-pointer"
          onMouseDown={stopProp}
          onClick={(e) => {
            e.stopPropagation();
            onUpdateConfig(inst.instanceId, { value: !on });
          }}
        >
          <rect x={10} y={11} width={34} height={18} rx={9} fill={on ? '#065F46' : '#1E293B'} stroke={on ? '#10B981' : '#64748B'} strokeWidth={1.2} />
          <circle cx={on ? 35 : 19} cy={20} r={6.5} fill={on ? '#34D399' : '#94A3B8'} />
          <text x={27} y={34} fontSize={8} fill={on ? '#34D399' : '#94A3B8'} textAnchor="middle" fontFamily="IBM Plex Mono, monospace">
            {on ? 'HIGH' : 'LOW'}
          </text>
        </g>
      );
    }

    case 'button': {
      const pressed = Boolean(inst.config.pressed);
      const activeLow = Boolean(inst.config.activeLow);
      return (
        <g
          className="cursor-pointer"
          onMouseDown={(e) => {
            e.stopPropagation();
            onUpdateConfig(inst.instanceId, { pressed: true });
          }}
          onMouseUp={(e) => {
            e.stopPropagation();
            onUpdateConfig(inst.instanceId, { pressed: false });
          }}
          onMouseLeave={() => {
            if (pressed) onUpdateConfig(inst.instanceId, { pressed: false });
          }}
        >
          <rect x={13} y={10} width={28} height={28} rx={4} fill="#1E293B" stroke="#64748B" strokeWidth={1.2} />
          <circle cx={27} cy={24} r={9} fill={pressed ? '#06B6D4' : '#334155'} stroke={pressed ? '#67E8F9' : '#94A3B8'} strokeWidth={1.5} />
          <text x={27} y={50} fontSize={7.5} fill="#94A3B8" textAnchor="middle" fontFamily="IBM Plex Mono, monospace">
            {activeLow ? '/RST' : 'PUSH'}
          </text>
        </g>
      );
    }

    case 'dip4':
    case 'dip8': {
      const count = widget === 'dip4' ? 4 : 8;
      const bits: number[] = Array.isArray(inst.config.bits)
        ? (inst.config.bits as number[])
        : new Array(count).fill(0);
      return (
        <g>
          <text x={38} y={13} fontSize={7.5} fill="#FCA5A5" textAnchor="middle" fontFamily="IBM Plex Mono, monospace" fontWeight="bold">
            ON ▸
          </text>
          {Array.from({ length: count }, (_, i) => {
            const on = Boolean(bits[i]);
            const y = 16 + i * 20;
            return (
              <g
                key={i}
                className="cursor-pointer"
                onMouseDown={stopProp}
                onClick={(e) => {
                  e.stopPropagation();
                  const next = [...bits];
                  while (next.length < count) next.push(0);
                  next[i] = on ? 0 : 1;
                  onUpdateConfig(inst.instanceId, { bits: next });
                }}
              >
                <text x={14} y={y + 8} fontSize={8} fill="#FECACA" textAnchor="middle" fontFamily="IBM Plex Mono, monospace">
                  {i + 1}
                </text>
                <rect x={22} y={y} width={36} height={10} rx={2} fill="#1F2937" stroke="#991B1B" strokeWidth={0.8} />
                <rect
                  x={on ? 42 : 24}
                  y={y + 1.5}
                  width={14}
                  height={7}
                  rx={1.5}
                  fill={on ? '#F8FAFC' : '#94A3B8'}
                />
              </g>
            );
          })}
        </g>
      );
    }

    case 'led': {
      const lit = Boolean(instState.lit);
      const color = def.schematicVisual.accentColor ?? '#EF4444';
      return (
        <g className="pointer-events-none">
          {lit && <circle cx={30} cy={20} r={13} fill={color} opacity={0.28} />}
          <circle cx={30} cy={20} r={8.5} fill={lit ? color : '#1E293B'} stroke={lit ? '#F8FAFC' : '#475569'} strokeWidth={1.4} />
          {lit && <circle cx={27} cy={17} r={2.2} fill="#FFFFFF" opacity={0.75} />}
        </g>
      );
    }

    case 'led_bar_8':
    case 'led_bar_10': {
      const count = widget === 'led_bar_8' ? 8 : 10;
      const segs: boolean[] = Array.isArray(instState.segments)
        ? (instState.segments as boolean[])
        : new Array(count).fill(false);
      return (
        <g className="pointer-events-none">
          {Array.from({ length: count }, (_, i) => {
            const lit = Boolean(segs[i]);
            let col = '#10B981';
            if (count === 10) {
              if (i >= 8) col = '#EF4444';
              else if (i >= 6) col = '#F59E0B';
            }
            const y = 14 + i * 20;
            return (
              <g key={i}>
                <rect
                  x={22}
                  y={y}
                  width={44}
                  height={11}
                  rx={2}
                  fill={lit ? col : '#1E293B'}
                  stroke={lit ? '#E2E8F0' : '#334155'}
                  strokeWidth={0.8}
                />
                {lit && <rect x={24} y={y + 2} width={40} height={3} rx={1} fill="#FFFFFF" opacity={0.35} />}
              </g>
            );
          })}
        </g>
      );
    }

    case 'seven_seg_raw':
    case 'seven_seg_hex': {
      const segs = (instState.segs as SevenSegState) ?? {};
      const color = def.schematicVisual.accentColor ?? '#EF4444';
      const h = widget === 'seven_seg_hex' ? 112 : 172;
      return (
        <g className="pointer-events-none">
          <SevenSegmentSvg x={24} y={16} w={58} h={h - 28} segs={segs} color={color} />
          {widget === 'seven_seg_hex' && (
            <text x={53} y={14} fontSize={8} fill="#67E8F9" textAnchor="middle" fontFamily="IBM Plex Mono, monospace">
              HEX: {typeof instState.value === 'number' ? instState.value.toString(16).toUpperCase() : '--'}
            </text>
          )}
        </g>
      );
    }

    case 'clock': {
      const high = Boolean(instState.high);
      const freq = Number(inst.config.freqHz ?? 2);
      const enabled = inst.config.enabled !== false;
      return (
        <g
          className="cursor-pointer"
          onMouseDown={stopProp}
          onClick={(e) => {
            e.stopPropagation();
            onUpdateConfig(inst.instanceId, { enabled: !enabled });
          }}
        >
          <polyline
            points="12,32 18,32 18,18 28,18 28,32 38,32 38,18 48,18 48,32 56,32"
            fill="none"
            stroke={high ? '#06B6D4' : '#475569'}
            strokeWidth={1.8}
          />
          <text x={36} y={48} fontSize={8.5} fill="#CBD5E1" textAnchor="middle" fontFamily="IBM Plex Mono, monospace">
            {enabled ? `${freq} Hz` : 'STOP'}
          </text>
        </g>
      );
    }

    case 'buzzer': {
      const active = Boolean(instState.active);
      return (
        <g className="pointer-events-none">
          <circle cx={32} cy={26} r={14} fill={active ? '#78350F' : '#1E293B'} stroke={active ? '#F59E0B' : '#64748B'} strokeWidth={1.5} />
          <circle cx={32} cy={26} r={4} fill={active ? '#FBBF24' : '#475569'} />
          <text x={32} y={50} fontSize={8} fill={active ? '#FDE68A' : '#94A3B8'} textAnchor="middle" fontFamily="IBM Plex Mono, monospace">
            {active ? 'TONE' : 'PIEZO'}
          </text>
        </g>
      );
    }

    case 'ne555_module': {
      const outHi = Boolean(instState.outHi);
      const freq = Number(inst.config.freqHz ?? 4);
      return (
        <g className="pointer-events-none">
          <text x={50} y={20} fontSize={9} fill="#93C5FD" textAnchor="middle" fontFamily="IBM Plex Mono, monospace" fontWeight="bold">
            NE555 MOD
          </text>
          <circle cx={26} cy={38} r={5} fill="#1E3A8A" stroke="#60A5FA" strokeWidth={1} />
          <circle cx={44} cy={38} r={5} fill="#1E3A8A" stroke="#60A5FA" strokeWidth={1} />
          <circle cx={74} cy={38} r={4} fill={outHi ? '#EF4444' : '#334155'} />
          <text x={66} y={51} fontSize={8} fill="#BFDBFE" textAnchor="middle" fontFamily="IBM Plex Mono, monospace">
            {freq} Hz
          </text>
        </g>
      );
    }

    case 'pam8403_module': {
      const sig = Boolean(instState.signalL || instState.signalR);
      return (
        <g className="pointer-events-none">
          <text x={50} y={22} fontSize={9.5} fill="#FCA5A5" textAnchor="middle" fontFamily="IBM Plex Mono, monospace" fontWeight="bold">
            PAM8403
          </text>
          <text x={50} y={35} fontSize={7.5} fill="#FDA4AF" textAnchor="middle" fontFamily="IBM Plex Mono, monospace">
            2×3W AMP
          </text>
          <rect x={28} y={46} width={44} height={24} rx={3} fill="#1F0A10" stroke="#F87171" strokeWidth={1} />
          <circle cx={50} cy={58} r={7} fill={sig ? '#10B981' : '#334155'} />
          <text x={50} y={84} fontSize={8} fill={sig ? '#34D399' : '#94A3B8'} textAnchor="middle" fontFamily="IBM Plex Mono, monospace">
            {sig ? 'AUDIO ACT' : 'IDLE'}
          </text>
        </g>
      );
    }

    case 'tm1637_module': {
      const txt = String(instState.displayText ?? '0000');
      return (
        <g className="pointer-events-none">
          <text x={61} y={20} fontSize={9} fill="#7DD3FC" textAnchor="middle" fontFamily="IBM Plex Mono, monospace" fontWeight="bold">
            TM1637 4-DIG
          </text>
          <rect x={18} y={30} width={86} height={34} rx={3} fill="#090D16" stroke="#334155" strokeWidth={1} />
          <text x={61} y={53} fontSize={18} fill="#EF4444" textAnchor="middle" fontFamily="IBM Plex Mono, monospace" fontWeight="bold" letterSpacing={2}>
            {txt}
          </text>
          <text x={61} y={82} fontSize={7.5} fill="#94A3B8" textAnchor="middle" fontFamily="IBM Plex Mono, monospace">
            CLK COUNT
          </text>
        </g>
      );
    }

    default:
      return null;
  }
}

export function renderPerfboardComponent(
  def: ComponentDefinition,
  inst: ComponentInstance,
  instState: Record<string, unknown>,
  pitch: number,
  onUpdateConfig: (instanceId: string, patch: Record<string, unknown>) => void,
): React.ReactNode {
  const pv = def.perfboardVisual;
  const wPx = pv.widthHoles * pitch;
  const hPx = pv.heightHoles * pitch;
  const pad = pitch * 0.34;
  const stopProp = (e: React.MouseEvent) => e.stopPropagation();

  switch (pv.bodyStyle) {
    case 'dip': {
      return (
        <g>
          {/* Metallic IC leads */}
          {def.pins.map((pin) => (
            <rect
              key={pin.id}
              x={pin.holeX * pitch - 3.5}
              y={pin.holeY * pitch - 3.5}
              width={7}
              height={7}
              rx={1.5}
              fill="#CBD5E1"
              stroke="#475569"
              strokeWidth={0.8}
            />
          ))}
          {/* Epoxy IC package */}
          <rect
            x={pitch * 0.22}
            y={-pad}
            width={Math.max(pitch * 0.6, wPx - pitch * 0.44)}
            height={hPx + pad * 2}
            rx={3}
            fill={pv.bodyColor}
            stroke={pv.accentColor ?? '#475569'}
            strokeWidth={1.3}
          />
          {/* Top DIP notch */}
          <path
            d={`M ${wPx / 2 - 6} ${-pad} A 6 6 0 0 0 ${wPx / 2 + 6} ${-pad}`}
            fill="#07090E"
            stroke="#64748B"
            strokeWidth={0.9}
            className="pointer-events-none"
          />
          {/* Pin 1 dot */}
          <circle cx={pitch * 0.55} cy={2} r={2.5} fill="#94A3B8" className="pointer-events-none" />
          {/* Laser-etched label */}
          <text
            x={wPx / 2}
            y={hPx / 2 + 3}
            fontSize={9}
            fill="#E2E8F0"
            textAnchor="middle"
            fontFamily="IBM Plex Mono, monospace"
            fontWeight="bold"
            transform={hPx > wPx ? `rotate(-90 ${wPx / 2} ${hPx / 2})` : undefined}
            className="pointer-events-none select-none"
          >
            {inst.designator} · {pv.silkLabel}
          </text>
        </g>
      );
    }

    case 'led': {
      const lit = Boolean(instState.lit);
      const col = pv.accentColor ?? '#EF4444';
      const cx = wPx / 2;
      const cy = 0;
      return (
        <g>
          {lit && <circle cx={cx} cy={cy} r={pitch * 0.68} fill={col} opacity={0.32} className="pointer-events-none" />}
          <circle cx={cx} cy={cy} r={pitch * 0.46} fill={lit ? col : '#1E293B'} stroke={lit ? '#F8FAFC' : col} strokeWidth={1.5} />
          {lit && <circle cx={cx - 3} cy={cy - 3} r={2.5} fill="#FFFFFF" opacity={0.8} className="pointer-events-none" />}
        </g>
      );
    }

    case 'led_bar': {
      const count = pv.widget === 'led_bar_10' ? 10 : 8;
      const segs: boolean[] = Array.isArray(instState.segments)
        ? (instState.segments as boolean[])
        : new Array(count).fill(false);
      return (
        <g>
          <rect
            x={-pad * 0.4}
            y={-pad}
            width={wPx + pad * 0.8}
            height={hPx + pad * 2}
            rx={3}
            fill="#0B0F19"
            stroke="#475569"
            strokeWidth={1.3}
          />
          {Array.from({ length: count }, (_, i) => {
            const lit = Boolean(segs[i]);
            let col = '#10B981';
            if (count === 10) {
              if (i >= 8) col = '#EF4444';
              else if (i >= 6) col = '#F59E0B';
            }
            return (
              <rect
                key={i}
                x={pitch * 0.45}
                y={i * pitch - pitch * 0.3}
                width={wPx - pitch * 0.9}
                height={pitch * 0.6}
                rx={1.5}
                fill={lit ? col : '#1E293B'}
                stroke={lit ? '#F8FAFC' : '#334155'}
                strokeWidth={0.7}
                className="pointer-events-none"
              />
            );
          })}
        </g>
      );
    }

    case 'seven_seg': {
      const segs = (instState.segs as SevenSegState) ?? {};
      const col = pv.accentColor ?? '#EF4444';
      return (
        <g>
          <rect
            x={-pad * 0.5}
            y={-pad}
            width={wPx + pad}
            height={hPx + pad * 2}
            rx={4}
            fill={pv.bodyColor}
            stroke="#475569"
            strokeWidth={1.4}
          />
          <SevenSegmentSvg
            x={pitch * 0.3}
            y={-pad * 0.5}
            w={wPx - pitch * 0.6}
            h={hPx + pad}
            segs={segs}
            color={col}
          />
        </g>
      );
    }

    case 'dip_switch': {
      const count = pv.widget === 'dip4' ? 4 : 8;
      const bits: number[] = Array.isArray(inst.config.bits)
        ? (inst.config.bits as number[])
        : new Array(count).fill(0);
      return (
        <g>
          {/* Red casing is draggable; inner sliders toggle bits */}
          <rect
            x={-pad * 0.4}
            y={-pad}
            width={wPx + pad * 0.8}
            height={hPx + pad * 2}
            rx={3}
            fill={pv.bodyColor}
            stroke="#FCA5A5"
            strokeWidth={1.2}
          />
          {Array.from({ length: count }, (_, i) => {
            const on = Boolean(bits[i]);
            return (
              <g
                key={i}
                className="cursor-pointer"
                onMouseDown={stopProp}
                onClick={(e) => {
                  e.stopPropagation();
                  const next = [...bits];
                  while (next.length < count) next.push(0);
                  next[i] = on ? 0 : 1;
                  onUpdateConfig(inst.instanceId, { bits: next });
                }}
              >
                <rect
                  x={pitch * 0.55}
                  y={i * pitch - pitch * 0.25}
                  width={wPx - pitch * 1.1}
                  height={pitch * 0.5}
                  rx={1.5}
                  fill="#1F2937"
                />
                <rect
                  x={on ? wPx - pitch * 1.15 : pitch * 0.62}
                  y={i * pitch - pitch * 0.2}
                  width={pitch * 0.54}
                  height={pitch * 0.4}
                  rx={1}
                  fill={on ? '#FFFFFF' : '#94A3B8'}
                />
              </g>
            );
          })}
        </g>
      );
    }

    case 'tact_switch': {
      const pressed = Boolean(inst.config.pressed);
      return (
        <g>
          {/* Outer housing is draggable */}
          <rect x={-pad * 0.5} y={-pad * 0.5} width={wPx + pad} height={hPx + pad} rx={4} fill="#334155" stroke="#94A3B8" strokeWidth={1.3} />
          {/* Center tactile button cap triggers momentary press */}
          <circle
            cx={wPx / 2}
            cy={hPx / 2}
            r={pitch * 0.52}
            fill={pressed ? '#06B6D4' : '#0F172A'}
            stroke="#CBD5E1"
            strokeWidth={1.4}
            className="cursor-pointer"
            onMouseDown={(e) => {
              e.stopPropagation();
              onUpdateConfig(inst.instanceId, { pressed: true });
            }}
            onMouseUp={(e) => {
              e.stopPropagation();
              onUpdateConfig(inst.instanceId, { pressed: false });
            }}
            onMouseLeave={() => {
              if (pressed) onUpdateConfig(inst.instanceId, { pressed: false });
            }}
          />
          <text x={wPx / 2} y={hPx + pad + 9} fontSize={7.5} fill="#CBD5E1" textAnchor="middle" fontFamily="IBM Plex Mono, monospace" className="pointer-events-none select-none">
            {inst.designator}
          </text>
        </g>
      );
    }

    case 'toggle_switch': {
      const on = Boolean(inst.config.value);
      return (
        <g>
          {/* Outer housing is draggable */}
          <rect x={-pad * 0.5} y={-pad * 0.5} width={wPx + pad} height={hPx + pad} rx={4} fill="#1E293B" stroke={on ? '#10B981' : '#64748B'} strokeWidth={1.4} />
          {/* Center lever toggles state */}
          <circle
            cx={wPx / 2}
            cy={hPx / 2}
            r={pitch * 0.34}
            fill={on ? '#10B981' : '#475569'}
            stroke="#E2E8F0"
            strokeWidth={1}
            className="cursor-pointer"
            onMouseDown={stopProp}
            onClick={(e) => {
              e.stopPropagation();
              onUpdateConfig(inst.instanceId, { value: !on });
            }}
          />
        </g>
      );
    }

    case 'buzzer': {
      const active = Boolean(instState.active);
      return (
        <g>
          <circle cx={wPx / 2} cy={hPx / 2} r={pitch * 1.15} fill="#0F172A" stroke={active ? '#F59E0B' : '#64748B'} strokeWidth={1.6} />
          <circle cx={wPx / 2} cy={hPx / 2} r={pitch * 0.3} fill={active ? '#FBBF24' : '#334155'} className="pointer-events-none" />
        </g>
      );
    }

    case 'sip_resistor': {
      return (
        <g>
          <rect x={-pad * 0.7} y={-pad} width={pad * 1.4} height={hPx + pad * 2} rx={3} fill={pv.bodyColor} stroke="#FDE68A" strokeWidth={1} />
        </g>
      );
    }

    case 'header_pin': {
      return (
        <g>
          <rect x={-pitch * 0.38} y={-pitch * 0.38} width={pitch * 0.76} height={pitch * 0.76} rx={2} fill={pv.bodyColor} stroke="#F8FAFC" strokeWidth={1.1} />
          <text x={0} y={-pitch * 0.52} fontSize={7.5} fill="#E2E8F0" textAnchor="middle" fontFamily="IBM Plex Mono, monospace" className="pointer-events-none select-none">
            {pv.silkLabel}
          </text>
        </g>
      );
    }

    case 'module_pcb':
    default: {
      return (
        <g>
          <rect
            x={-pad * 0.6}
            y={-pad * 0.6}
            width={wPx + pad * 1.2}
            height={hPx + pad * 1.2}
            rx={4}
            fill={pv.bodyColor}
            stroke={pv.accentColor ?? '#94A3B8'}
            strokeWidth={1.5}
          />
          <text
            x={wPx / 2}
            y={hPx / 2 + 3}
            fontSize={8.5}
            fill="#F8FAFC"
            textAnchor="middle"
            fontFamily="IBM Plex Mono, monospace"
            fontWeight="bold"
            className="pointer-events-none select-none"
          >
            {pv.silkLabel}
          </text>
        </g>
      );
    }
  }
}
