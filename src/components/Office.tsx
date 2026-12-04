import { ProjectSummon, type BringBack } from './ProjectSummon';
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type DragEvent,
  type ReactNode,
} from 'react';
import { Pin, GitBranch, Plus, Minus, Maximize2, Armchair, Moon, Sun } from 'lucide-react';
import {
  MOODS,
  type Session,
  type OfficeNotice,
  type ReplySender,
  type TerminalTarget,
} from '../shared/types';
import { sessionName, projectKey, benchKey } from '../shared/office';
import { isTeammate } from '../shared/residents';
import { planDeskDrop } from '../shared/desk-order';
import { isRemoteId } from '../shared/federation';
import {
  HELPER_STACK_AT,
  layoutOffice,
  layoutSignature,
  projectColor,
} from '../shared/office-layout';
import { branchInfo } from '../shared/branch';
import { Furniture } from './Furniture';
import { useDeskAppearance } from './DeskAppearanceContext';
import { deskLook } from '../shared/desks';
import { Sprite } from './Sprite';
import { SpeechBubble } from './SpeechBubble';
import { HelperDesk, HelperStack } from './HelperDesk';
import { VeilButton } from './VeilButton';
import { PinButton } from './PinButton';
import { QuotaBadge } from './QuotaBadge';
import { dimsDesk, type QuotaExhaustion } from '../shared/quota';
import { arrivalEnds, deskSpeech, hopping, shownSpeech } from '../shared/speech';
import { useWakeAt } from '../lib/useWakeAt';
import { isInboxNotice } from '../shared/notices';
import { presentSession, focusLevel, deskPapers, POSTURE_LABELS } from '../shared/presentation';
import { ArrivalBurst, FocusEffects, PaperPile, WorkingBeacon } from './DeskEffects';
import type { ReceiptHandler } from '../lib/useOffice';
import { useSendTargets } from '../lib/useSendTargets';
import { QuickReply } from './QuickReply';
import { api } from '../lib/api';
import { jumpOrCopy } from '../lib/resume';
import { targetLine } from './TerminalSend';
import { useI18n } from '../lib/i18n';
import { officeLabel } from '../shared/rooms';
import { isPageHidden, onPageVisibility } from '../lib/visibility';
import { walksIn } from '../lib/commute';
import { joyClass, usePetReactions } from '../lib/petReaction';
import { usePetting } from '../lib/usePetting';
import { PetJoy } from './PetJoy';
import { DEFAULT_DESK_VIEW, type DeskView } from '../shared/view-prefs';
import { runsInTerminal } from '../shared/antigravity';
/** Decorative only: the room follows the local clock, never session state. */
function dayPhase(at: number) {
  const h = new Date(at).getHours();
  return h >= 6 && h < 8 ? 'dawn' : h >= 8 && h < 17 ? 'day' : h >= 17 && h < 19 ? 'dusk' : 'night';
}
export function Office({
  sessions,
  notices,
  bubbleHours,
  selected,
  onSelect,
  onConversation,
  onReceipt,
  reducedMotion,
  privacy,
  onShowWaiting,
  footer,
  spotlight = null,
  onHover,
  onVeil,
  canVeil = () => true,
  zoneVeilIds,
  onVeilZone,
  onPin,
  onZoneDrop,
  onReorder,
  onReply,
  notify,
  quotaOf,
  helperStackAt = HELPER_STACK_AT,
  demo = false,
  showOffice = false,
  bringBack,
  show = DEFAULT_DESK_VIEW,
  preview = false,
}: {
  showOffice?: boolean;
  /** What the person chose to see on the desks (#324). Missing: the look from before. */
  show?: DeskView;
  /**
   * Drawn small in the settings (#324): the same room, without anything that reaches outside
   * it — no app commands, keys or terminal lookups.
   */
  preview?: boolean;
  /** Lets each project's "+" offer bringing back its lounge/archive colleagues. */
  bringBack?: BringBack;
  demo?: boolean;
  sessions: Session[];
  notices: OfficeNotice[];
  bubbleHours: number;
  selected: string | null;
  onSelect: (id: string) => void;
  /** A bubble opens its colleague's card on the conversation, whatever tab it was on. */
  onConversation: (id: string) => void;
  onReceipt: ReceiptHandler;
  reducedMotion: boolean;
  privacy: boolean;
  onShowWaiting: () => void;
  footer?: ReactNode;
  spotlight?: string | null;
  onHover?: (id: string | null) => void;
  /** Hide a colleague until their next conversation. */
  onVeil?: (s: Session) => void;
  /** Someone waiting for the person cannot be hidden. */
  canVeil?: (s: Session) => boolean;
  /** Who hiding a whole zone would hide, from its station ids (empty: no zone hide button). */
  zoneVeilIds?: (stationIds: string[]) => string[];
  onVeilZone?: (ids: string[]) => void;
  /** Keep a colleague in the office however long it stays quiet (or let go). */
  onPin?: (s: Session) => void;
  /** Dropping a desk on a zone (or `null` for empty floor) asks where it should go. */
  onZoneDrop?: (sessionId: string, zoneKey: string | null) => void;
  /** Dropping a desk on another desk of its own zone: the zone's station ids in the new order. */
  onReorder?: (ids: string[]) => void;
  /** Desktop, with Send to terminal on: a bubble whose session can take a follow-up gets a quick reply. */
  onReply?: ReplySender;
  /** Says what a jump to the terminal did (or the resume command it copied). */
  notify?: (message: string) => void;
  /** The usage limit this colleague's tool has used up, if any (desk lights go out). */
  quotaOf?: (s: Session) => QuotaExhaustion | undefined;
  /** From this many helpers on one colleague they share one stacked desk (preference). */
  helperStackAt?: number;
}) {
  const { t, locale } = useI18n();
  // Pleased pets (petted now, praised later): one subscription and one rub tracker per scene.
  const reactionOf = usePetReactions((id) => byId.has(id));
  const petting = usePetting();
  const desks = useDeskAppearance();
  const holder = useRef<HTMLDivElement>(null);
  const [viewport, setViewport] = useState({ width: 960, height: 600 });
  const [aspect, setAspect] = useState(1.6);
  const [zoom, setZoom] = useState<number | null>(null);
  // A zone sign zooms the room onto that zone; it follows the window until "see all".
  const [focusKey, setFocusKey] = useState<string | null>(null);
  const [hover, setHover] = useState<string | null>(null);
  // A desk whose bubble was just closed doesn't peek it back until the cursor leaves.
  const [closed, setClosed] = useState<string | null>(null);
  const [clock, setClock] = useState(Date.now());
  const [hidden, setHidden] = useState(isPageHidden);
  const [dragging, setDragging] = useState<string | null>(null);
  const [dropKey, setDropKey] = useState<string | null | undefined>(undefined);
  const draggable = !!onZoneDrop && !privacy;
  const dragFrom = dragging ? sessions.find((s) => s.id === dragging) : undefined;
  // Over a desk of the dragged desk's own zone: which edge it would go in at.
  const [insert, setInsert] = useState<{ id: string; side: 'before' | 'after' } | null>(null);
  const endDrag = () => {
    setDragging(null);
    setDropKey(undefined);
    setInsert(null);
  };
  // The dragged desk left the office mid-drag (hidden, gone, a persona's run changed): its
  // dragend never comes, so end the drag here rather than leave the hint up.
  useEffect(() => {
    if (dragging && !dragFrom) endDrag();
  }, [dragging, dragFrom]);
  const drop = (zoneKey: string | null) => {
    const from = dragFrom;
    endDrag();
    if (from && !from.remote && onZoneDrop && zoneKey !== projectKey(from))
      onZoneDrop(from.id, zoneKey);
  };
  useEffect(() => {
    // Measure the card around the scroller, not the scroller: its own scrollbar would change
    // what it measures (scale → scene size → scrollbar → scale…), a flicker loop. Whole pixels,
    // and no update when nothing changed.
    const el = holder.current!.parentElement!;
    let windowSize = '';
    const ro = new ResizeObserver(() => {
      // A preview is drawn scaled (#324): its own, untransformed size is the room it has.
      const box = preview
        ? { width: el.offsetWidth, height: el.offsetHeight }
        : el.getBoundingClientRect();
      const width = Math.floor(box.width),
        height = Math.floor(box.height);
      setViewport((v) => (v.width === width && v.height === height ? v : { width, height }));
      const size = `${window.innerWidth}:${window.innerHeight}`;
      // Measure the actual room. Opening a dock only changes scale, never the floor plan.
      if (height > 0 && size !== windowSize) {
        setAspect(width / height);
        windowSize = size;
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  useEffect(() => {
    const visibility = () => {
      setHidden(isPageHidden());
      setClock(Date.now());
    };
    const timer = setInterval(() => {
      if (!isPageHidden()) setClock(Date.now());
    }, 5000);
    const stop = onPageVisibility(visibility);
    return () => {
      clearInterval(timer);
      stop();
    };
  }, []);
  useWakeAt(arrivalEnds(notices), () => setClock(Date.now()));
  const signature = layoutSignature(sessions);
  const layout = useMemo(
    () => layoutOffice(sessions, aspect, helperStackAt),
    [signature, aspect, locale, helperStackAt],
  );
  const focused = focusKey ? layout.projects.find((p) => p.key === focusKey) : undefined;
  const fitScale = Math.max(
    0.01,
    Math.min(1.25, (viewport.width - 48) / layout.width, (viewport.height - 92) / layout.height),
  );
  // A zone's zoom never ends up smaller than the whole room (one wide zone fills it already).
  const scale = focused
    ? Math.max(
        fitScale,
        Math.min(
          2,
          (viewport.width - 48) / (focused.width + 32),
          (viewport.height - 92) / (focused.height + 32),
        ),
      )
    : (zoom ?? fitScale);
  const isFit = zoom === null && !focused;
  const byId = new Map(sessions.map((s) => [s.id, s]));
  // A reply goes to the session whose news the bubble shows, else the desk's own session.
  const replyFor = (s: Session) =>
    deskSpeech(s, notices, bubbleHours, clock).bubble?.sessionId ?? s.id;
  const quick = !!onReply && !privacy;
  /** Like the desk tools: the result (or the copied resume command) is said, never swallowed. */
  const jumpTo = (id: string) => {
    const say = notify ?? (() => {});
    jumpOrCopy(id, say).catch((e) => say((e as Error).message));
  };
  // Helper desks carry no bubble; only the stations' own sessions can be replied to.
  const replyable = quick ? sessions.filter((s) => !s.attachedTo && runsInTerminal(s)) : [];
  const { targets: replyTargets, markSent } = useSendTargets(replyable.map(replyFor), {
    enabled: quick && !preview,
    // Asks again when a record moves (a turn ended); no 4s polling across the whole floor.
    stamp: Math.max(0, ...replyable.map((s) => s.updatedAt)),
    pollBusy: false,
  });
  // The open reply keeps the session and target it was opened for, so new bubbles or a
  // refreshing target list never replace or close a draft in progress.
  const [replying, setReplying] = useState<{
    station: string;
    id: string;
    target: TerminalTarget;
  } | null>(null);
  const primary = sessions.filter((s) => !s.attachedTo);
  const working = sessions.filter((s) => presentSession(s, clock).working).length;
  const phase = dayPhase(clock);
  const now = new Date(clock);
  const fit = () => {
    setZoom(null);
    setFocusKey(null);
    holder.current?.scrollTo({ top: 0, left: 0 });
  };
  const zoomBy = (delta: number) => {
    setZoom(Math.min(2, Math.max(0.15, scale + delta)));
    setFocusKey(null);
  };
  const focusZone = (key: string) => (focusKey === key ? fit() : setFocusKey(key));
  useEffect(() => {
    if (preview) return;
    const command = (e: Event) => {
      const what = (e as CustomEvent<string>).detail;
      if (what === 'fit') fit();
      if (what === 'zoom-in') zoomBy(0.2);
      if (what === 'zoom-out') zoomBy(-0.15);
    };
    window.addEventListener('office:command', command);
    return () => window.removeEventListener('office:command', command);
  });
  // When zoomed in, bring the chosen colleague's desk into view. Furniture never moves.
  useEffect(() => {
    if (isFit || !selected || !holder.current) return;
    const owner = sessions.find(
      (s) => s.id === selected || s.resident?.sessionIds.includes(selected),
    );
    const host = owner?.attachedTo ?? owner?.id;
    // Choosing someone outside the zoomed zone keeps the zoom but leaves the zone behind.
    if (focused && !focused.stations.some((st) => st.id === host)) {
      setZoom(scale);
      setFocusKey(null);
    }
    const el = holder.current.querySelector<HTMLElement>(
      // A stacked helper is found through the shared desk's member list.
      `[data-station-id="${CSS.escape(owner?.id ?? selected)}"], .helper-desk[data-session-id="${CSS.escape(selected)}"], .helper-desk[data-members~="${CSS.escape(selected)}"]`,
    );
    if (!el) return;
    const box = el.getBoundingClientRect(),
      view = holder.current.getBoundingClientRect();
    holder.current.scrollTo({
      left: holder.current.scrollLeft + box.left - view.left - (view.width - box.width) / 2,
      top: holder.current.scrollTop + box.top - view.top - (view.height - box.height) / 2,
      behavior: reducedMotion ? 'auto' : 'smooth',
    });
  }, [selected, isFit]);
  // A zone that left the room (its last desk went) goes back to the whole room.
  useEffect(() => {
    if (focusKey && !focused) fit();
  }, [focusKey, focused]);
  // Centre the zoomed zone, after the selected-desk scroll above so the zone wins. Again
  // whenever it moves: another zone's desks coming or going, or the window resizing.
  const focusIndex = focused ? layout.projects.indexOf(focused) : -1;
  useEffect(() => {
    if (focusIndex < 0 || !holder.current) return;
    const el = holder.current.querySelector<HTMLElement>(`[data-zone-index="${focusIndex}"]`);
    if (!el) return;
    const box = el.getBoundingClientRect(),
      view = holder.current.getBoundingClientRect();
    holder.current.scrollTo({
      left: holder.current.scrollLeft + box.left - view.left - (view.width - box.width) / 2,
      top: holder.current.scrollTop + box.top - view.top - (view.height - box.height) / 2,
      behavior: reducedMotion ? 'auto' : 'smooth',
    });
  }, [
    focusIndex,
    scale,
    focused?.x,
    focused?.y,
    focused?.width,
    focused?.height,
    viewport.width,
    viewport.height,
  ]);
  // Esc goes back to the whole room, one layer at a time like the app's own Esc: a field or
  // an open colleague closes first.
  useEffect(() => {
    if (!focusKey || preview) return;
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.isComposing || e.defaultPrevented || selected) return;
      if (
        e.target instanceof Element &&
        e.target.closest('input, textarea, select, [contenteditable="true"], [role="dialog"]')
      )
        return;
      fit();
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [focusKey, selected]);
  const callers = primary.filter((s) => s.status === 'call' || s.status === 'error');
  return (
    <section
      className={`office-card dynamic-office phase-${phase} ${reducedMotion || hidden ? 'motion-paused' : ''} ${dragging ? 'is-dragging' : ''} ${focused ? 'is-zone-focus' : ''}`}
      aria-label={t.office.region}
    >
      <div
        className={`map-holder scene-viewport ${isFit ? 'is-fit' : ''}`}
        ref={holder}
        data-scale={scale.toFixed(3)}
      >
        <div
          className="scene-size"
          style={
            // Fitted, the room is the view (it never scrolls); zoomed, it grows past it.
            isFit
              ? { width: '100%', height: '100%' }
              : {
                  // At least the view inside its own scrollbars (100%), never the card's
                  // outer size: that would overflow by a scrollbar's width on both axes.
                  width: layout.width * scale + 48,
                  height: layout.height * scale + 92,
                  minWidth: '100%',
                  minHeight: '100%',
                }
          }
        >
          <div
            className={`office-map ${dragging && dropKey === null ? 'drop-new' : ''}`}
            onDragOver={(e) => {
              if (!dragging) return;
              e.preventDefault();
              e.dataTransfer.dropEffect = 'move';
              setDropKey(null);
              setInsert(null);
            }}
            onDrop={(e) => {
              if (!dragging) return;
              e.preventDefault();
              drop(null);
            }}
            style={{
              width: layout.width,
              height: layout.height,
              transform: `scale(${scale})`,
              left: Math.max(24, (viewport.width - layout.width * scale) / 2),
              top: Math.max(28, (viewport.height - layout.height * scale) / 2 - 8),
            }}
          >
            <div className="office-wall" aria-hidden="true">
              <div className="wall-trim" />
              <div className="wall-decor wall-left">
                <div className="wall-window">
                  <i className="sky-body" />
                </div>
                <div className="wall-board">
                  <i />
                  <i />
                  <i />
                </div>
              </div>
              <div className="wall-sign">
                <span>AGENT OFFICE</span>
                <b className="wall-clock">
                  {String(now.getHours()).padStart(2, '0')}
                  <i>:</i>
                  {String(now.getMinutes()).padStart(2, '0')}
                </b>
              </div>
              <div className="wall-decor wall-right">
                <div className="wall-shelf">
                  <i />
                  <i />
                  <i />
                  <i />
                  <i />
                </div>
                <div className="wall-window">
                  <i className="sky-body" />
                </div>
              </div>
            </div>
            <div className="floor-light" aria-hidden="true" />
            <i className="wall-plant plant-left" aria-hidden="true" />
            <i className="wall-plant plant-right" aria-hidden="true" />
            {layout.projects.map((area, index) => {
              const source = byId.get(area.stations[0]?.id);
              const areaName = privacy
                ? t.desk.project
                : showOffice && source
                  ? `${officeLabel(source)} · ${area.name}`
                  : area.name;
              const veilIds = zoneVeilIds?.(area.stations.map((s) => s.id)) ?? [];
              return (
                <div
                  className={`project-area ${focusKey === area.key ? 'is-focus-zone' : ''} ${dragging && dropKey === area.key ? (dragFrom && projectKey(dragFrom) === area.key ? 'drop-home' : 'drop-target') : ''}`}
                  key={area.key}
                  data-project-key={privacy ? undefined : area.key}
                  data-zone-index={index}
                  onDragOver={(e) => {
                    if (!dragging) return;
                    e.stopPropagation();
                    // The combined room shows remote projects, but only local ones accept desks.
                    if (source?.remote) {
                      e.dataTransfer.dropEffect = 'none';
                      setDropKey(undefined);
                      setInsert(null);
                      return;
                    }
                    e.preventDefault();
                    e.dataTransfer.dropEffect = 'move';
                    setDropKey(area.key);
                    setInsert(null);
                  }}
                  onDrop={(e) => {
                    if (!dragging) return;
                    e.preventDefault();
                    e.stopPropagation();
                    if (source?.remote) {
                      endDrag();
                      return;
                    }
                    drop(area.key);
                  }}
                  style={
                    {
                      transform: `translate(${area.x}px, ${area.y}px)`,
                      width: area.width,
                      height: area.height,
                      '--project-color': projectColor(area.key),
                    } as CSSProperties
                  }
                >
                  <div
                    className={`project-floor-mark ${area.custom ? 'custom-area' : ''} ${
                      // The room clips at its walls: zones on the right explain leftwards.
                      area.x + area.width / 2 > layout.width / 2 ? 'tip-left' : ''
                    }`}
                  >
                    <button
                      type="button"
                      className="zone-mark-focus"
                      aria-label={`${t.office.zoom.zoneLabel(areaName)}, ${t.desk.headcount(
                        area.stations.length,
                        area.stations.some((s) => s.children.length > 0),
                      )}`}
                      aria-pressed={focusKey === area.key}
                      title={`${
                        privacy
                          ? ''
                          : area.custom
                            ? `${areaName} · ${t.desk.customZone(area.custom.join(', '))}\n`
                            : `${areaName}\n`
                      }${t.office.zoom.zoneTitle}`}
                      onClick={() => focusZone(area.key)}
                    >
                      <span>{String(index + 1).padStart(2, '0')}</span>
                      <b>{areaName}</b>
                      <small>
                        {t.desk.headcount(
                          area.stations.length,
                          area.stations.some((s) => s.children.length > 0),
                        )}
                      </small>
                    </button>
                    <ProjectSummon
                      sessions={sessions.filter((s) =>
                        area.stations.some((station) => station.id === s.id),
                      )}
                      privacy={privacy}
                      notify={notify ?? (() => {})}
                      demo={demo}
                      bringBack={bringBack}
                    />
                    {onVeilZone && veilIds.length > 0 && (
                      <VeilButton zone name={areaName} onVeil={() => onVeilZone(veilIds)} />
                    )}
                  </div>
                  {area.benches.map((bench, i) => (
                    <Furniture
                      kind="desk"
                      key={`${bench.key}:${i}`}
                      shared={bench.shared}
                      look={deskLook(desks, area.key)}
                      assetKey={privacy ? undefined : bench.key}
                      style={{ left: bench.x, top: bench.y, width: bench.width }}
                    />
                  ))}
                  {area.stations.map((station) => {
                    const s = byId.get(station.id)!;
                    const members = s.resident?.sessionIds ?? [s.id];
                    const active = members.includes(selected ?? '');
                    const pose = presentSession(s, clock);
                    const joy = reactionOf(s.id);
                    // A just-arrived request plays on the desk and speaks first.
                    const speech = deskSpeech(s, notices, bubbleHours, clock);
                    const { unread, arrival, hop } = speech;
                    // Pointing at a desk shows its bubble — or the last thing it said, if closed.
                    const shown = shownSpeech(
                      s,
                      notices,
                      bubbleHours,
                      clock,
                      speech,
                      hover === s.id || active,
                      hover === s.id && closed !== s.id,
                    );
                    const bubble = shown?.speech.bubble;
                    const replyId = bubble?.sessionId ?? s.id;
                    const replyTarget = quick ? replyTargets[replyId] : null;
                    const canReply = !!(replyTarget?.canSend || replyTarget?.canPrepare);
                    const focus = focusLevel(s, clock);
                    const branch = branchInfo(s);
                    const quota = quotaOf?.(s);
                    const dark = !!quota && dimsDesk(s, pose.working);
                    const desk = deskLook(desks, area.key, s);
                    // Which edge a drop on this desk's half would mark, and the order it sends.
                    const plan = (e: DragEvent<HTMLElement>) => {
                      const box = e.currentTarget.getBoundingClientRect();
                      const side = e.clientX < box.left + box.width / 2 ? 'before' : 'after';
                      return planDeskDrop(
                        area.stations.map(({ id }) => {
                          const x = byId.get(id)!;
                          return { id, bench: benchKey(x), remote: !!x.remote || isRemoteId(id) };
                        }),
                        dragFrom!.id,
                        s.id,
                        side,
                      );
                    };
                    // A remote desk is no target: the drop falls to its zone (nothing changes).
                    const target =
                      !!dragFrom &&
                      projectKey(dragFrom) === area.key &&
                      !s.remote &&
                      !isRemoteId(s.id);
                    return (
                      <div
                        className={`desk-station status-${s.status} ${insert?.id === s.id ? `drop-${insert.side}` : ''} ${active ? 'selected-station' : ''} ${pose.working ? 'station-working' : 'station-resting'} ${spotlight === s.id ? 'is-spotlight' : spotlight ? 'is-dimmed' : ''} focus-level-${focus} ${dark ? 'lights-out' : ''}`}
                        data-working={pose.working}
                        key={s.id}
                        data-station-id={s.id}
                        style={{ transform: `translate(${station.x}px, ${station.y}px)` }}
                        // Within its own zone a desk goes in before or after the desk it is
                        // dropped on; other zones' desks leave the drop to their zone.
                        onDragOver={(e) => {
                          if (!target) return;
                          e.preventDefault();
                          e.stopPropagation();
                          e.dataTransfer.dropEffect = 'move';
                          setDropKey(area.key);
                          // No marker where the order would stay as it is (its own bench, the
                          // edge it already sits at).
                          const at = plan(e)?.marker ?? null;
                          setInsert((i) => (i?.id === at?.id && i?.side === at?.side ? i : at));
                        }}
                        onDrop={(e) => {
                          if (!target) return;
                          e.preventDefault();
                          e.stopPropagation();
                          // Where it is let go decides.
                          const next = plan(e);
                          endDrag();
                          if (next && onReorder) onReorder(next.ids);
                        }}
                        // The whole desk (bubble included) is what the person points at.
                        onMouseEnter={() => setHover(s.id)}
                        onMouseLeave={() => {
                          setHover((h) => (h === s.id ? null : h));
                          setClosed((c) => (c === s.id ? null : c));
                        }}
                      >
                        <i className="desk-glow" aria-hidden="true" />
                        <Furniture kind="chair" look={desk} />
                        <div className={`pet-shadow ${active ? 'selected' : ''}`} />
                        <button
                          className={`office-pet ${active ? 'chosen' : ''} pose-${!active && !hop ? pose.posture : 'still'} ${hopping(speech) ? 'work-arrival' : ''} ${walksIn(s, pose.commuting) ? 'commuting' : ''} ${joyClass(joy)}`}
                          data-session-id={s.id}
                          data-seat={s.officeSeat}
                          aria-label={t.office.station(
                            privacy ? s.provider : sessionName(s),
                            MOODS[s.status].label,
                          )}
                          title={
                            draggable && !s.remote
                              ? t.office.dragToZone(POSTURE_LABELS[pose.posture])
                              : POSTURE_LABELS[pose.posture]
                          }
                          draggable={draggable && !s.remote}
                          onDragStart={(e) => {
                            if (s.remote) {
                              e.preventDefault();
                              return;
                            }
                            e.dataTransfer.setData('text/plain', s.id);
                            e.dataTransfer.effectAllowed = 'move';
                            setDragging(s.id);
                            setHover(null);
                          }}
                          onDragEnd={endDrag}
                          onClick={() => onSelect(s.id)}
                          onMouseEnter={() => onHover?.(s.id)}
                          onMouseMove={preview ? undefined : petting(s.id).onMouseMove}
                          onMouseLeave={() => {
                            onHover?.(null);
                            if (!preview) petting(s.id).onMouseLeave?.();
                          }}
                        >
                          {show.focus && <FocusEffects level={focus} />}
                          {/* A pleased pet looks up from its work for a moment. */}
                          <Sprite
                            session={s}
                            provider={s.provider}
                            mood={joy ? 'idle' : pose.mood}
                            size={80}
                          />
                          {joy && <PetJoy key={joy.key} reaction={joy} />}
                          {pose.posture === 'dozing' && <span className="doze-mark">z z</span>}
                        </button>
                        {onVeil && canVeil(s) && (
                          <VeilButton
                            name={privacy ? s.provider : sessionName(s)}
                            onVeil={() => onVeil(s)}
                          />
                        )}
                        {onPin && (
                          <PinButton
                            name={privacy ? s.provider : sessionName(s)}
                            pinned={s.pinned}
                            onPin={() => onPin(s)}
                          />
                        )}
                        <Furniture kind="equipment" look={desk} />
                        {quota && <QuotaBadge quota={quota} />}
                        {show.papers && <PaperPile count={deskPapers(s, clock)} level={focus} />}
                        {arrival && (
                          <ArrivalBurst key={arrival.id} receivedAt={arrival.receivedAt} />
                        )}
                        {show.beacon && pose.working && <WorkingBeacon level={focus} />}
                        {show.branch && (
                          <button
                            className={`desk-branch branch-${branch.kind}`}
                            title={privacy ? undefined : `${branch.label} · ${branch.detail}`}
                            onClick={() => onSelect(s.id)}
                          >
                            <GitBranch size={9} />
                            <span>{privacy ? t.desk.hidden : branch.label}</span>
                          </button>
                        )}
                        <button
                          className={`desk-name ${active ? 'selected' : ''}`}
                          onClick={() => onSelect(s.id)}
                          title={privacy ? undefined : sessionName(s)}
                        >
                          <strong>
                            <i style={{ background: MOODS[s.status].color }} />
                            <span>{privacy ? s.provider : sessionName(s)}</span>
                            {s.pinned && <Pin size={9} />}
                          </strong>
                          <small>
                            <span>
                              {pose.working
                                ? s.resident && s.resident.activeCount > 1
                                  ? t.desk.runningTasks(s.resident.activeCount)
                                  : t.desk.working
                                : MOODS[s.status].label}
                            </span>
                            {isTeammate(s) && (
                              <b className="desk-teammate" title={t.desk.teammate.hint}>
                                {t.desk.teammate.tag}
                              </b>
                            )}
                            {unread > 0 && <em>{t.desk.unread}</em>}
                          </small>
                        </button>
                        {shown && (
                          <SpeechBubble
                            session={s}
                            speech={shown.speech}
                            peek={shown.peek}
                            quote={hover === s.id && closed !== s.id}
                            privacy={privacy}
                            onViewed={() => {
                              if (bubble && !privacy)
                                onReceipt([{ id: bubble.id, version: bubble.version }], 'view');
                            }}
                            // The bubble opens its colleague's card on the conversation.
                            onOpen={() => {
                              if (bubble && !privacy)
                                onReceipt([{ id: bubble.id, version: bubble.version }], 'view');
                              onConversation(bubble?.sessionId ?? s.id);
                            }}
                            onDismiss={() => {
                              setClosed(s.id);
                              if (bubble)
                                onReceipt([{ id: bubble.id, version: bubble.version }], 'dismiss');
                            }}
                            reply={
                              canReply
                                ? {
                                    title: t.terminal.replyTitle(targetLine(replyTarget!, false)),
                                    open: replying?.station === s.id,
                                    onClick: () =>
                                      setReplying(
                                        replying?.station === s.id
                                          ? null
                                          : { station: s.id, id: replyId, target: replyTarget! },
                                      ),
                                  }
                                : undefined
                            }
                          />
                        )}
                        {quick && replying?.station === s.id && (
                          <QuickReply
                            key={replying.id}
                            target={
                              replyTargets[replying.id] ?? {
                                ...replying.target,
                                status: 'gone',
                                canSend: false,
                              }
                            }
                            name={sessionName(byId.get(replying.id) ?? s)}
                            onClose={() => setReplying(null)}
                            onJump={api.jump ? () => void jumpTo(replying.id) : undefined}
                            onSend={async (text, replaceDraft, allowPartialDraft, images) => {
                              const result = await onReply!(
                                replying.id,
                                text,
                                replaceDraft,
                                allowPartialDraft,
                                images,
                              );
                              if (result.status === 'sent') markSent(replying.id);
                              return result;
                            }}
                          />
                        )}
                      </div>
                    );
                  })}
                  {area.stations.flatMap((station) =>
                    station.children.map((child) => {
                      if (child.stack) {
                        const members = child.stack.map((id) => byId.get(id)!);
                        return (
                          <HelperStack
                            key={`stack:${station.id}`}
                            members={members}
                            parentId={station.id}
                            at={child}
                            pose={(h) => presentSession(h, clock)}
                            news={(h) =>
                              notices.some(
                                (n) => n.sessionId === h.id && !n.seenAt && isInboxNotice(n),
                              )
                            }
                            privacy={privacy}
                            className={`${members.some((h) => h.id === selected) ? 'chosen' : ''} ${members.some((h) => h.id === spotlight) ? 'is-spotlight' : spotlight ? 'is-dimmed' : ''}`}
                            selected={selected}
                            onOpen={onSelect}
                            canVeil={canVeil}
                            onVeil={onVeil}
                          />
                        );
                      }
                      const s = byId.get(child.id)!;
                      const childPose = presentSession(s, clock);
                      return (
                        <HelperDesk
                          key={s.id}
                          session={s}
                          parentId={station.id}
                          at={child}
                          mood={childPose.mood}
                          working={childPose.working}
                          news={notices.some(
                            (n) => n.sessionId === s.id && !n.seenAt && isInboxNotice(n),
                          )}
                          privacy={privacy}
                          className={`${selected === s.id ? 'chosen' : ''} ${spotlight === s.id ? 'is-spotlight' : spotlight ? 'is-dimmed' : ''}`}
                          onClick={() => onSelect(s.id)}
                          onVeil={onVeil && canVeil(s) ? () => onVeil(s) : undefined}
                        />
                      );
                    }),
                  )}
                </div>
              );
            })}
            {!primary.length && (
              <div className="scene-empty">
                <Armchair size={30} />
                <h3>{t.office.empty.title}</h3>
                <p>{t.office.empty.body}</p>
                <button onClick={onShowWaiting}>{t.office.empty.action}</button>
              </div>
            )}
          </div>
        </div>
      </div>
      {dragging && (
        <div className="stage-hud drag-hint" role="status">
          {dropKey === null
            ? t.office.drop.newZone
            : dropKey && dragFrom && dropKey !== projectKey(dragFrom)
              ? t.office.drop.moveTo(layout.projects.find((p) => p.key === dropKey)?.name)
              : insert
                ? t.office.drop.reorder
                : t.office.drop.elsewhere}
        </div>
      )}
      <div className="stage-hud hud-bottom-left office-card-bottom">
        <span className="hud-pill">
          {phase === 'night' || phase === 'dusk' ? <Moon size={12} /> : <Sun size={12} />}
          {t.office.phase[phase]}
          <i />
          {t.office.hud.counts(layout.projects.length, primary.length)}
          {sessions.length - primary.length > 0
            ? ` · ${t.office.hud.helpers(sessions.length - primary.length)}`
            : ''}
          {working > 0 && (
            <>
              <i />
              <em>{t.office.hud.working(working)}</em>
            </>
          )}
        </span>
        {callers.length > 0 && (
          <button
            className="hud-pill hud-call"
            title={t.office.hud.callTitle}
            onClick={() => {
              const i = callers.findIndex(
                (s) => s.id === selected || s.resident?.sessionIds.includes(selected ?? ''),
              );
              onSelect(callers[(i + 1) % callers.length].id);
            }}
          >
            <i className="hud-call-dot" />
            {t.office.hud.calling(callers.length)}
          </button>
        )}
        {footer}
      </div>
      <div className="stage-hud hud-bottom-right scene-controls">
        {focused && (
          <button className="zone-back" onClick={fit}>
            <Maximize2 size={12} />
            <span>{t.office.zoom.zoneBack(privacy ? t.desk.project : focused.name)}</span>
          </button>
        )}
        <button
          aria-label={t.office.zoom.outLabel}
          title={t.office.zoom.outTitle}
          disabled={scale < 0.2}
          onClick={() => zoomBy(-0.15)}
        >
          <Minus size={14} />
        </button>
        <button
          className={`zoom-readout ${isFit ? 'is-fit' : ''}`}
          aria-label={t.office.zoom.fitLabel}
          title={t.office.zoom.fitTitle}
          onClick={fit}
        >
          {isFit ? <Maximize2 size={12} /> : null}
          <span>{isFit ? t.office.zoom.fit : `${Math.round(scale * 100)}%`}</span>
        </button>
        <button
          aria-label={t.office.zoom.inLabel}
          title={t.office.zoom.inTitle}
          disabled={scale >= 2}
          onClick={() => zoomBy(0.2)}
        >
          <Plus size={14} />
        </button>
      </div>
    </section>
  );
}
