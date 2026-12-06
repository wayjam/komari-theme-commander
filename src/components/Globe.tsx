import { useEffect, useLayoutEffect, useRef, useMemo, useCallback, useImperativeHandle, useState, forwardRef, memo } from 'react';
import { createPortal } from 'react-dom';
import createGlobe, { type Marker, type Arc } from 'cobe';
import type { NodeWithStatus } from '@/services/api';
import { extractRegionEmoji, extractRegionText } from '@/lib/utils';
import { getCoords } from '@/data/regionCoords';
import type { VisualTheme } from '@/hooks/useTheme';
import { getGlobeAutoSpinFps, type GlobeMarkerStyle } from '@/lib/globe-performance';
import { useTranslation } from 'react-i18next';
import { WifiOff } from 'lucide-react';

export type { GlobeMarkerStyle } from '@/lib/globe-performance';
interface GlobeProps {
  nodes: NodeWithStatus[];
  theme: VisualTheme;
  className?: string;
  selectedNodeId?: string | null;
  onSelectNode?: (uuid: string) => void;
  onClearSelection?: () => void;
  hubNodeUuid?: string | null;
  respectReducedMotion?: boolean;
  autoRotate?: boolean;
  markerStyle?: 'rich' | 'calm' | 'lite';
}

export interface GlobeHandle {
  rotateToLocation: (lat: number, lng: number) => void;
}

const THEME_CONFIG = {
  lumina: {
    dark: 0 as const,
    baseColor: [0.82, 0.88, 0.95] as [number, number, number],
    glowColor: [0.58, 0.82, 0.9] as [number, number, number],
    markerColor: [0.12, 0.55, 0.72] as [number, number, number],
    arcColor: [0.1, 0.62, 0.82] as [number, number, number],
    mapBrightness: 9.5,
    diffuse: 1.0,
    markerElevation: 0,
    scale: 1.0,
    enableArcs: true,
  },
  deepspace: {
    dark: 1 as const,
    baseColor: [0.15, 0.18, 0.28] as [number, number, number],
    glowColor: [0.0, 0.55, 0.74] as [number, number, number],
    markerColor: [0.0, 1.0, 0.9] as [number, number, number],
    arcColor: [0.35, 1.0, 0.85] as [number, number, number],
    mapBrightness: 6.25,
    diffuse: 1.4,
    markerElevation: 0.012,
    scale: 0.98,
    enableArcs: true,
  },
  clean: {
    dark: 0 as const,
    baseColor: [0.9, 0.9, 0.92] as [number, number, number],
    glowColor: [0.88, 0.88, 0.92] as [number, number, number],
    markerColor: [0.3, 0.4, 0.8] as [number, number, number],
    arcColor: [0.3, 0.4, 0.8] as [number, number, number],
    mapBrightness: 8,
    diffuse: 1.2,
    markerElevation: 0,
    scale: 1.0,
    enableArcs: false,
  },
};

const ARC_WIDTH = 0.7;
const ARC_HEIGHT = 0.32;
const MAX_ARCS = 8;
const OFFLINE_MARKER_COLOR: [number, number, number] = [1, 0.2, 0.2];
const MIXED_MARKER_COLOR: [number, number, number] = [1, 0.62, 0.16];
type RegionStatus = 'online' | 'mixed' | 'offline';
interface RegionMarker extends Marker {
  id: string;
  emoji: string;
  regionText: string;
  totalNodes: number;
  onlineNodes: number;
  status: RegionStatus;
  primaryNodeId: string;
  netUp: number;
  netDown: number;
  nodes: {
    uuid: string;
    name: string;
    status: 'online' | 'offline';
  }[];
}

function emojiToId(emoji: string): string {
  const parts = [...emoji].map(ch => ch.codePointAt(0)!.toString(16).toUpperCase());
  return `region-${parts.join('-')}`;
}

function latLngToAngles(lat: number, lng: number): [number, number] {
  return [
    Math.PI - ((lng * Math.PI) / 180 - Math.PI / 2),
    (lat * Math.PI) / 180,
  ];
}

function getGlobeDpr(canvasCssSize: number): number {
  const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
  const isNarrow = typeof window !== 'undefined' && window.innerWidth < 640;
  if (isNarrow) return Math.min(dpr, 2);
  if (dpr >= 2 && canvasCssSize <= 720) return Math.min(dpr, 2.5);
  return Math.min(dpr, 2);
}

function getMapSamples(canvasCssSize: number, markerStyle: GlobeMarkerStyle): number {
  const dpr = getGlobeDpr(canvasCssSize);
  const backing = canvasCssSize * dpr;
  const lite = markerStyle === 'lite';
  const isNarrow = typeof window !== 'undefined' && window.innerWidth < 640;
  if (isNarrow || lite) {
    return backing >= 1000 ? 10000 : 8000;
  }
  if (backing >= 1400) return 16000;
  if (backing >= 1100) return 14000;
  if (backing >= 800) return 12000;
  return 10000;
}

interface GlobeRenderProfile {
  devicePixelRatio: number;
  mapSamples: number;
  autoSpinFps: number;
}

function getGlobeRenderProfile(
  canvasCssSize: number,
  markerStyle: GlobeMarkerStyle,
): GlobeRenderProfile {
  return {
    devicePixelRatio: getGlobeDpr(canvasCssSize),
    mapSamples: getMapSamples(canvasCssSize, markerStyle),
    autoSpinFps: getGlobeAutoSpinFps(markerStyle),
  };
}

function toCobeMarkers(regions: RegionMarker[], style: GlobeMarkerStyle): Marker[] {
  if (style === 'lite') {
    return regions.map(({ location, size, color }) => ({ location, size, color }));
  }
  return regions;
}

function toCobeArcs(arcs: Arc[], style: GlobeMarkerStyle): Arc[] {
  if (style === 'lite') {
    return arcs.map(({ from, to }) => ({ from, to }));
  }
  return arcs;
}

export const Globe = forwardRef<GlobeHandle, GlobeProps>(function Globe(
  {
    nodes,
    theme,
    className,
    selectedNodeId,
    onSelectNode,
    onClearSelection,
    hubNodeUuid = null,
    respectReducedMotion = false,
    autoRotate = true,
    markerStyle = 'rich',
  },
  ref
) {
  const canvasHostRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const globeRef = useRef<ReturnType<typeof createGlobe> | null>(null);
  const phiRef = useRef(0);
  const thetaRef = useRef(0.15);
  const targetPhiRef = useRef<number | null>(null);
  const targetThetaRef = useRef<number | null>(null);
  const widthRef = useRef(0);
  const pointerInteracting = useRef<number | null>(null);
  const pointerInteractionMovement = useRef(0);
  const [cobeWrapper, setCobeWrapper] = useState<HTMLElement | null>(null);
  const [globeReady, setGlobeReady] = useState(false);
  const globeSlotRef = useRef<HTMLDivElement>(null);
  const [radarPortalRoot, setRadarPortalRoot] = useState<HTMLElement | null>(null);
  const bindGlobeSlot = useCallback((el: HTMLDivElement | null) => {
    globeSlotRef.current = el;
    setRadarPortalRoot(el);
  }, []);
  const loopControlRef = useRef<{ start: () => void } | null>(null);
  const applyRenderProfileRef = useRef<((cssSize: number) => void) | null>(null);
  const rotateToLocation = useCallback((lat: number, lng: number) => {
    const [phi, theta] = latLngToAngles(lat, lng);
    targetPhiRef.current = phi;
    targetThetaRef.current = theta;
  }, []);
  useImperativeHandle(ref, () => ({ rotateToLocation }), [rotateToLocation]);
  const regionMarkers = useMemo<RegionMarker[]>(() => {
    const config = THEME_CONFIG[theme];
    const byEmoji = new Map<string, {
      emoji: string;
      regionText: string;
      location: [number, number];
      total: number;
      online: number;
      netUp: number;
      netDown: number;
      primaryNodeId: string;
      primaryNodeOnline: boolean;
      nodes: {
        uuid: string;
        name: string;
        status: 'online' | 'offline';
      }[];
    }>();
    for (const node of nodes) {
      const emoji = extractRegionEmoji(node.region);
      if (!emoji) continue;
      const coords = getCoords(emoji);
      if (coords[0] === 0 && coords[1] === 0) continue;
      const isOnline = node.status === 'online';
      const nodeUp = isOnline ? (node.stats?.network.up ?? 0) : 0;
      const nodeDown = isOnline ? (node.stats?.network.down ?? 0) : 0;
      const existing = byEmoji.get(emoji);
      if (existing) {
        existing.total += 1;
        existing.nodes.push({ uuid: node.uuid, name: node.name, status: node.status });
        if (isOnline) {
          existing.online += 1;
          existing.netUp += nodeUp;
          existing.netDown += nodeDown;
          if (!existing.primaryNodeOnline) {
            existing.primaryNodeId = node.uuid;
            existing.primaryNodeOnline = true;
          }
        }
      } else {
        byEmoji.set(emoji, {
          emoji,
          regionText: extractRegionText(node.region),
          location: coords,
          total: 1,
          online: isOnline ? 1 : 0,
          netUp: nodeUp,
          netDown: nodeDown,
          primaryNodeId: node.uuid,
          primaryNodeOnline: isOnline,
          nodes: [{ uuid: node.uuid, name: node.name, status: node.status }],
        });
      }
    }
    return Array.from(byEmoji.values()).map(r => {
      const status: RegionStatus =
        r.online === 0 ? 'offline' : r.online === r.total ? 'online' : 'mixed';
      return {
        id: emojiToId(r.emoji),
        location: r.location,
        size: 0.024 + Math.log2(r.total) * 0.005,
        color: status === 'online'
          ? config.markerColor
          : status === 'mixed'
            ? MIXED_MARKER_COLOR
            : OFFLINE_MARKER_COLOR,
        emoji: r.emoji,
        regionText: r.regionText,
        totalNodes: r.total,
        onlineNodes: r.online,
        status,
        primaryNodeId: r.primaryNodeId,
        netUp: r.netUp,
        netDown: r.netDown,
        nodes: r.nodes,
      };
    });
  }, [nodes, theme]);
  const hubRegionId = useMemo<string | null>(() => {
    if (!THEME_CONFIG[theme].enableArcs) return null;
    if (!hubNodeUuid) return null;
    const hubRegion = regionMarkers.find(r =>
      r.nodes.some(n => n.uuid === hubNodeUuid),
    );
    return hubRegion?.id ?? null;
  }, [regionMarkers, hubNodeUuid, theme]);
  const arcs = useMemo<Arc[]>(() => {
    if (!hubRegionId) return [];
    const hubRegion = regionMarkers.find(r => r.id === hubRegionId);
    if (!hubRegion) return [];
    const result: Arc[] = [];
    for (const origin of regionMarkers) {
      if (origin.id === hubRegion.id) continue; // skip self-loop
      if (origin.status === 'offline') continue; // mixed is fine, dead is not
      result.push({
        from: origin.location,
        to: hubRegion.location,
        id: `arc-${origin.id}`,
      });
      if (result.length >= MAX_ARCS) break;
    }
    return result;
  }, [regionMarkers, hubRegionId]);
  const regionMarkersRef = useRef(regionMarkers);
  regionMarkersRef.current = regionMarkers;
  const arcsRef = useRef(arcs);
  arcsRef.current = arcs;
  const selectedRegion = useMemo(() => {
    if (!selectedNodeId) return null;
    const node = nodes.find(n => n.uuid === selectedNodeId);
    if (!node) return null;
    const emoji = extractRegionEmoji(node.region);
    if (!emoji) return null;
    const region = regionMarkers.find(m => m.emoji === emoji);
    if (!region) return null;
    const selectedIndex = Math.max(0, region.nodes.findIndex(n => n.uuid === selectedNodeId));
    const previousNode = region.nodes[(selectedIndex - 1 + region.nodes.length) % region.nodes.length];
    const nextNode = region.nodes[(selectedIndex + 1) % region.nodes.length];
    return {
      region,
      nodeName: node.name,
      nodeStatus: node.status,
      previousNodeId: previousNode.uuid,
      nextNodeId: nextNode.uuid,
    };
  }, [selectedNodeId, nodes, regionMarkers]);
  const selectedNodeIdRef = useRef(selectedNodeId);
  selectedNodeIdRef.current = selectedNodeId;
  const respectReducedMotionRef = useRef(respectReducedMotion);
  respectReducedMotionRef.current = respectReducedMotion;
  const autoRotateRef = useRef(autoRotate);
  autoRotateRef.current = autoRotate;
  const markerStyleRef = useRef(markerStyle);
  markerStyleRef.current = markerStyle;
  const nodesRef = useRef(nodes);
  nodesRef.current = nodes;
  useEffect(() => {
    if (!selectedNodeId) return;
    const node = nodesRef.current.find(n => n.uuid === selectedNodeId);
    if (!node) return;
    const emoji = extractRegionEmoji(node.region);
    if (!emoji) return;
    const coords = getCoords(emoji);
    if (coords[0] === 0 && coords[1] === 0) return;
    rotateToLocation(coords[0], coords[1]);
  }, [selectedNodeId, rotateToLocation]);
  useEffect(() => {
    if (!selectedNodeId) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClearSelection?.();
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [selectedNodeId, onClearSelection]);
  useLayoutEffect(() => {
    const slot = globeSlotRef.current;
    const host = canvasHostRef.current;
    if (!slot || !host) return;
    let rafId = 0;
    let lastSize = 0;
    let profileTimer: ReturnType<typeof setTimeout> | null = null;
    const scheduleProfileUpdate = (cssSize: number) => {
      if (profileTimer) clearTimeout(profileTimer);
      profileTimer = setTimeout(() => {
        profileTimer = null;
        applyRenderProfileRef.current?.(cssSize);
      }, 200);
    };
    const applySquareSizeNow = () => {
      const rect = slot.getBoundingClientRect();
      const next = Math.floor(Math.max(0, Math.min(rect.width, rect.height)));
      if (!next || next === lastSize) return;
      lastSize = next;
      host.style.width = `${next}px`;
      host.style.height = `${next}px`;
      scheduleProfileUpdate(next);
    };
    const scheduleSquareSize = () => {
      cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(applySquareSizeNow);
    };
    applySquareSizeNow();
    const resizeObserver = new ResizeObserver(scheduleSquareSize);
    resizeObserver.observe(slot);
    window.addEventListener('orientationchange', scheduleSquareSize);
    return () => {
      cancelAnimationFrame(rafId);
      if (profileTimer) clearTimeout(profileTimer);
      resizeObserver.disconnect();
      window.removeEventListener('orientationchange', scheduleSquareSize);
    };
  }, []);
  useEffect(() => {
    const canvas = canvasRef.current;
    const host = canvasHostRef.current;
    const slot = globeSlotRef.current;
    if (!canvas || !host) return;
    let cleanup: (() => void) | null = null;
    let waitRo: ResizeObserver | null = null;
    const mountGlobe = (): boolean => {
      if (cleanup) return true;
      const size = host.clientWidth;
      const height = host.clientHeight;
      if (size === 0 || height === 0 || size !== height) return false;
      widthRef.current = size;
      const renderProfile = getGlobeRenderProfile(size, markerStyleRef.current);
      const spinFpsRef = { current: renderProfile.autoSpinFps };
      const initialConfig = THEME_CONFIG[theme];
      const globe = createGlobe(canvas, {
      devicePixelRatio: renderProfile.devicePixelRatio,
      width: size,
      height: size,
      phi: phiRef.current,
      theta: thetaRef.current,
      dark: initialConfig.dark,
      diffuse: initialConfig.diffuse,
      mapSamples: renderProfile.mapSamples,
      mapBrightness: initialConfig.mapBrightness,
      baseColor: initialConfig.baseColor,
      markerColor: initialConfig.markerColor,
      glowColor: initialConfig.glowColor,
      markerElevation: initialConfig.markerElevation,
      scale: initialConfig.scale,
      markers: toCobeMarkers(regionMarkersRef.current, markerStyleRef.current),
      arcs: toCobeArcs(arcsRef.current, markerStyleRef.current),
      arcColor: initialConfig.arcColor,
      arcWidth: ARC_WIDTH,
      arcHeight: ARC_HEIGHT,
      context: {
        powerPreference: 'high-performance',
        antialias: false,
        desynchronized: true,
      },
    });
    globeRef.current = globe;
    globe.update({
      markers: toCobeMarkers(regionMarkersRef.current, markerStyleRef.current),
      arcs: toCobeArcs(arcsRef.current, markerStyleRef.current),
      phi: phiRef.current,
      theta: thetaRef.current,
    });
    setCobeWrapper(canvas.parentElement);
    setGlobeReady(true);
    let rafId = 0;
    let wakeTimer: ReturnType<typeof setTimeout> | null = null;
    const reduceMotionMQ =
      typeof window !== 'undefined' && typeof window.matchMedia === 'function'
        ? window.matchMedia('(prefers-reduced-motion: reduce)')
        : null;
    const computeAutoSpin = () => {
      if (!autoRotateRef.current) return false;
      return !(respectReducedMotionRef.current && (reduceMotionMQ?.matches ?? false));
    };
    let autoSpin = computeAutoSpin();
    let visibilityPaused = typeof document !== 'undefined' && document.hidden;
    let inViewport = true;
    let running = false;
    const INTERACTION_FPS = 60;
    const interactionInterval = 1000 / INTERACTION_FPS - 4;
    const getAutoSpinInterval = () => 1000 / spinFpsRef.current - 4;
    const getFrameInterval = () => {
      const dragging = pointerInteracting.current !== null;
      const slerping =
        targetPhiRef.current !== null && targetThetaRef.current !== null;
      return dragging || slerping ? interactionInterval : getAutoSpinInterval();
    };
    const SPIN_RATE = 0.16;
    let lastDrawTs = 0;
    const clearWake = () => {
      if (wakeTimer !== null) {
        clearTimeout(wakeTimer);
        wakeTimer = null;
      }
    };
    const scheduleTick = (delayMs = 0) => {
      clearWake();
      if (rafId) {
        cancelAnimationFrame(rafId);
        rafId = 0;
      }
      if (delayMs > 0) {
        wakeTimer = setTimeout(() => {
          wakeTimer = null;
          rafId = requestAnimationFrame(tick);
        }, delayMs);
      } else {
        rafId = requestAnimationFrame(tick);
      }
    };
    const stopLoop = () => {
      running = false;
      clearWake();
      if (rafId) {
        cancelAnimationFrame(rafId);
        rafId = 0;
      }
    };
    const tick = (now: number) => {
      rafId = 0;
      const interval = getFrameInterval();
      if (lastDrawTs && now - lastDrawTs < interval) {
        scheduleTick(interval - (now - lastDrawTs));
        return;
      }
      const dt = lastDrawTs
        ? Math.min(0.05, (now - lastDrawTs) / 1000)
        : 1 / INTERACTION_FPS;
      const dragging = pointerInteracting.current !== null;
      const slerping =
        targetPhiRef.current !== null && targetThetaRef.current !== null;
      if (slerping) {
        const dphi = targetPhiRef.current! - phiRef.current;
        const dtheta = targetThetaRef.current! - thetaRef.current;
        phiRef.current += dphi * 0.08;
        thetaRef.current += dtheta * 0.08;
        if (Math.abs(dphi) < 0.001 && Math.abs(dtheta) < 0.001) {
          targetPhiRef.current = null;
          targetThetaRef.current = null;
        }
      } else if (!dragging && !selectedNodeIdRef.current) {
        autoSpin = computeAutoSpin();
        if (autoSpin) phiRef.current += SPIN_RATE * dt;
        else {
          stopLoop();
          return;
        }
      } else if (!dragging) {
        stopLoop();
        return;
      }
      lastDrawTs = now;
      globe.update({ phi: phiRef.current, theta: thetaRef.current });
      scheduleTick(getFrameInterval());
    };
    const handleMotionChange = () => {
      autoSpin = computeAutoSpin();
      if (autoSpin) start();
    };
    reduceMotionMQ?.addEventListener?.('change', handleMotionChange);
    const start = () => {
      if (running) return;
      if (visibilityPaused) return;
      if (!inViewport) return;
      running = true;
      scheduleTick(0);
    };
    const stop = () => {
      stopLoop();
    };
    loopControlRef.current = { start };
    start();
    const onVisibility = () => {
      visibilityPaused = document.hidden;
      if (visibilityPaused) stop();
      else start();
    };
    document.addEventListener('visibilitychange', onVisibility);
    const intersectionObserver = new IntersectionObserver(
      entries => {
        for (const entry of entries) {
          inViewport = entry.isIntersecting;
        }
        if (inViewport) start();
        else stop();
      },
      { rootMargin: '64px', threshold: 0 },
    );
    intersectionObserver.observe(host);
    let lastAppliedSamples = renderProfile.mapSamples;
    let lastAppliedDpr = renderProfile.devicePixelRatio;
    const applyRenderProfile = (cssSize: number) => {
      const profile = getGlobeRenderProfile(cssSize, markerStyleRef.current);
      spinFpsRef.current = profile.autoSpinFps;
      const patch: { width: number; height: number; devicePixelRatio?: number; mapSamples?: number } = {
        width: cssSize,
        height: cssSize,
      };
      if (profile.devicePixelRatio !== lastAppliedDpr) {
        patch.devicePixelRatio = profile.devicePixelRatio;
        lastAppliedDpr = profile.devicePixelRatio;
      }
      if (profile.mapSamples !== lastAppliedSamples) {
        patch.mapSamples = profile.mapSamples;
        lastAppliedSamples = profile.mapSamples;
      }
      globe.update(patch);
    };
    applyRenderProfileRef.current = applyRenderProfile;
    cleanup = () => {
      stop();
      document.removeEventListener('visibilitychange', onVisibility);
      reduceMotionMQ?.removeEventListener?.('change', handleMotionChange);
      intersectionObserver.disconnect();
      applyRenderProfileRef.current = null;
      globe.destroy();
      globeRef.current = null;
      loopControlRef.current = null;
      setGlobeReady(false);
      setCobeWrapper(null);
    };
    return true;
    };
    if (!mountGlobe()) {
      waitRo = new ResizeObserver(() => {
        if (mountGlobe()) waitRo?.disconnect();
      });
      waitRo.observe(host);
      if (slot) waitRo.observe(slot);
    }
    return () => {
      waitRo?.disconnect();
      cleanup?.();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    globeRef.current?.update({});
    loopControlRef.current?.start();
  }, [selectedNodeId]);
  useEffect(() => {
    if (autoRotate) loopControlRef.current?.start();
  }, [autoRotate]);
  const markerSignature = useMemo(() => {
    let sig = `${markerStyle}|`;
    for (const m of regionMarkers) {
      if (markerStyle === 'lite') {
        sig += `${m.location[0]},${m.location[1]}:${m.status}:${m.totalNodes}:${m.onlineNodes}:${m.size.toFixed(3)}|`;
      } else {
        sig += `${m.id}:${m.status}:${m.totalNodes}:${m.onlineNodes}:${m.size.toFixed(3)}|`;
      }
    }
    return sig;
  }, [regionMarkers, markerStyle]);
  useEffect(() => {
    if (!globeReady) return;
    globeRef.current?.update({
      markers: toCobeMarkers(regionMarkers, markerStyle),
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [markerSignature, globeReady]);
  const arcSignature = useMemo(() => {
    let sig = `${markerStyle}|`;
    for (const a of arcs) {
      sig += `${a.id ?? ''}:${a.from[0]},${a.from[1]}->${a.to[0]},${a.to[1]}|`;
    }
    return sig;
  }, [arcs, markerStyle]);
  useEffect(() => {
    if (!globeReady) return;
    globeRef.current?.update({ arcs: toCobeArcs(arcs, markerStyle) });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [arcSignature, globeReady]);
  useEffect(() => {
    const config = THEME_CONFIG[theme];
    globeRef.current?.update({
      dark: config.dark,
      diffuse: config.diffuse,
      mapBrightness: config.mapBrightness,
      baseColor: config.baseColor,
      markerColor: config.markerColor,
      glowColor: config.glowColor,
      markerElevation: config.markerElevation,
      scale: config.scale,
      arcColor: config.arcColor,
    });
  }, [theme]);
  const handlePointerDown = useCallback((e: React.PointerEvent<HTMLCanvasElement>) => {
    pointerInteracting.current = e.clientX;
    pointerInteractionMovement.current = 0;
    targetPhiRef.current = null;
    targetThetaRef.current = null;
    e.currentTarget.style.cursor = 'grabbing';
    loopControlRef.current?.start();
  }, []);
  const handlePointerMove = useCallback((e: React.PointerEvent<HTMLCanvasElement>) => {
    if (pointerInteracting.current === null) return;
    const delta = e.clientX - pointerInteracting.current;
    pointerInteractionMovement.current = delta;
    phiRef.current += delta / 200;
    pointerInteracting.current = e.clientX;
  }, []);
  const handlePointerUp = useCallback((e: React.PointerEvent<HTMLCanvasElement>) => {
    pointerInteracting.current = null;
    e.currentTarget.style.cursor = 'grab';
    loopControlRef.current?.start();
  }, []);
  const handleGlobeClick = useCallback((e: React.MouseEvent) => {
    if (!selectedNodeId) return;
    if (Math.abs(pointerInteractionMovement.current) > 3) return;
    const target = e.target as HTMLElement;
    if (target.closest('.globe-marker-hitbox')) return;
    onClearSelection?.();
  }, [selectedNodeId, onClearSelection]);
  const handleMarkerSelect = useCallback((uuid: string) => {
    onSelectNode?.(uuid);
  }, [onSelectNode]);
  return (
    <div ref={bindGlobeSlot} className={`relative flex items-center justify-center ${className ?? ''}`}>
      {/* Stable square host. The layout effect above writes concrete
          `width`/`height` pixels based on min(slot width, slot height), so
          cobe's wrapper (and the canvas + anchor divs inside it) all share
          the same square coordinate space. The inline CSS below is only a
          non-distorting fallback before JS runs. */}
      <div
        ref={canvasHostRef}
        className="relative shrink-0"
        onClick={handleGlobeClick}
        style={{
          aspectRatio: '1 / 1',
          width: 'min(100%, 100svh)',
          height: 'auto',
          maxWidth: '100%',
        }}
      >
        <canvas
          ref={canvasRef}
          className="cursor-grab"
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerLeave={handlePointerUp}
          style={{ display: 'block', width: '100%', height: '100%' }}
        />
        {markerStyle !== 'lite' && cobeWrapper && globeReady && regionMarkers.map(region => createPortal(
          <RegionPulseOverlay
            key={region.id}
            regionId={region.id}
            status={region.status}
            selected={selectedRegion?.region.id === region.id}
            isHub={region.id === hubRegionId}
            primaryNodeId={region.primaryNodeId}
            totalNodes={region.totalNodes}
            onSelect={handleMarkerSelect}
          />,
          cobeWrapper
        ))}
        {/* Speed pill — only show on the hub or currently selected region to prevent
            label collisions across dense geographic clusters. */}
        {markerStyle === 'rich' && cobeWrapper && globeReady && regionMarkers
          .filter(region =>
            region.status !== 'offline' &&
            (region.id === hubRegionId || region.id === selectedRegion?.region.id)
          )
          .map(region => createPortal(
            <RegionSpeedOverlay
              key={`speed-${region.id}`}
              regionId={region.id}
              up={fmtSpeedCompact(region.netUp)}
              down={fmtSpeedCompact(region.netDown)}
              isHub={region.id === hubRegionId}
            />,
            cobeWrapper
          ))}
        {markerStyle !== 'lite' && cobeWrapper && globeReady && selectedRegion && createPortal(
          <SelectionOverlay
            regionId={selectedRegion.region.id}
            emoji={selectedRegion.region.emoji}
            regionText={selectedRegion.region.regionText}
            nodeName={selectedRegion.nodeName}
            nodeStatus={selectedRegion.nodeStatus}
            totalNodes={selectedRegion.region.totalNodes}
            onlineNodes={selectedRegion.region.onlineNodes}
            previousNodeId={selectedRegion.previousNodeId}
            nextNodeId={selectedRegion.nextNodeId}
            onSelectNode={handleMarkerSelect}
          />,
          cobeWrapper
        )}
      </div>
      {radarPortalRoot && globeReady && createPortal(
        <GlobeRadarOverlay />,
        radarPortalRoot,
      )}
    </div>
  );
});
const GlobeRadarOverlay = memo(function GlobeRadarOverlay() {
  return (
    <div className="globe-radar-layer" aria-hidden>
      <div className="radar-scan" />
      <div className="globe-radar-ring globe-radar-ring-60" />
      <div className="globe-radar-ring globe-radar-ring-40" />
      <div className="globe-radar-ring globe-radar-ring-20" />
    </div>
  );
});
interface RegionPulseOverlayProps {
  regionId: string;
  status: RegionStatus;
  selected: boolean;
  isHub: boolean;
  primaryNodeId: string;
  totalNodes: number;
  onSelect?: (uuid: string) => void;
}

const RegionPulseOverlay = memo(function RegionPulseOverlay({
  regionId,
  status,
  selected,
  isHub,
  primaryNodeId,
  totalNodes,
  onSelect,
}: RegionPulseOverlayProps) {
  const style = {
    positionAnchor: `--cobe-${regionId}`,
    ['--vis' as string]: `var(--cobe-visible-${regionId}, 0)`,
  } as React.CSSProperties;
  const classes = [
    'globe-marker-hitbox',
    'globe-region-pulse',
    `globe-region-pulse-${status}`,
    selected && 'is-selected',
    isHub && 'is-hub',
  ].filter(Boolean).join(' ');
  return (
    <button
      type="button"
      className={classes}
      style={style}
      onClick={(e) => {
        e.stopPropagation();
        onSelect?.(primaryNodeId);
      }}
      aria-label={`Select ${totalNodes} node${totalNodes === 1 ? '' : 's'} at this location`}
    >
      <span className="globe-region-core" />
      <span className="globe-region-pulse-ring" />
      <span className="globe-region-pulse-ring globe-region-pulse-ring-delay" />
    </button>
  );
});
interface RegionSpeedOverlayProps {
  regionId: string;
  up: string;
  down: string;
  isHub: boolean;
}

function fmtSpeedCompact(bps: number): string {
  if (bps >= 1_073_741_824) return (bps / 1_073_741_824).toFixed(1) + 'G';
  if (bps >= 1_048_576) return (bps / 1_048_576).toFixed(1) + 'M';
  if (bps >= 1024) return (bps / 1024).toFixed(0) + 'K';
  return Math.round(bps) + 'B';
}

const RegionSpeedOverlay = memo(function RegionSpeedOverlay({
  regionId,
  up,
  down,
  isHub,
}: RegionSpeedOverlayProps) {
  const style = {
    positionAnchor: `--cobe-${regionId}`,
    ['--vis' as string]: `var(--cobe-visible-${regionId}, 0)`,
  } as React.CSSProperties;
  return (
    <div
      className={`globe-region-speed${isHub ? ' is-hub' : ''}`}
      style={style}
      aria-hidden
    >
      <span className="globe-region-speed-up">↑{up}</span>
      <span className="globe-region-speed-sep" aria-hidden />
      <span className="globe-region-speed-down">↓{down}</span>
    </div>
  );
});
interface SelectionOverlayProps {
  regionId: string;
  emoji: string;
  regionText: string;
  nodeName: string;
  nodeStatus: 'online' | 'offline';
  totalNodes: number;
  onlineNodes: number;
  previousNodeId: string;
  nextNodeId: string;
  onSelectNode?: (uuid: string) => void;
}

const SelectionOverlay = memo(function SelectionOverlay({
  regionId,
  emoji,
  regionText,
  nodeName,
  nodeStatus,
  totalNodes,
  onlineNodes,
  previousNodeId,
  nextNodeId,
  onSelectNode,
}: SelectionOverlayProps) {
  const { t } = useTranslation();
  const style = {
    positionAnchor: `--cobe-${regionId}`,
    ['--vis' as string]: `var(--cobe-visible-${regionId}, 0)`,
  } as React.CSSProperties;
  const hasMultipleNodes = totalNodes > 1;
  return (
    <div
      className="globe-selected-overlay"
      style={style}
      onClick={e => e.stopPropagation()}
    >
      <div className="globe-selected-tether" data-status={nodeStatus} />
      <div className="globe-selected-label" data-status={nodeStatus}>
        <div className="globe-selected-label-head">
          <span className="globe-selected-label-flag">{emoji}</span>
          {regionText && <span className="globe-selected-label-region">{regionText}</span>}
          <span className={`globe-selected-status globe-selected-status-${nodeStatus}`}>
            {nodeStatus === 'online' ? t('status.online') : t('status.offline')}
          </span>
        </div>
        <div className="globe-selected-label-node">{nodeName}</div>
        {nodeStatus === 'offline' && (
          <div className="globe-selected-label-offline">
            <WifiOff className="h-3 w-3 shrink-0" aria-hidden />
            <span>{t('telemetry.noLiveMetrics')}</span>
          </div>
        )}
        <div className="globe-selected-label-meta">
          <span>{onlineNodes}/{totalNodes} online</span>
          {hasMultipleNodes && (
            <span className="globe-selected-switcher">
              <button
                type="button"
                className="globe-selected-switch"
                onClick={(e) => {
                  e.stopPropagation();
                  onSelectNode?.(previousNodeId);
                }}
                aria-label="Previous node at this location"
              >
                ‹
              </button>
              <button
                type="button"
                className="globe-selected-switch"
                onClick={(e) => {
                  e.stopPropagation();
                  onSelectNode?.(nextNodeId);
                }}
                aria-label="Next node at this location"
              >
                ›
              </button>
            </span>
          )}
        </div>
      </div>
    </div>
  );
});
