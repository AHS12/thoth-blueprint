import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Github, Globe } from "lucide-react";
import { REPOSITORY_URL, WEBSITE_URL } from "@/lib/reportIssue";
import { Trans, useTranslation } from "react-i18next";

const appVersion =
  typeof __APP_VERSION__ !== "undefined" ? __APP_VERSION__ : "0.0.0";

const gitHash =
  typeof __GIT_HASH__ !== "undefined" ? __GIT_HASH__ : "";

const displayVersion =
  gitHash && gitHash !== "N/A"
    ? `${appVersion} (${gitHash})`
    : appVersion;

interface AboutDialogProps {
  isOpen: boolean;
  onOpenChange: (isOpen: boolean) => void;
}

export function AboutDialog({
  isOpen,
  onOpenChange,
}: AboutDialogProps) {
  const { t } = useTranslation("settings");
  return (
    <Dialog open={isOpen} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader className="items-center text-center">
          <img
            src="/ThothBlueprint-icon.svg"
            alt={t("about.logoAlt")}
            className="h-16 w-16 mb-2"
          />

          <DialogTitle className="text-2xl">
            Thoth Blueprint
          </DialogTitle>

          <DialogDescription asChild>
            <div className="space-y-3 pt-2 text-center text-sm leading-relaxed text-muted-foreground">
              <p>
                <span className="font-semibold text-foreground">
                  {t("about.tagline")}
                </span>
                <br />
                <Trans
                  ns="settings"
                  i18nKey="about.intro"
                  components={{ hl: <span className="font-medium text-foreground" /> }}
                />
              </p>

              <p>{t("about.export")}</p>

              <p>{t("about.ai")}</p>

              <p className="font-medium text-foreground">
                {t("about.promise")}
              </p>
            </div>
          </DialogDescription>
        </DialogHeader>

        <div className="py-4 text-center text-sm text-muted-foreground">
          <p>{t("about.version", { version: displayVersion })}</p>
          <p>
            <Trans
              ns="settings"
              i18nKey="about.credits"
              components={{
                // Not named "link": that is an HTML element with no content, so the text inside it would be dropped.
                site: (
                  <a
                    href="https://www.ahs12.xyz"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="font-medium text-foreground underline underline-offset-4 hover:text-primary"
                  />
                ),
              }}
            />
          </p>
        </div>

        <div className="flex flex-wrap justify-center gap-2">
          <a href={WEBSITE_URL} target="_blank" rel="noopener noreferrer">
            <Button variant="outline">
              <Globe className="me-2 h-4 w-4" />
              {t("about.website")}
            </Button>
          </a>
          <a
            href={REPOSITORY_URL}
            target="_blank"
            rel="noopener noreferrer"
          >
            <Button variant="outline">
              <Github className="me-2 h-4 w-4" />
              {t("about.github")}
            </Button>
          </a>
        </div>
      </DialogContent>
    </Dialog>
  );
}