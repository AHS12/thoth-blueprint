import { i18n } from "@/i18n";
import { toast } from "sonner";

export const showSuccess = (message: string) => {
  toast.success(message);
};

export const showInfo = (message: string) => {
  toast.info(message);
};

export const showError = (message: string) => {
  toast.error(message);
};

export const showLoading = (message: string) => {
  return toast.loading(message);
};

export const dismissToast = (toastId: string) => {
  toast.dismiss(toastId);
};

/**
 * A success toast with an Undo button. `undo` is passed in (usually the
 * store's history undo) so this module stays free of store imports.
 */
export const showUndoable = (message: string, undo: () => void) => {
  toast.success(message, { action: { label: i18n.t("common:actions.undo"), onClick: undo }, duration: 6000 });
};

/** A neutral toast with one action button, for one-time offers ("Take the tour"). */
export const showAction = (message: string, actionLabel: string, onAction: () => void, duration = 10000) => {
  toast(message, { action: { label: actionLabel, onClick: onAction }, duration });
};
