import FirestoreLogo from "./Firestore-Icon.svg";

interface FirestoreIconProps {
  className?: string;
}

/** The Cloud Firestore product icon, for the database selection cards. */
export function FirestoreIcon({ className = "h-6 w-auto" }: FirestoreIconProps) {
  return <img src={FirestoreLogo} alt="Cloud Firestore" className={className} />;
}
