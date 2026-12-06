import { useEffect, useState, useRef, useCallback, type ReactNode } from 'react';
import { motion, useReducedMotion, type PanInfo } from 'motion/react';
import { ChevronUp, ChevronDown } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { NodeWithStatus } from '@/services/api';
import { cn } from '@/lib/utils';

interface MobileFleetSheetProps {
  nodes: NodeWithStatus[];
  selectedNodeId: string | null;
  children: ReactNode;
}

type SheetState = 'peek' | 'open';
const PEEK_PCT = 8;       // ~6-8% of stage height
const OPEN_PCT = 70;      // 70% — leaves a slice of globe still visible
export function MobileFleetSheet({ nodes, selectedNodeId, children }: MobileFleetSheetProps) {
  const { t } = useTranslation();
  const reduceMotion = useReducedMotion();
  const [state, setState] = useState<SheetState>('peek');
  const lastSelectedRef = useRef<string | null>(null);
  useEffect(() => {
    if (selectedNodeId && selectedNodeId !== lastSelectedRef.current) {
      setState('open');
    }
    lastSelectedRef.current = selectedNodeId;
  }, [selectedNodeId]);
  const onlineCount = nodes.reduce((acc, n) => acc + (n.status === 'online' ? 1 : 0), 0);
  const offlineCount = nodes.length - onlineCount;
  const toggle = useCallback(() => {
    setState((s) => (s === 'peek' ? 'open' : 'peek'));
  }, []);
  const onDragEnd = useCallback((_: unknown, info: PanInfo) => {
    if (info.offset.y < -40 || info.velocity.y < -300) {
      setState('open');
    } else if (info.offset.y > 40 || info.velocity.y > 300) {
      setState('peek');
    }
  }, []);
  const isOpen = state === 'open';
  return (
    <motion.div
      role="dialog"
      aria-label={t('fleet.status')}
      aria-expanded={isOpen}
      className={cn(
        'absolute inset-x-0 bottom-0 z-40 lg:hidden',
        'flex flex-col overflow-hidden',
        'border-t border-border/60 bg-card/92 backdrop-blur-md',
        'shadow-[0_-8px_32px_-8px_rgba(0,0,0,0.4)]',
        'rounded-t-2xl pb-safe',
        'commander-corners',
      )}
      animate={{ height: isOpen ? `${OPEN_PCT}%` : `${PEEK_PCT}%` }}
      initial={false}
      transition={
        reduceMotion
          ? { duration: 0 }
          : { type: 'spring', damping: 28, stiffness: 280 }
      }
    >
      <span className="corner-bottom" />
      {/* Drag handle + status pills — entire bar is the drag affordance.
          Tapping it toggles state for users who prefer click to flick. */}
      <motion.button
        type="button"
        onClick={toggle}
        drag="y"
        dragConstraints={{ top: 0, bottom: 0 }}
        dragElastic={0.15}
        onDragEnd={onDragEnd}
        aria-label={isOpen ? t('action.collapse', 'Collapse fleet panel') : t('action.expand', 'Expand fleet panel')}
        className={cn(
          'shrink-0 flex flex-col items-center gap-1 px-3 py-2',
          'cursor-grab active:cursor-grabbing select-none',
          'touch-none', // tells the browser we own the vertical pan
          'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60 focus-visible:ring-inset',
        )}
      >
        {/* Grip — wider hit area than the visual line */}
        <span
          className="block h-1 w-10 rounded-full bg-muted-foreground/40"
          aria-hidden
        />
        {/* Compact status row — visible only while peeking. The embedded
            Sidebar already shows its own (richer) status row when open,
            so duplicating it here would stack two near-identical headers. */}
        {!isOpen && (
          <div className="flex items-center justify-between w-full text-xxs font-mono">
            <span className="font-display font-bold uppercase tracking-wider text-muted-foreground/85">
              {t('fleet.status')}
            </span>
            <div className="flex items-center gap-2">
              <span className="text-success">
                <span className="font-metric tabular-nums">{onlineCount}</span> {t('status.on')}
              </span>
              <span className="text-muted-foreground/40" aria-hidden>|</span>
              <span className="text-destructive">
                <span className="font-metric tabular-nums">{offlineCount}</span> {t('status.off')}
              </span>
              <span className="text-muted-foreground/40" aria-hidden>·</span>
              <ChevronUp className="h-3 w-3 text-primary/80 motion-safe:animate-pulse" aria-hidden />
            </div>
          </div>
        )}
        {/* When open the chevron sits alone, right-aligned, as a hint
            that tapping the handle (or pulling down) collapses the sheet. */}
        {isOpen && (
          <div className="flex items-center justify-end w-full text-xxs">
            <ChevronDown className="h-3 w-3 text-muted-foreground/60" aria-hidden />
          </div>
        )}
      </motion.button>
      {/* Sidebar body — gets a real scroll container only when open so the
          peek state doesn't accidentally allow scrolling content that is
          mostly clipped. We also disable pointer events while peeking to
          prevent accidental taps from registering on hidden rows. */}
      <div
        className={cn(
          'flex-1 min-h-0 overflow-hidden',
          isOpen ? 'pointer-events-auto' : 'pointer-events-none opacity-0 invisible',
        )}
        aria-hidden={!isOpen}
      >
        {children}
      </div>
    </motion.div>
  );
}
