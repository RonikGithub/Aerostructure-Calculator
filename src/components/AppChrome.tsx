/**
 * App-wide pieces: undo/redo buttons and shortcuts, the shared-link prompt,
 * the copy-link button and the error screen.
 */

import { Component, useEffect, useState } from 'react';
import type { ErrorInfo, ReactNode } from 'react';
import { TEMPLATES } from '../core/templates';
import type { DesignFile } from '../state/store';
import { decodeDesign, makeDesignFile, redo, SHARE_PARAM, shareUrl, undo, useHistory, useStore } from '../state/store';
import { downloadText, fileStem } from './download';

// ---------------------------------------------------------------- undo / redo

function UndoIcon({ flip }: { flip?: boolean }) {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" style={flip ? { transform: 'scaleX(-1)' } : undefined}>
      <path d="M5.5 3 L2.5 6 L5.5 9" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M3 6 H9.5 A3.5 3.5 0 0 1 9.5 13 H6" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  );
}

const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);
const MOD = isMac ? '⌘' : 'Ctrl+';

export function UndoButtons({ labelled = false }: { labelled?: boolean }) {
  const canUndo = useHistory((h) => h.past.length > 0);
  const canRedo = useHistory((h) => h.future.length > 0);
  const cls = labelled ? 'btn' : 'btn btn--ghost btn--icon';
  return (
    <div className={labelled ? 'undo-buttons undo-buttons--labelled' : 'undo-buttons'} role="group" aria-label="Undo and redo">
      <button type="button" className={cls} disabled={!canUndo} onClick={() => undo()} title={`Undo (${MOD}Z)`} aria-label={labelled ? undefined : 'Undo'}>
        <UndoIcon />
        {labelled && 'Undo'}
      </button>
      <button type="button" className={cls} disabled={!canRedo} onClick={() => redo()} title={`Redo (${MOD}${isMac ? '⇧Z' : 'Y'})`} aria-label={labelled ? undefined : 'Redo'}>
        <UndoIcon flip />
        {labelled && 'Redo'}
      </button>
    </div>
  );
}

/** Ctrl/⌘+Z and Ctrl+Y / Ctrl/⌘+Shift+Z. Text fields keep their own undo while focused. */
export function useUndoShortcuts() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return;
      const k = e.key.toLowerCase();
      if (k === 'z' && !e.shiftKey) {
        if (undo()) e.preventDefault();
      } else if (k === 'y' || (k === 'z' && e.shiftKey)) {
        if (redo()) e.preventDefault();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
}

// ---------------------------------------------------------------- share link

export function CopyLinkButton({ className = 'btn' }: { className?: string }) {
  const [state, setState] = useState<'idle' | 'copied'>('idle');
  const copy = async () => {
    const url = shareUrl();
    try {
      await navigator.clipboard.writeText(url);
      setState('copied');
      setTimeout(() => setState('idle'), 2000);
    } catch {
      window.prompt('Copy this link to share the design:', url);
    }
  };
  return (
    <button type="button" className={className} onClick={() => void copy()} title="Copy a link that opens this design, flight and settings">
      {state === 'copied' ? 'Link copied' : 'Copy link'}
    </button>
  );
}

function clearShareParam() {
  const url = new URL(window.location.href);
  url.searchParams.delete(SHARE_PARAM);
  window.history.replaceState(null, '', url.pathname + url.search + url.hash);
}

/** Offers to open a design that arrived in the URL, without overwriting the visitor's own design unasked. */
export function SharedDesignPrompt() {
  const loadDesign = useStore((s) => s.loadDesign);
  const [incoming, setIncoming] = useState<{ file: DesignFile } | { error: string } | null>(() => {
    const payload = new URLSearchParams(window.location.search).get(SHARE_PARAM);
    if (!payload) return null;
    try {
      return { file: decodeDesign(payload) };
    } catch (e) {
      return { error: e instanceof Error ? e.message : 'This link could not be read.' };
    }
  });
  if (!incoming) return null;
  const close = () => {
    clearShareParam();
    setIncoming(null);
  };
  if ('error' in incoming) {
    return (
      <div className="share-prompt no-print">
        <div className="banner banner--fail share-prompt__inner">
          <span>
            <strong>Shared design not opened.</strong> {incoming.error}
          </span>
          <button type="button" className="btn btn--sm" onClick={close}>
            Dismiss
          </button>
        </div>
      </div>
    );
  }
  return (
    <div className="share-prompt no-print">
      <div className="banner banner--info share-prompt__inner">
        <span>
          <strong>Shared design: {incoming.file.rocket.name || 'Untitled rocket'}.</strong> Opening it replaces your current design (Undo brings yours back).
        </span>
        <span className="share-prompt__actions">
          <button
            type="button"
            className="btn btn--sm btn--primary"
            onClick={() => {
              loadDesign(incoming.file);
              close();
            }}
          >
            Open shared design
          </button>
          <button type="button" className="btn btn--sm" onClick={close}>
            Keep mine
          </button>
        </span>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- errors

function downloadDesign() {
  const file = makeDesignFile();
  downloadText(JSON.stringify(file, null, 2), `${fileStem(file.rocket.name)}.json`, 'application/json');
}

function ErrorScreen({ error }: { error: Error }) {
  const canUndo = useHistory((h) => h.past.length > 0);
  const loadTemplate = useStore((s) => s.loadTemplate);
  return (
    <div className="page">
      <div className="page-head">
        <h1>Calculation failed</h1>
      </div>
      <section className="sheet">
        <div className="sheet__body stack">
          <p style={{ margin: 0 }}>
            This design or flight input stopped the calculation. Undo the last change, or download the design to keep it and load an example.
          </p>
          <p className="muted small" style={{ margin: 0 }}>
            Error: {error.message || String(error)}
          </p>
          <div className="row" style={{ gap: 'var(--s2)' }}>
            {canUndo && (
              <button type="button" className="btn btn--primary" onClick={() => undo()}>
                Undo last change
              </button>
            )}
            <button type="button" className="btn" onClick={downloadDesign}>
              Download design
            </button>
            <button type="button" className="btn" onClick={() => loadTemplate(TEMPLATES[0].id)}>
              Load an example
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}

interface BoundaryProps {
  children: ReactNode;
  /** The error state clears when any of these change (route, design). */
  resetKeys: unknown[];
  /** Render nothing on error instead of the error screen (header widgets). */
  silent?: boolean;
}

export class ErrorBoundary extends Component<BoundaryProps, { error: Error | null }> {
  state: { error: Error | null } = { error: null };

  static getDerivedStateFromError(error: unknown) {
    return { error: error instanceof Error ? error : new Error(String(error)) };
  }

  componentDidCatch(error: unknown, info: ErrorInfo) {
    if (!this.props.silent) console.error('Aerostructure Calculator error', error, info.componentStack);
  }

  componentDidUpdate(prev: BoundaryProps) {
    if (this.state.error && prev.resetKeys.some((k, i) => k !== this.props.resetKeys[i])) this.setState({ error: null });
  }

  render() {
    if (this.state.error) return this.props.silent ? null : <ErrorScreen error={this.state.error} />;
    return this.props.children;
  }
}

/** Route + design identity, for resetting error boundaries. */
export function useResetKeys(pathname: string): unknown[] {
  const rocket = useStore((s) => s.rocket);
  const flight = useStore((s) => s.flight);
  const settings = useStore((s) => s.settings);
  return [pathname, rocket, flight, settings];
}
