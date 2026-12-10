import { Button } from "@/components/ui/button";
import { useUiStore } from "@/store/uiStore";
import { Import, PlusCircle, Sparkles } from "lucide-react";
import { Features } from "../Features";

interface WelcomePanelProps {
  onCreate: () => void;
  onImport: () => void;
  onStartTour: () => void;
}

/**
 * The gallery for someone with no diagrams: what the app is, and the three ways to start, with an
 * example first because it shows the most for one click.
 */
export function WelcomePanel({ onCreate, onImport, onStartTour }: WelcomePanelProps) {
  const openExamples = () => useUiStore.getState().setExamplesOpen(true);

  return (
    <section className="rounded-xl border bg-card/40 p-5 md:p-8" aria-labelledby="welcome-title">
      <div className="flex flex-col items-start gap-4 md:flex-row md:items-center">
        <img src="/ThothBlueprint-icon.svg" alt="" className="h-12 w-12 shrink-0 md:h-14 md:w-14" />
        <div className="min-w-0">
          <h1 id="welcome-title" className="text-2xl font-bold tracking-tight md:text-3xl">
            Design your database, visually
          </h1>
          <p className="mt-2 max-w-3xl text-sm leading-relaxed text-muted-foreground md:text-base">
            Draw as many schemas as you like, or import the one you already have. Export SQL and DBML, generate
            models and migrations for your framework, and keep everything on your device.
          </p>
        </div>
      </div>

      <div className="mt-6 flex flex-col gap-2 sm:flex-row sm:flex-wrap">
        <Button size="lg" onClick={openExamples} data-tour="gallery-examples">
          <Sparkles className="mr-2 h-4 w-4" /> Try an example
        </Button>
        <Button size="lg" variant="outline" onClick={onCreate} data-tour="gallery-create">
          <PlusCircle className="mr-2 h-4 w-4" /> Create a diagram
        </Button>
        <Button size="lg" variant="outline" onClick={onImport} data-tour="gallery-import">
          <Import className="mr-2 h-4 w-4" /> Import a schema
        </Button>
      </div>

      <div className="mt-6">
        <Features />
      </div>

      <p className="mt-4 text-sm text-muted-foreground">
        New here?{" "}
        <button type="button" className="font-medium text-foreground underline underline-offset-4 hover:text-primary" onClick={onStartTour}>
          Take a quick tour
        </button>{" "}
        of where things are.
      </p>
    </section>
  );
}
