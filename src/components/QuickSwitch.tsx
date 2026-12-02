import { useCallback, useEffect, useState } from 'react';
import { api } from '../lib/api';
import { useOffice } from '../lib/useOffice';
import { CommandPalette } from './CommandPalette';

/**
 * The quick switch window (`#switch`, #466): the big office's ⌘K palette on its own, opened by a
 * global shortcut while the dock is shown. It lists the sessions by their last activity; the one
 * chosen opens as the dock would open it (its card, or the card already open brought forward).
 * The window is kept and reused: each open starts again with an empty search.
 */
export function QuickSwitch() {
  const [toast, setToast] = useState('');
  const notify = useCallback((message: string) => setToast(message), []);
  const { snapshot, model } = useOffice(false, notify);
  const [round, setRound] = useState(0);
  useEffect(() => {
    document.body.classList.add('switch-mode');
    return () => document.body.classList.remove('switch-mode');
  }, []);
  useEffect(
    () =>
      api.quickSwitch?.onOpen(() => {
        setToast('');
        setRound((n) => n + 1);
      }),
    [],
  );
  const privacy = snapshot?.preferences.privacy ?? false;
  return (
    <>
      <CommandPalette
        key={round}
        variant="switch"
        sessions={model.residents}
        notices={snapshot?.notices ?? []}
        actions={[]}
        demo={false}
        privacy={privacy}
        onClose={() => void api.quickSwitch?.close()}
        onSelect={(id) => void api.quickSwitch?.select(id).catch((e) => notify(e.message))}
      />
      {toast && (
        <div className="dock-toast" role="status">
          {toast}
        </div>
      )}
    </>
  );
}
