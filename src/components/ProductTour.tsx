import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

export interface ProductTourStep {
    id: string;
    title: string;
    description: string;
    target: string;
    placement?: "top" | "right" | "bottom" | "left";
}

interface ProductTourProps {
    isOpen: boolean;
    onOpenChange: (open: boolean) => void;
    steps: ProductTourStep[];
    onComplete?: () => void;
    onSkip?: () => void;
}

type Rect = { top: number; left: number; width: number; height: number };
type Size = { width: number; height: number };
type Position = { top: number; left: number };

const EMPTY_RECT: Rect = { top: 0, left: 0, width: 0, height: 0 };
const VIEWPORT_PADDING = 12;
const TOOLTIP_GAP = 14;

function clamp(value: number, min: number, max: number) {
    if (max < min) return min;
    return Math.min(Math.max(value, min), max);
}

function fitsInViewport(position: Position, size: Size, viewport: Size) {
    return (
        position.left >= VIEWPORT_PADDING &&
        position.top >= VIEWPORT_PADDING &&
        position.left + size.width <= viewport.width - VIEWPORT_PADDING &&
        position.top + size.height <= viewport.height - VIEWPORT_PADDING
    );
}

function placementOrder(preferred: ProductTourStep["placement"]) {
    switch (preferred) {
        case "top":
            return ["top", "bottom", "right", "left"] as const;
        case "left":
            return ["left", "right", "bottom", "top"] as const;
        case "right":
            return ["right", "left", "bottom", "top"] as const;
        default:
            return ["bottom", "top", "right", "left"] as const;
    }
}

function positionForPlacement(targetRect: Rect, tooltipSize: Size, placement: ProductTourStep["placement"]): Position {
    switch (placement) {
        case "top":
            return {
                top: targetRect.top - tooltipSize.height - TOOLTIP_GAP,
                left: targetRect.left + targetRect.width / 2 - tooltipSize.width / 2,
            };
        case "left":
            return {
                top: targetRect.top + targetRect.height / 2 - tooltipSize.height / 2,
                left: targetRect.left - tooltipSize.width - TOOLTIP_GAP,
            };
        case "right":
            return {
                top: targetRect.top + targetRect.height / 2 - tooltipSize.height / 2,
                left: targetRect.left + targetRect.width + TOOLTIP_GAP,
            };
        default:
            return {
                top: targetRect.top + targetRect.height + TOOLTIP_GAP,
                left: targetRect.left + targetRect.width / 2 - tooltipSize.width / 2,
            };
    }
}

function getDesktopTooltipPosition(targetRect: Rect, tooltipSize: Size, viewport: Size, preferred?: ProductTourStep["placement"]): Position {
    const orderedPlacements = placementOrder(preferred);

    for (const placement of orderedPlacements) {
        const candidate = positionForPlacement(targetRect, tooltipSize, placement);
        if (fitsInViewport(candidate, tooltipSize, viewport)) {
            return candidate;
        }
    }

    const fallback = positionForPlacement(targetRect, tooltipSize, preferred ?? "bottom");
    return {
        top: clamp(fallback.top, VIEWPORT_PADDING, viewport.height - tooltipSize.height - VIEWPORT_PADDING),
        left: clamp(fallback.left, VIEWPORT_PADDING, viewport.width - tooltipSize.width - VIEWPORT_PADDING),
    };
}

/** The first element matching the step's selector that is actually on screen (a selector may list fallbacks). */
function findVisibleTarget(selector: string): HTMLElement | null {
    for (const el of Array.from(document.querySelectorAll(selector))) {
        if (!(el instanceof HTMLElement)) continue;
        const rect = el.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0) return el;
    }
    return null;
}

export function ProductTour({
    isOpen,
    onOpenChange,
    steps,
    onComplete,
    onSkip,
}: ProductTourProps) {
    const { t } = useTranslation(["help", "common"]);
    const [currentIndex, setCurrentIndex] = useState(0);
    const [targetRect, setTargetRect] = useState<Rect>(EMPTY_RECT);
    const [viewportSize, setViewportSize] = useState<Size>({ width: 0, height: 0 });
    const [tooltipPosition, setTooltipPosition] = useState<Position | null>(null);
    const tooltipRef = useRef<HTMLDivElement | null>(null);

    // Steps whose target isn't on screen right now (a closed sidebar, a hidden menu on a phone)
    // are left out, so the tour never points at nothing.
    const [activeSteps, setActiveSteps] = useState<ProductTourStep[]>([]);
    const currentStep = useMemo(() => activeSteps[currentIndex], [activeSteps, currentIndex]);

    useEffect(() => {
        if (!isOpen) return;
        setCurrentIndex(0);
        const visible = steps.filter((step) => findVisibleTarget(step.target) !== null);
        if (visible.length === 0) {
            onOpenChange(false);
            return;
        }
        setActiveSteps(visible);
    }, [isOpen, steps, onOpenChange]);

    useEffect(() => {
        if (!isOpen) return;

        const handleResize = () => {
            setViewportSize({ width: window.innerWidth, height: window.innerHeight });
        };

        handleResize();
        window.addEventListener("resize", handleResize);
        return () => window.removeEventListener("resize", handleResize);
    }, [isOpen]);

    useEffect(() => {
        if (!isOpen || !currentStep) return;

        const updateRect = () => {
            const targetEl = findVisibleTarget(currentStep.target);
            if (!targetEl) {
                setTargetRect(EMPTY_RECT);
                return;
            }

            targetEl.scrollIntoView({ behavior: viewportSize.width <= 1024 ? "auto" : "smooth", block: "center", inline: "nearest" });
            const rect = targetEl.getBoundingClientRect();
            setTargetRect({
                top: rect.top,
                left: rect.left,
                width: rect.width,
                height: rect.height,
            });
        };

        updateRect();
        window.addEventListener("resize", updateRect);
        window.addEventListener("scroll", updateRect, true);

        return () => {
            window.removeEventListener("resize", updateRect);
            window.removeEventListener("scroll", updateRect, true);
        };
    }, [isOpen, currentStep, viewportSize.width]);

    const isCompactLayout = viewportSize.width > 0 && viewportSize.width <= 1024;

    useLayoutEffect(() => {
        if (!isOpen || isCompactLayout) {
            setTooltipPosition(null);
            return;
        }

        const tooltipEl = tooltipRef.current;
        if (!tooltipEl) return;

        const tooltipRect = tooltipEl.getBoundingClientRect();
        const tooltipSize: Size = { width: tooltipRect.width, height: tooltipRect.height };
        const viewport: Size = {
            width: viewportSize.width || window.innerWidth,
            height: viewportSize.height || window.innerHeight,
        };

        const hasTarget = targetRect.width > 0 && targetRect.height > 0;

        if (!hasTarget) {
            setTooltipPosition({
                top: clamp(viewport.height / 2 - tooltipSize.height / 2, VIEWPORT_PADDING, viewport.height - tooltipSize.height - VIEWPORT_PADDING),
                left: clamp(viewport.width / 2 - tooltipSize.width / 2, VIEWPORT_PADDING, viewport.width - tooltipSize.width - VIEWPORT_PADDING),
            });
            return;
        }

        setTooltipPosition(getDesktopTooltipPosition(targetRect, tooltipSize, viewport, currentStep?.placement));
    }, [isOpen, isCompactLayout, targetRect, viewportSize, currentStep]);

    const nextButtonRef = useRef<HTMLButtonElement | null>(null);
    // Keyboard: Escape skips, arrows move between steps; focus stays on the primary button.
    useEffect(() => {
        if (!isOpen) return;
        nextButtonRef.current?.focus();
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.key === "Escape") {
                event.preventDefault();
                onSkip?.();
                onOpenChange(false);
            } else if (event.key === "ArrowRight") {
                event.preventDefault();
                nextButtonRef.current?.click();
            } else if (event.key === "ArrowLeft") {
                event.preventDefault();
                setCurrentIndex((prev) => Math.max(0, prev - 1));
            } else if (event.key === "Tab") {
                // Keep focus inside the tour card.
                const card = tooltipRef.current;
                const focusable = card ? Array.from(card.querySelectorAll<HTMLElement>("button:not([disabled])")) : [];
                const first = focusable[0];
                const last = focusable[focusable.length - 1];
                if (!first || !last) return;
                if (event.shiftKey && document.activeElement === first) {
                    event.preventDefault();
                    last.focus();
                } else if (!event.shiftKey && document.activeElement === last) {
                    event.preventDefault();
                    first.focus();
                }
            }
        };
        window.addEventListener("keydown", onKeyDown, true);
        return () => window.removeEventListener("keydown", onKeyDown, true);
    }, [isOpen, currentIndex, onOpenChange, onSkip]);

    if (!isOpen || !currentStep) return null;

    const isLastStep = currentIndex === activeSteps.length - 1;
    // On the bottom-sheet layout, move the card to the top when the target sits low on the screen,
    // so the card never covers what it describes.
    const targetCenterY = targetRect.top + targetRect.height / 2;
    const compactAtTop = isCompactLayout && targetRect.height > 0 && targetRect.height < viewportSize.height * 0.6
        && targetCenterY > viewportSize.height / 2;
    const showHighlight = targetRect.width > 0 && targetRect.height > 0;

    const closeTour = () => {
        onOpenChange(false);
    };

    const skipTour = () => {
        onSkip?.();
        closeTour();
    };

    const goNext = () => {
        if (isLastStep) {
            onComplete?.();
            closeTour();
            return;
        }
        setCurrentIndex((prev) => prev + 1);
    };

    return (
        <div className="fixed inset-0 z-[1200]" role="dialog" aria-modal="true" aria-labelledby="product-tour-title" aria-describedby="product-tour-body">
            <div className="absolute inset-0 bg-black/55" />

            {showHighlight && (
                <div
                    className="absolute rounded-xl ring-2 ring-primary/90 shadow-[0_0_0_9999px_rgba(0,0,0,0.45)] transition-all"
                    style={{
                        top: targetRect.top - 6,
                        left: targetRect.left - 6,
                        width: targetRect.width + 12,
                        height: targetRect.height + 12,
                    }}
                />
            )}

            <div
                className={cn(
                    "rounded-lg border bg-background p-4 shadow-xl",
                    isCompactLayout
                        ? cn(
                            "fixed left-3 right-3 z-[1201] max-h-[60vh] overflow-y-auto",
                            compactAtTop
                                ? "top-[max(0.75rem,env(safe-area-inset-top))]"
                                : "bottom-3 pb-[max(1rem,env(safe-area-inset-bottom))]",
                        )
                        : "absolute z-[1201] w-[min(92vw,24rem)]"
                )}
                style={!isCompactLayout && tooltipPosition ? { top: tooltipPosition.top, left: tooltipPosition.left } : undefined}
                ref={tooltipRef}
            >
                <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-medium text-muted-foreground">
                        {t("tour.step", { current: currentIndex + 1, total: activeSteps.length })}
                    </p>
                    <div className="flex items-center gap-1" aria-hidden="true">
                        {activeSteps.map((step, index) => (
                            <span
                                key={step.id}
                                className={cn(
                                    "h-1.5 rounded-full transition-all",
                                    index === currentIndex ? "w-4 bg-primary" : "w-1.5 bg-muted-foreground/30",
                                )}
                            />
                        ))}
                    </div>
                </div>
                <h3 id="product-tour-title" className="mt-1 text-base font-semibold">{currentStep.title}</h3>
                <p id="product-tour-body" className="mt-2 text-sm text-muted-foreground">{currentStep.description}</p>

                <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
                    <Button variant="ghost" size="sm" onClick={skipTour} title="Esc">
                        {t("common:actions.skip")}
                    </Button>
                    <div className="flex items-center gap-2">
                        <Button
                            variant="outline"
                            size="sm"
                            onClick={() => setCurrentIndex((prev) => Math.max(0, prev - 1))}
                            disabled={currentIndex === 0}
                        >
                            {t("common:actions.back")}
                        </Button>
                        <Button size="sm" onClick={goNext} ref={nextButtonRef}>
                            {isLastStep ? t("tour.finish") : t("common:actions.next")}
                        </Button>
                    </div>
                </div>
            </div>
        </div>
    );
}
