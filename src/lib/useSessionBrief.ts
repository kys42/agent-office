import { useCallback, useEffect, useRef, useState } from 'react';
import type { Session } from '../shared/types';
import { applyBriefPatch, emptyBrief, type BriefView } from '../shared/brief';
import { sessionName } from '../shared/office';
import { m } from '../shared/i18n';
import { api } from './api';

/**
 * The demo's brief: made from the sample colleague itself, so the panel can be seen (and tested)
 * without any engine. Nothing is sent anywhere.
 */
export function demoBrief(s: Session, at = Date.now()): BriefView {
  const d = m().brief.demo;
  const { doc } = applyBriefPatch(
    emptyBrief(s.id),
    {
      goal: sessionName(s),
      status: s.activity?.text || s.action || d.status,
      add: {
        questions: s.status === 'call' ? d.openQuestions : [],
        nextSteps: d.nextSteps,
        decisions: d.decisions,
        scope: [s.project, ...d.scope],
        files: s.cwd ? [`${s.cwd}/README.md`] : [],
        links: ['https://github.com/kys42/agent-branch-office'],
      },
      update: [],
      resolve: [],
      remove: [],
    },
    { at },
  );
  return {
    brief: {
      ...doc,
      updatedAt: at,
      lastEventId: s.activity?.eventId ?? '',
      lastEventAt: at,
      engine: 'claude',
      model: 'haiku',
    },
    running: false,
    error: null,
  };
}

/**
 * One session's brief for the panel. Read only while the beta is on (`enabled`): off, it makes
 * no call at all. Read again when the collector says a brief or a run changed (`stamp`).
 */
export function useSessionBrief({
  session,
  enabled,
  stamp,
  demo,
}: {
  session: Session;
  enabled: boolean;
  stamp: string | undefined;
  demo: boolean;
}) {
  const [view, setView] = useState<BriefView | null>(null);
  const [failed, setFailed] = useState(false);
  const id = session.id;
  const reading = useRef(0);
  // The demo builds its brief once per colleague and keeps it (a refresh moves its time).
  const demoAt = useRef(new Map<string, number>());
  const sample = useRef(session);
  sample.current = session;
  useEffect(() => {
    setView(null);
    setFailed(false);
  }, [id]);
  useEffect(() => {
    if (!enabled) return;
    if (demo) {
      const at = demoAt.current.get(id) ?? Date.now() - 4 * 60_000;
      demoAt.current.set(id, at);
      setView(demoBrief(sample.current, at));
      return;
    }
    if (!api.brief) return;
    const n = ++reading.current;
    api
      .brief(id)
      .then((v) => n === reading.current && (setView(v), setFailed(false)))
      .catch(() => n === reading.current && setFailed(true));
  }, [id, enabled, stamp, demo]);
  const refresh = useCallback(async () => {
    if (!enabled) return;
    if (demo) {
      setView((v) => (v ? { ...v, running: true } : v));
      await new Promise((r) => setTimeout(r, 400));
      demoAt.current.set(id, Date.now());
      setView(demoBrief(sample.current, Date.now()));
      return;
    }
    if (!api.briefRefresh) return;
    const n = ++reading.current;
    try {
      const v = await api.briefRefresh(id);
      if (n === reading.current) setView(v);
      setFailed(false);
    } catch {
      if (n === reading.current) setFailed(true);
    }
  }, [id, enabled, demo]);
  return { view: enabled ? view : null, failed, refresh };
}
