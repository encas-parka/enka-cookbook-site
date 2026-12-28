import type { Attachment } from "svelte/attachments";

/**
 * Roving tabindex pour un groupe d'items marqués `data-roving-item`
 * (`role="toolbar"` ou `role="group"`) : un seul arrêt Tab pour tout le
 * groupe, puis `ArrowLeft`/`ArrowRight`/`Home`/`End` pour circuler entre les
 * items. Le focus suit le clic et les ajouts/retraits d'items.
 */
export function rovingTabindex(): Attachment {
  return (node) => {
    const container = node as HTMLElement;
    let activeIndex = 0;

    function items(): HTMLElement[] {
      return Array.from(
        container.querySelectorAll<HTMLElement>(
          "[data-roving-item]:not([disabled])",
        ),
      );
    }

    function sync(): void {
      const list = items();
      if (list.length === 0) return;
      if (activeIndex >= list.length) activeIndex = 0;
      list.forEach((item, index) => {
        item.setAttribute("tabindex", index === activeIndex ? "0" : "-1");
      });
    }

    function focusAt(index: number): void {
      const list = items();
      if (list.length === 0) return;
      activeIndex = (index + list.length) % list.length;
      sync();
      list[activeIndex]?.focus();
    }

    function onKeydown(event: KeyboardEvent): void {
      if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) {
        return;
      }
      if (!(
        event.target instanceof HTMLElement &&
        event.target.closest("[data-roving-item]")
      )) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      const list = items();
      const current = list.indexOf(event.target);
      const index =
        event.key === "Home"
          ? 0
          : event.key === "End"
            ? list.length - 1
            : event.key === "ArrowRight"
              ? current + 1
              : current - 1;
      focusAt(index);
    }

    function onFocusin(event: FocusEvent): void {
      if (!(
        event.target instanceof HTMLElement &&
        event.target.hasAttribute("data-roving-item")
      )) {
        return;
      }
      const list = items();
      const index = list.indexOf(event.target);
      if (index >= 0 && index !== activeIndex) {
        activeIndex = index;
        sync();
      }
    }

    const observer = new MutationObserver(sync);
    observer.observe(container, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["disabled"],
    });

    sync();
    container.addEventListener("keydown", onKeydown);
    container.addEventListener("focusin", onFocusin);

    return () => {
      observer.disconnect();
      container.removeEventListener("keydown", onKeydown);
      container.removeEventListener("focusin", onFocusin);
    };
  };
}
