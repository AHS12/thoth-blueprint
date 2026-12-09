import FirestoreLogomark from "./Firestore-Icon.svg";

interface FirestoreLogomarkIconProps {
  className?: string;
}

/** The Cloud Firestore product icon, for compact places where the name is already written. */
export function FirestoreLogomarkIcon({ className = "h-6 w-auto" }: FirestoreLogomarkIconProps) {
  return <img src={FirestoreLogomark} alt="Cloud Firestore" className={className} />;
}
