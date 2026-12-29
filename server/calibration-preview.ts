import { isCloudflareResumePreview } from "../web/auth-flow.ts";
import {
  calibrationReadId,
  STAGING_D1_BINDING_ID,
  STAGING_FIREBASE_PROJECT,
} from "./review-calibration.ts";
import type { WorkerDatabase, WorkerEnvironment } from "./contracts.ts";

export function calibrationPreview(
  url: URL,
  env: WorkerEnvironment<WorkerDatabase>,
) {
  return (
    url.protocol === "https:" &&
    !url.port &&
    isCloudflareResumePreview(url.hostname) &&
    env.FIREBASE_PROJECT === STAGING_FIREBASE_PROJECT &&
    Boolean(calibrationReadId(env.REVIEW_CALIBRATION_RUN_ID)) &&
    env.REVIEW_CALIBRATION_BINDING_ID === STAGING_D1_BINDING_ID
  );
}
