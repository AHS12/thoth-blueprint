import { adonisTarget } from "./adonis/generator";
import { type CodegenTarget } from "./core/target";
import { djangoTarget } from "./django/generator";
import { mongooseTarget } from "./document/mongoose";
import { prismaTarget } from "./document/prisma";
import { laravelMongoTarget } from "./document/laravelMongo";
import { doctrineOdmTarget } from "./document/doctrineOdm";
import { mikroOrmMongoTarget } from "./document/mikroormMongo";
import { goMongoTarget } from "./document/goMongo";
import { firebaseTsTarget } from "./document/firebaseTs";
import { flutterTarget } from "./document/flutter";
import { kotlinTarget, pythonTarget, swiftTarget } from "./document/firestoreNative";
import { doctrineTarget } from "./doctrine/generator";
import { drizzleTarget } from "./drizzle/generator";
import { goravelTarget } from "./goravel/generator";
import { gormTarget } from "./gorm/generator";
import { laravelTarget } from "./laravel/generator";
import { laravelGoTarget } from "./laravel-go/generator";
import { laravelRustTarget } from "./laravel-rust/generator";
import { mikroOrmTarget } from "./mikroorm/generator";
import { typeormTarget } from "./typeorm/generator";

/** Every framework the Code Generation dialog offers, in display order within each language. */
export const CODEGEN_TARGETS: CodegenTarget[] = [
  laravelTarget,
  doctrineTarget,
  typeormTarget,
  drizzleTarget,
  mikroOrmTarget,
  adonisTarget,
  djangoTarget,
  gormTarget,
  goravelTarget,
  laravelGoTarget,
  laravelRustTarget,
  // Document databases (MongoDB, Firestore)
  mongooseTarget,
  prismaTarget,
  laravelMongoTarget,
  doctrineOdmTarget,
  mikroOrmMongoTarget,
  goMongoTarget,
  firebaseTsTarget,
  flutterTarget,
  kotlinTarget,
  swiftTarget,
  pythonTarget,
];

export function getCodegenTarget(id: string): CodegenTarget | undefined {
  return CODEGEN_TARGETS.find((t) => t.id === id);
}
