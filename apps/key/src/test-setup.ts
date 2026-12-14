import "@testing-library/jest-dom/vitest";
import { cleanup } from "@testing-library/react";
import { afterEach, beforeEach } from "vitest";

if (typeof HTMLDialogElement.prototype.showModal !== "function") {
  HTMLDialogElement.prototype.showModal = function showModal(
    this: HTMLDialogElement,
  ): void {
    if (this.open) {
      throw new Error("showModal on a dialog that is already open");
    }
    this.setAttribute("open", "");
  };
  HTMLDialogElement.prototype.show = function show(
    this: HTMLDialogElement,
  ): void {
    this.setAttribute("open", "");
  };
  HTMLDialogElement.prototype.close = function close(
    this: HTMLDialogElement,
  ): void {
    this.removeAttribute("open");
  };
}

beforeEach(() => {
  localStorage.setItem(
    "pawl.passkey-offer",
    String(Date.now() + 30 * 24 * 60 * 60 * 1000),
  );
});

afterEach(() => {
  cleanup();
});

if (typeof Element.prototype.animate !== "function") {
  Element.prototype.animate = function animate(): Animation {
    const listeners: (() => void)[] = [];
    return {
      id: "",
      playState: "running",
      finished: new Promise<Animation>(() => undefined),
      commitStyles: () => undefined,
      cancel: () => undefined,
      finish: () => {
        for (const listener of listeners) listener();
      },
      addEventListener: (type: string, listener: () => void) => {
        if (type === "finish") listeners.push(listener);
      },
    } as unknown as Animation;
  };
}

if (typeof document.elementsFromPoint !== "function") {
  document.elementsFromPoint = () => [];
}

if (typeof Element.prototype.scrollIntoView !== "function") {
  Element.prototype.scrollIntoView = () => undefined;
}
