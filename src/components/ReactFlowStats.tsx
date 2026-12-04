import { useEffect, useRef, type RefObject } from "react";

interface ReactFlowStatsProps {
  /** Element that contains the React Flow canvas. */
  containerRef: RefObject<HTMLElement>;
  totalNodes: number;
}

const UPDATE_INTERVAL_MS = 500;

/**
 * The "Show Renderer Stats" readout for the React Flow canvas, in the same
 * place and format as the GPU canvas's: rendered / total nodes, how much the
 * canvas is drawing, and frame time.
 *
 * React Flow draws with DOM elements, so the middle figure is an element
 * count (the GPU canvas reports quads), and the frame time is the average
 * time between browser frames.
 */
export function ReactFlowStats({ containerRef, totalNodes }: ReactFlowStatsProps) {
  const textRef = useRef<HTMLSpanElement | null>(null);
  const totalRef = useRef(totalNodes);
  totalRef.current = totalNodes;

  useEffect(() => {
    let frame = 0;
    let frames = 0;
    let windowStart = performance.now();

    const tick = (now: number) => {
      frames++;
      const elapsed = now - windowStart;
      if (elapsed >= UPDATE_INTERVAL_MS) {
        const container = containerRef.current;
        if (container && textRef.current) {
          const rendered = container.querySelectorAll(".react-flow__node").length;
          const elements = container.getElementsByTagName("*").length;
          textRef.current.textContent =
            `${rendered.toLocaleString()} / ${totalRef.current.toLocaleString()} nodes · ` +
            `${elements.toLocaleString()} elements · ${(elapsed / frames).toFixed(1)} ms`;
        }
        frames = 0;
        windowStart = now;
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [containerRef]);

  return (
    <div className="absolute left-14 bottom-3 z-[5] pointer-events-none rounded-md border bg-background/90 px-2 py-1 text-[11px] text-muted-foreground shadow-sm">
      <span ref={textRef} />
    </div>
  );
}
