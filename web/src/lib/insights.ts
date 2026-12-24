import type { Assessment, BlindSpot } from "../api/types";
import type { BadgeTone } from "../components/ui/badge";

const DASH = "—";

/** Rounded down on purpose: 74.99% must not read "75%" next to a "below 75%" verdict. */
export function formatAccuracy(accuracy: number | null): string {
  return accuracy === null ? DASH : `${Math.floor(accuracy * 100)}%`;
}

export function formatIndex(index: number | null): string {
  return index === null ? DASH : String(Math.floor(index));
}

const TONES: Record<Assessment, BadgeTone> = {
  "Tương đối vững": "ok",
  "Thiếu tự tin": "warn",
  "Có dấu hiệu hiểu sai": "danger",
  "Cần củng cố": "warn",
  "Đang học": "muted",
};

export function assessmentTone(assessment: Assessment): BadgeTone {
  return TONES[assessment];
}

export function blindSpotMeta(spot: BlindSpot): string {
  return `Sai ${spot.count} lần · tự tin TB ${spot.avg_confidence.toFixed(1)}/4`;
}
