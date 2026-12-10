import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { type AppNode, type AppZoneNode } from "@/lib/types";
import { isNodeInsideZone } from "@/lib/utils";
import { AlertTriangle } from "lucide-react";
import { useMemo } from "react";
import { Trans, useTranslation } from "react-i18next";

const BULLET = "• ";

interface ReorganizeWarningDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onConfirm: () => void;
  onCancel: () => void;
  zones: AppZoneNode[];
  nodes: AppNode[];
}

export function ReorganizeWarningDialog({
  open,
  onOpenChange,
  onConfirm,
  onCancel,
  zones,
  nodes,
}: ReorganizeWarningDialogProps) {
  const { t } = useTranslation(["io", "common"]);
  const handleConfirm = () => {
    onConfirm();
    onOpenChange(false);
  };

  // Calculate table counts and locked zones
  const { tablesInZones: tablesInZonesCount, tablesOutsideZones: tablesOutsideZonesCount, lockedZonesCount } = useMemo(() => {
    let inZones = 0;
    let outsideZones = 0;
    let lockedZones = 0;

    nodes.forEach(node => {
      let foundInZone = false;
      for (const zone of zones) {
        if (isNodeInsideZone(node, zone)) {
          foundInZone = true;
          break;
        }
      }
      if (foundInZone) {
        inZones++;
      } else {
        outsideZones++;
      }
    });

    // Count locked zones
    lockedZones = zones.filter(zone => zone.data?.isLocked).length;

    return { tablesInZones: inZones, tablesOutsideZones: outsideZones, lockedZonesCount: lockedZones };
  }, [zones, nodes]);

  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle className="flex items-center gap-2">
            <AlertTriangle className="h-5 w-5 text-warning" />
            {t("reorganize.title")}
          </AlertDialogTitle>
          <AlertDialogDescription className="space-y-3">
            <div className="bg-warning/10 border border-warning/30 rounded-lg p-3">
              <p className="font-medium text-foreground mb-2">
                {t("reorganize.intro")}
              </p>
              
              <ul className="text-sm text-muted-foreground space-y-1">
                {zones.length > 0 && (
                  <>
                    <li>{BULLET}{t("reorganize.inZones", { tables: t("counts.table", { count: tablesInZonesCount }), zones: t("counts.zone", { count: zones.length }) })}</li>
                    {lockedZonesCount > 0 && (
                      <li>{BULLET}{t("reorganize.lockedZones", { count: lockedZonesCount })}</li>
                    )}
                  </>
                )}
                {tablesOutsideZonesCount > 0 && (
                  <li>{BULLET}{t("reorganize.outsideZones", { count: tablesOutsideZonesCount })}</li>
                )}
                {zones.length === 0 && (
                  <li>{BULLET}{t("reorganize.allTables", { count: tablesOutsideZonesCount })}</li>
                )}
                <li>{BULLET}{t("reorganize.noAutoMove")}</li>
              </ul>
            </div>
            
            <div className="bg-info/10 border border-info/30 rounded-lg p-3">
              <p className="text-sm text-foreground">
                {lockedZonesCount > 0 ? (
                  <Trans t={t} i18nKey="reorganize.noteLocked" count={lockedZonesCount} components={{ strong: <strong /> }} />
                ) : (
                  <Trans t={t} i18nKey="reorganize.note" components={{ strong: <strong /> }} />
                )}
              </p>
            </div>
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel onClick={onCancel}>{t("common:actions.cancel")}</AlertDialogCancel>
          <AlertDialogAction onClick={handleConfirm}>
            {t("reorganize.confirm")}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}