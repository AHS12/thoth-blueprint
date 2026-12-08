import FirestoreLogo from "./Firestore-Logo.svg";
import FirestoreLogoInverted from "./Firestore-Logo-Inverted.svg";

interface FirestoreIconProps {
  className?: string;
}

/**
 * The Cloud Firestore product lockup from Firebase's brand assets. The lockup's
 * wordmark is dark, so the inverted (white) version is shown in dark mode.
 */
export function FirestoreIcon({ className = "h-6 w-auto" }: FirestoreIconProps) {
  return (
    <>
      <img src={FirestoreLogo} alt="Cloud Firestore" className={`${className} dark:hidden`} />
      <img src={FirestoreLogoInverted} alt="Cloud Firestore" className={`${className} hidden dark:block`} />
    </>
  );
}
