import { PetAppearanceContext } from './PetAppearanceContext';
import { DeskAppearanceContext } from './DeskAppearanceContext';
import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../lib/api';
import { useOffice } from '../lib/useOffice';
import { useTerminalSend } from '../lib/useTerminalSend';
import type { CardTarget, CardWindowState, ZoneRule } from '../shared/types';
import type { BookmarkFocus } from '../shared/bookmarks';
import { Inspector } from './Inspector';
import { useBriefPanel } from '../lib/useBriefPanel';
import { BriefSide, briefShown } from './SessionBrief';
import { useI18n } from '../lib/i18n';
import { cardReadSettings } from '../shared/card-reads';
import {
  cardHandAction,
  cardOwnWindow,
  cardPinAction,
  readCardPin,
  type CardPinAction,
} from '../shared/card-windows';
import { sessionName } from '../shared/office';
import { isPaletteKey } from '../shared/quick-switch';
import { isMac } from '../lib/platform';

/**
 * The dock card window: a colleague's card opened at a desk or bubble of the desk pet / row.
 * Same office core and the very same card as the big office's right column — only the frame
 * differs: it is moved by its header, closes on Esc or when the person clicks elsewhere, and
 * "전체 모드" moves to the big office on that colleague.
 */
export function DockCard() {
  const { t } = useI18n();
  const [toast, setToast] = useState('');
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const notify = useCallback((message: string) => {
    setToast(message);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setToast(''), 3600);
  }, []);
  const { snapshot, model, setPrefs, patch, pin, receipt, returnToOffice, bookmark, unbookmark } =
    useOffice(false, notify);
  const send = useTerminalSend(false, notify);
  const [target, setTarget] = useState<CardTarget | null>(null);
  const targetRef = useRef<CardTarget | null>(null);
  const [bookmarkFocus, setBookmarkFocus] = useState<BookmarkFocus | null>(null);
  const focusSerial = useRef(0);
  const receivedTarget = useRef(false);
  const [opened, setOpened] = useState(0);
  const [conversation, setConversation] = useState(0);
  // The quick switch chose this colleague (#466): the caret goes to its message box once that
  // box is there (a slow load too), and the request goes with the colleague it was made for.
  const [compose, setCompose] = useState<{ id: string; n: number } | null>(null);
  const { reload } = send;
  const acceptTarget = useCallback(
    (next: CardTarget | null) => {
      receivedTarget.current = true;
      const previous = targetRef.current;
      targetRef.current = next;
      setTarget(next);
      setBookmarkFocus(
        next?.bookmark
          ? {
              sessionId: next.id,
              eventId: next.bookmark.eventId,
              at: next.bookmark.at,
              key: ++focusSerial.current,
            }
          : null,
      );
      if (!next) return;
      // A bookmark in the same card preserves notes and the pages already read.
      if (previous?.id !== next.id) setOpened((n) => n + 1);
      if (next.conversation) setConversation((n) => n + 1);
      setCompose((c) => (next.compose ? { id: next.id, n: (c?.n ?? 0) + 1 } : null));
      reload();
    },
    [reload],
  );
  const [windowState, setWindowState] = useState<CardWindowState>({
    pinned: false,
    positionRemembered: false,
  });
  const [windowBusy, setWindowBusy] = useState(false);
  useEffect(() => {
    let active = true;
    const stop = api.onCardState?.((state) => {
      if (active) setWindowState(state);
    });
    void api
      .cardState?.()
      .then((state) => {
        if (!active) return;
        setWindowState(state);
        if (!receivedTarget.current && state.target !== undefined) acceptTarget(state.target);
      })
      .catch((e) => notify(e.message));
    return () => {
      active = false;
      stop?.();
    };
  }, [notify, acceptTarget]);
  const changeWindow = async (action: CardPinAction | 'position-on' | 'position-off') => {
    setWindowBusy(true);
    try {
      await api.card?.(action);
    } catch (e) {
      notify((e as Error).message);
    } finally {
      setWindowBusy(false);
    }
  };
  const select = (next: CardTarget) => {
    void api.card?.('select', next).catch((e) => notify(e.message));
  };
  useEffect(() => api.onCard?.(acceptTarget), [acceptTarget]);
  useEffect(() => {
    document.body.classList.add('card-mode');
    // On a Mac the window is vibrant glass (desktop/main.ts): the page lets it show through.
    document.body.classList.toggle('is-mac', /Mac/i.test(navigator.userAgent));
    const key = (e: KeyboardEvent) => {
      // ⌘K (Ctrl+K) here opens the quick switch, as the dock's shortcut does (#466).
      if (api.quickSwitch && isPaletteKey(e, isMac) && !e.defaultPrevented) {
        e.preventDefault();
        void api.quickSwitch.open();
        return;
      }
      if (e.key !== 'Escape' || e.isComposing) return;
      // In a field, Esc leaves the field first, as in the big office.
      const field =
        e.target instanceof Element ? e.target.closest('input, textarea, select') : null;
      if (field instanceof HTMLElement) field.blur();
      else void api.card?.('close');
    };
    // A press on a text box asks for the keyboard: after another app was used (the card kept
    // open, or a jump to the terminal) the caret would blink while keys go to that app.
    const press = (e: PointerEvent) => {
      const field =
        e.target instanceof Element ? e.target.closest('input, textarea, [contenteditable]') : null;
      if (field) void api.card?.('focus');
    };
    window.addEventListener('keydown', key);
    window.addEventListener('pointerdown', press, true);
    return () => {
      document.body.classList.remove('card-mode');
      window.removeEventListener('keydown', key);
      window.removeEventListener('pointerdown', press, true);
    };
  }, []);
  const sessions = snapshot?.sessions ?? [];
  const session = target ? sessions.find((s) => s.id === target.id) : undefined;
  useEffect(() => {
    if (!compose || target?.id !== compose.id) return;
    const take = () => {
      const box = document.querySelector<HTMLTextAreaElement>('.terminal-send textarea');
      if (!box || box.disabled) return false;
      box.focus({ preventScroll: true });
      setCompose(null);
      return true;
    };
    if (take()) return;
    const watch = new MutationObserver(() => {
      if (take()) watch.disconnect();
    });
    watch.observe(document.body, { childList: true, subtree: true, attributes: true });
    // A colleague with no message box: the request lapses rather than waiting for the next one.
    const lapse = setTimeout(() => {
      watch.disconnect();
      setCompose(null);
    }, 10_000);
    return () => {
      watch.disconnect();
      clearTimeout(lapse);
    };
  }, [compose, target?.id]);
  const prefs = snapshot?.preferences;
  const briefPanel = useBriefPanel('drawer', false, false);
  const requestedWidth =
    session && briefPanel.open && briefShown(prefs?.sessionBrief, session, !!prefs?.privacy)
      ? briefPanel.width
      : 0;
  const targetId = target?.id;
  useEffect(() => {
    if (targetId)
      void api.cardBriefWidth?.(targetId, requestedWidth).catch((e) => notify(e.message));
  }, [targetId, requestedWidth, notify]);
  const layout = windowState.briefLayout;
  const cardPin = readCardPin(windowState);
  const ownWindow = cardOwnWindow(cardPin);
  // In its own app window the card fills the system's frame and its header moves the window.
  useEffect(() => {
    document.body.classList.toggle('card-window', ownWindow);
  }, [ownWindow]);
  // The window's title is whose card it is (Mission Control, the Window menu, the taskbar);
  // hidden like the card's name while the screen is shared.
  const title = session
    ? prefs?.privacy
      ? t.inspector.hiddenTeammate
      : sessionName(session)
    : null;
  const appTitle = useRef(document.title);
  useEffect(() => {
    document.title = title ?? appTitle.current;
  }, [title]);
  const close = () => void api.card?.('close');
  const content = (
    <div
      className="dock-card"
      data-brief-side={layout?.side}
      style={
        layout
          ? {
              gridTemplateColumns:
                layout.side === 'left'
                  ? `${layout.width}px minmax(${layout.minCardWidth}px, 1fr)`
                  : `minmax(${layout.minCardWidth}px, 1fr) ${layout.width}px`,
            }
          : undefined
      }
    >
      {session && target ? (
        <Inspector
          onPrefs={setPrefs}
          // A fresh card per colleague: it opens on the conversation.
          key={`${session.id}:${opened}`}
          session={session}
          sessions={sessions}
          colleagues={model.residents}
          notices={snapshot?.notices ?? []}
          memberIds={model.ownerOf(session.id)?.resident?.sessionIds ?? [session.id]}
          resident={model.ownerOf(session.id)}
          onReceipt={receipt}
          onSelect={(id) => select({ id })}
          // Bubbles handed on: a kept card stays on its conversation (`cardHandAction`).
          onHandTo={(id) =>
            void api.card?.(cardHandAction(cardPin), { id }).catch((e) => notify(e.message))
          }
          showConversation={conversation}
          onClose={close}
          onExpand={() => void api.card?.('expand', { id: session.id })}
          onPatch={patch}
          onPin={(s) =>
            void pin(s)
              .then((on) => notify(on ? t.app.toast.pinned : t.app.toast.unpinned))
              .catch((e) => notify((e as Error).message))
          }
          onReturn={returnToOffice}
          notify={notify}
          demo={false}
          privacy={prefs?.privacy ?? false}
          reading={cardReadSettings(prefs)}
          zoneRules={prefs?.zoneRules ?? []}
          onZoneRules={async (zoneRules: ZoneRule[]) => {
            if (await setPrefs({ zoneRules })) notify(t.app.toast.zonesSaved);
          }}
          terminalSend={send.enabled}
          bookmarked={snapshot?.bookmarked?.[session.id]}
          onBookmark={bookmark}
          bookmarkMarks={snapshot?.bookmarked}
          bookmarkStamp={JSON.stringify([
            snapshot?.bookmarkStamp,
            snapshot?.bookmarked,
            prefs?.excludedProjects,
            prefs?.enabledProviders,
          ])}
          showOutputs={prefs?.cardOutputs !== false}
          showChatOutputs={prefs?.chatOutputs !== false}
          outputStamp={snapshot?.outputStamp ?? ''}
          outputVisibility={JSON.stringify([prefs?.excludedProjects, prefs?.enabledProviders])}
          antigravityReplyBeta={prefs?.antigravityReplyBeta}
          sessionBrief={prefs?.sessionBrief}
          onUnbookmark={unbookmark}
          onOpenBookmark={(b) =>
            select({ id: b.sessionId, bookmark: { eventId: b.eventId, at: b.at } })
          }
          focus={bookmarkFocus}
          onFocused={() => setBookmarkFocus(null)}
          movable
          cardPin={cardPin}
          positionRemembered={windowState.positionRemembered}
          windowBusy={windowBusy}
          onCardPin={(next) => void changeWindow(cardPinAction(next))}
          onPositionRemember={(on) => void changeWindow(on ? 'position-on' : 'position-off')}
        />
      ) : null}
      {session && target && (
        // The native window provides a column for this popup's brief.
        <BriefSide
          key={`brief:${session.id}`}
          session={session}
          settings={prefs?.sessionBrief}
          stamp={snapshot?.briefStamp}
          demo={false}
          privacy={prefs?.privacy ?? false}
          placement="drawer"
          attachedSide={layout?.side}
          outputStamp={snapshot?.outputStamp ?? ''}
          outputVisibility={JSON.stringify([prefs?.excludedProjects, prefs?.enabledProviders])}
          notify={notify}
        />
      )}
      {!(session && target) && (
        <div className="dock-card-empty">
          <p>{snapshot ? t.dock.card.missing : t.dock.card.opening}</p>
          <button className="button subtle" onClick={close}>
            {t.app.close}
          </button>
        </div>
      )}
      {toast && (
        <div className="dock-card-toast" role="status">
          {toast}
        </div>
      )}
    </div>
  );

  return (
    <PetAppearanceContext.Provider value={prefs?.petAppearance}>
      <DeskAppearanceContext.Provider value={prefs?.deskAppearance}>
        {content}
      </DeskAppearanceContext.Provider>
    </PetAppearanceContext.Provider>
  );
}
