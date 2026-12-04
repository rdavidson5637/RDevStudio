import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  TAB_TITLE_AWAY,
  TAB_TITLE_BACK,
  TAB_TITLE_BACK_MS,
  createTabTitleController,
} from "@/lib/tab-title";

const REAL = "Work - RDev Studio";

function fakeDoc(title = REAL) {
  return { title, visibilityState: "visible" as string };
}

describe("tab title welcome-back", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("hide -> away line, show -> welcome line -> real title restored exactly", () => {
    const doc = fakeDoc();
    const c = createTabTitleController(doc);

    doc.visibilityState = "hidden";
    c.onVisibilityChange();
    expect(doc.title).toBe(TAB_TITLE_AWAY);

    doc.visibilityState = "visible";
    c.onVisibilityChange();
    expect(doc.title).toBe(TAB_TITLE_BACK);

    vi.advanceTimersByTime(TAB_TITLE_BACK_MS - 1);
    expect(doc.title).toBe(TAB_TITLE_BACK);
    vi.advanceTimersByTime(1);
    expect(doc.title).toBe(REAL);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("reads the title at hide time, so a new page title after navigation is kept", () => {
    const doc = fakeDoc();
    const c = createTabTitleController(doc);
    doc.title = "Contact - RDev Studio";

    doc.visibilityState = "hidden";
    c.onVisibilityChange();
    doc.visibilityState = "visible";
    c.onVisibilityChange();
    vi.runAllTimers();
    expect(doc.title).toBe("Contact - RDev Studio");
  });

  it("hiding again during the welcome line keeps the real title, not the welcome line", () => {
    const doc = fakeDoc();
    const c = createTabTitleController(doc);

    doc.visibilityState = "hidden";
    c.onVisibilityChange();
    doc.visibilityState = "visible";
    c.onVisibilityChange();
    doc.visibilityState = "hidden";
    c.onVisibilityChange();
    expect(doc.title).toBe(TAB_TITLE_AWAY);
    expect(vi.getTimerCount()).toBe(0);

    doc.visibilityState = "visible";
    c.onVisibilityChange();
    vi.runAllTimers();
    expect(doc.title).toBe(REAL);
  });

  it("does not overwrite a title the app set during the welcome line", () => {
    const doc = fakeDoc();
    const c = createTabTitleController(doc);

    doc.visibilityState = "hidden";
    c.onVisibilityChange();
    doc.visibilityState = "visible";
    c.onVisibilityChange();
    doc.title = "Hire - RDev Studio";
    vi.runAllTimers();
    expect(doc.title).toBe("Hire - RDev Studio");
  });

  it("leaves a title the app set while hidden alone on return", () => {
    const doc = fakeDoc();
    const c = createTabTitleController(doc);

    doc.visibilityState = "hidden";
    c.onVisibilityChange();
    doc.title = "Services - RDev Studio";
    doc.visibilityState = "visible";
    c.onVisibilityChange();
    expect(doc.title).toBe("Services - RDev Studio");
    expect(vi.getTimerCount()).toBe(0);
  });

  it("dispose restores the real title and clears the timer", () => {
    const doc = fakeDoc();
    const c = createTabTitleController(doc);

    doc.visibilityState = "hidden";
    c.onVisibilityChange();
    c.dispose();
    expect(doc.title).toBe(REAL);

    doc.visibilityState = "hidden";
    c.onVisibilityChange();
    doc.visibilityState = "visible";
    c.onVisibilityChange();
    c.dispose();
    expect(doc.title).toBe(REAL);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("does nothing on a visible event with no prior hide", () => {
    const doc = fakeDoc();
    const c = createTabTitleController(doc);
    c.onVisibilityChange();
    expect(doc.title).toBe(REAL);
    expect(vi.getTimerCount()).toBe(0);
  });
});
