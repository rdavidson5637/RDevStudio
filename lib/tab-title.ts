// Tab-title welcome-back: swap the document title while the tab is hidden,
// show a short welcome line on return, then put the real title back.
// Kept free of React and the DOM globals so it can be unit tested in Node.

export const TAB_TITLE_AWAY = "Come back, the kettle's on";
export const TAB_TITLE_BACK = "Welcome back";
export const TAB_TITLE_BACK_MS = 2500;

export interface TitleDocument {
  title: string;
  readonly visibilityState: string;
}

export interface TabTitleOptions {
  awayTitle?: string;
  backTitle?: string;
  backMs?: number;
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (id: unknown) => void;
}

export interface TabTitleController {
  /** Call on every `visibilitychange` event. */
  onVisibilityChange: () => void;
  /** Stop any pending timer and put the real title back if it is swapped. */
  dispose: () => void;
}

export function createTabTitleController(
  doc: TitleDocument,
  {
    awayTitle = TAB_TITLE_AWAY,
    backTitle = TAB_TITLE_BACK,
    backMs = TAB_TITLE_BACK_MS,
    setTimer = (fn, ms) => setTimeout(fn, ms),
    clearTimer = (id) => clearTimeout(id as ReturnType<typeof setTimeout>),
  }: TabTitleOptions = {}
): TabTitleController {
  // The real title, held only while one of our lines is showing.
  let original: string | null = null;
  let timer: unknown = null;

  const stopTimer = () => {
    if (timer !== null) {
      clearTimer(timer);
      timer = null;
    }
  };

  const restore = () => {
    stopTimer();
    // Only put the real title back if our line is still showing. If the app
    // set a new title in the meantime (client-side navigation), keep that.
    if (original !== null && (doc.title === awayTitle || doc.title === backTitle)) {
      doc.title = original;
    }
    original = null;
  };

  const onVisibilityChange = () => {
    if (doc.visibilityState === "hidden") {
      if (original === null) {
        original = doc.title;
      } else if (doc.title !== backTitle) {
        // Welcome line was replaced by a real title before we hid again.
        original = doc.title;
      }
      stopTimer();
      doc.title = awayTitle;
      return;
    }

    if (original === null) return;

    if (doc.title !== awayTitle) {
      // Something else changed the title while hidden; leave it alone.
      original = null;
      return;
    }

    doc.title = backTitle;
    stopTimer();
    timer = setTimer(restore, backMs);
  };

  return { onVisibilityChange, dispose: restore };
}
