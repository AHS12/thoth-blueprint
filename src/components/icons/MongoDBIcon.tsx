interface MongoDBIconProps {
  className?: string;
}

import MongoDBLogo from "./mongodb.svg";

export function MongoDBIcon({ className = "h-6 w-auto" }: MongoDBIconProps) {
  return <img src={MongoDBLogo} alt="MongoDB" className={className} />;
}
