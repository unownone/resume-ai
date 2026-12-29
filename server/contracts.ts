/**
 * The subset of the D1 interface used by the HTTP and MCP layers. The local
 * SQLite adapter implements the same promise-based contract for Node tests.
 */
export type SqlValue = string | number | bigint | null | Uint8Array;
export type SqlRow = Record<string, unknown>;

export interface ResumeStatement {
  bind(...values: SqlValue[]): ResumeStatement;
  first<T = SqlRow>(): Promise<T | null>;
  all<T = SqlRow>(): Promise<{ results: T[] }>;
  run(): Promise<{ meta: { changes: number | bigint }; success: boolean }>;
}

export interface ResumeDatabase {
  prepare(sql: string): ResumeStatement;
}
export interface WorkerDatabase extends ResumeDatabase {
  batch(statements: ResumeStatement[]): Promise<unknown>;
}
export interface WorkerEnvironment<Database extends ResumeDatabase = ResumeDatabase> {
  DB: Database;
  ASSETS?: { fetch(request: Request): Promise<Response> };
  FIREBASE_PROJECT?: string;
  TYPESAFE_API_KEY?: string;
  HOSTED_REVIEW_ENABLED?: string;
  REVIEW_CALIBRATION_RUN_ID?: string;
  REVIEW_CALIBRATION_BINDING_ID?: string;
  REVIEW_MAINTENANCE_ENABLED?: string;
  JOBOS_RESUME_TRANSFER_ORIGINS?: string;
  JOBOS_RESUME_TRANSFER_SECRET?: string;
  VITE_POSTHOG_KEY?: string;
  VITE_POSTHOG_HOST?: string;
  AI?: { run(model: string, input: unknown): Promise<unknown> };
  KNOWLEDGE_AI_ENABLED?: string;
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
