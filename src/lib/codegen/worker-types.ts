import { type Diagram } from "@/lib/types";
import { type CodegenResult } from "./core/run";
import { type CodegenRunOptions } from "./core/target";

export interface CodegenWorkerRequest {
  id: number;
  targetId: string;
  diagram: Diagram;
  options: CodegenRunOptions;
}

export type CodegenWorkerResponse =
  | { id: number; type: "progress"; stage: string; done?: number | undefined; total?: number | undefined }
  | { id: number; type: "done"; result: CodegenResult }
  | { id: number; type: "error"; message: string };
