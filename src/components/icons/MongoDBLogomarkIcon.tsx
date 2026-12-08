interface MongoDBLogomarkIconProps {
  className?: string;
}

import MongoDBLogomark from "./MongoDB-Logomark.svg";

/** The MongoDB leaf alone, for compact places where "MongoDB" is already written next to it. */
export function MongoDBLogomarkIcon({ className = "h-6 w-auto" }: MongoDBLogomarkIconProps) {
  return <img src={MongoDBLogomark} alt="MongoDB" className={className} />;
}
