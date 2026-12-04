import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";

interface WindowedListOptions {
  count: number;
  /** Stable key of the item at `index`; row elements must carry it as `data-row-key`. */
  keyAt: (index: number) => string;
  /** Starting guess for a row's height; replaced by real measurements as rows render. */
  estimateSize: number;
  /** Vertical gap between rows, in px. */
  gap?: number;
  /** Extra rows rendered above and below the visible area. */
  overscan?: number;
  /**
   * For accordion-style lists where at most one row is expanded: the key of
   * that row, or null when none is. Every other row is then treated as
   * collapsed, whatever height it last measured — a row that scrolled out of
   * the window while (or before) it closed would otherwise keep its expanded
   * height forever and push everything below it out of place.
   */
  expandedKey?: string | null;
}

interface WindowedList {
  /** Attach to the element that directly contains the rows. */
  containerRef: (element: HTMLElement | null) => void;
  start: number;
  /** Exclusive. */
  end: number;
  /** Spacers standing in for the rows that are not rendered. */
  paddingTop: number;
  paddingBottom: number;
  scrollToIndex: (index: number) => void;
}

/**
 * Renders only the rows near the visible part of a long list.
 *
 * Rows stay in normal document flow between two spacers (rather than being
 * absolutely positioned) so drag-and-drop transforms and accordion animations
 * keep working. Row heights are measured, so rows may differ in height.
 * The scroll container is the nearest scrollable ancestor (a Radix ScrollArea
 * viewport or any `overflow: auto` element).
 */
export function useWindowedList({ count, keyAt, estimateSize, gap = 0, overscan = 8, expandedKey }: WindowedListOptions): WindowedList {
  const [container, setContainer] = useState<HTMLElement | null>(null);
  const [scroller, setScroller] = useState<HTMLElement | null>(null);
  const [scrollTop, setScrollTop] = useState(0);
  const [viewportHeight, setViewportHeight] = useState(0);
  const [, setMeasureVersion] = useState(0);
  const heights = useRef(new Map<string, number>());
  const estimate = useRef(estimateSize);

  const containerRef = useCallback((element: HTMLElement | null) => {
    setContainer(element);
    if (!element) {
      setScroller(null);
      return;
    }
    let candidate: HTMLElement | null = element.closest<HTMLElement>("[data-radix-scroll-area-viewport]");
    for (let el = element.parentElement; !candidate && el; el = el.parentElement) {
      const overflow = getComputedStyle(el).overflowY;
      if (overflow === "auto" || overflow === "scroll") candidate = el;
    }
    setScroller(candidate);
  }, []);

  useEffect(() => {
    if (!scroller) return;
    let frame = 0;
    const read = () => {
      frame = 0;
      setScrollTop(scroller.scrollTop);
      setViewportHeight(scroller.clientHeight);
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(read);
    };
    read();
    scroller.addEventListener("scroll", schedule, { passive: true });
    const observer = new ResizeObserver(schedule);
    observer.observe(scroller);
    return () => {
      cancelAnimationFrame(frame);
      scroller.removeEventListener("scroll", schedule);
      observer.disconnect();
    };
  }, [scroller]);

  const measure = useCallback(() => {
    if (!container) return;
    let changed = false;
    let smallest = Infinity;
    for (const row of container.querySelectorAll<HTMLElement>(":scope > [data-row-key]")) {
      const key = row.dataset["rowKey"];
      const height = row.offsetHeight;
      if (!key || height === 0) continue;
      if (height < smallest) smallest = height;
      if (heights.current.get(key) !== height) {
        heights.current.set(key, height);
        changed = true;
      }
    }
    // Unmeasured rows are assumed to look like the shortest row seen (a collapsed one).
    if (smallest !== Infinity && smallest !== estimate.current) {
      estimate.current = smallest;
      changed = true;
    }
    if (changed) setMeasureVersion((v) => v + 1);
  }, [container]);

  // Measure after every render, and whenever a row resizes on its own (accordion animation).
  useLayoutEffect(measure);
  useEffect(() => {
    if (!container) return;
    const observer = new ResizeObserver(measure);
    observer.observe(container);
    return () => observer.disconnect();
  }, [container, measure]);

  const expanded = useRef(expandedKey);
  expanded.current = expandedKey;
  const heightOf = useCallback((key: string) => {
    const measured = heights.current.get(key) ?? estimate.current;
    return expanded.current !== undefined && key !== expanded.current ? Math.min(measured, estimate.current) : measured;
  }, []);
  const heightAt = (index: number) => heightOf(keyAt(index));

  // Position of the rows relative to the scroller, so content above the list is accounted for.
  const listOffset = container && scroller ? container.getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop : 0;
  const viewTop = scrollTop - listOffset;
  const viewBottom = viewTop + viewportHeight;

  let start = 0;
  let end = 0;
  let paddingTop = 0;
  let total = 0;
  let foundStart = false;
  let foundEnd = false;
  let offsetAtEnd = 0;
  for (let i = 0; i < count; i++) {
    const height = heightAt(i);
    if (!foundStart && total + height >= viewTop) {
      start = i;
      paddingTop = total;
      foundStart = true;
    }
    if (foundStart && !foundEnd && total > viewBottom) {
      end = i;
      foundEnd = true;
    }
    total += height + gap;
  }
  if (!foundStart) start = Math.max(0, count - 1);
  if (!foundEnd) end = count;

  // Widen by the overscan and recompute the spacers for the widened window.
  const windowStart = Math.max(0, start - overscan);
  const windowEnd = Math.min(count, end + overscan);
  for (let i = windowStart; i < start; i++) paddingTop -= heightAt(i) + gap;
  for (let i = 0, y = 0; i < count; i++) {
    y += heightAt(i) + gap;
    if (i === windowEnd - 1) {
      offsetAtEnd = y;
      break;
    }
  }
  const totalHeight = Math.max(0, total - gap);
  const paddingBottom = windowEnd >= count ? 0 : Math.max(0, totalHeight - offsetAtEnd);

  const scrollToIndex = useCallback(
    (index: number) => {
      if (!scroller || index < 0 || index >= count) return;
      let top = 0;
      for (let i = 0; i < index; i++) top += heightOf(keyAt(i)) + gap;
      const height = heightOf(keyAt(index));
      const from = scroller.scrollTop - listOffset;
      // Already fully in view: leave the scroll position alone.
      if (top >= from && top + height <= from + scroller.clientHeight) return;
      scroller.scrollTo({ top: top + listOffset, behavior: "auto" });
    },
    [scroller, count, keyAt, gap, listOffset, heightOf],
  );

  return {
    containerRef,
    start: windowStart,
    end: Math.max(windowStart, windowEnd),
    paddingTop: Math.max(0, paddingTop),
    paddingBottom,
    scrollToIndex,
  };
}
