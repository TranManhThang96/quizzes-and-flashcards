import { describe, expect, it } from "vitest";
import type { Assessment, BlindSpot } from "../api/types";
import { assessmentTone, blindSpotMeta, formatAccuracy, formatIndex } from "./insights";

describe("insights formatting", () => {
  it("shows a dash while a topic has no confidence readings", () => {
    expect(formatAccuracy(null)).toBe("—");
    expect(formatIndex(null)).toBe("—");
  });

  it("rounds down so a figure never reads as passing when the rule says it fails", () => {
    // 74.99% is "below 75%" in the assessment, so it must not display as 75%.
    expect(formatAccuracy(0.7499)).toBe("74%");
    expect(formatAccuracy(0.75)).toBe("75%");
    expect(formatAccuracy(1)).toBe("100%");
    expect(formatIndex(69.9)).toBe("69");
    expect(formatIndex(70)).toBe("70");
  });

  it("gives every assessment a tone, solid knowledge green and misconceptions red", () => {
    const tones: Record<Assessment, string> = {
      "Tương đối vững": "ok",
      "Thiếu tự tin": "warn",
      "Có dấu hiệu hiểu sai": "danger",
      "Cần củng cố": "warn",
      "Đang học": "muted",
    };
    for (const [assessment, tone] of Object.entries(tones)) {
      expect(assessmentTone(assessment as Assessment)).toBe(tone);
    }
  });

  it("describes a blind spot by count and average confidence", () => {
    const spot = {
      concept_id: 1,
      concept_title: "2 + 2?",
      topic_id: 1,
      topic_name: "Toán",
      count: 3,
      last_at: "2026-12-20T05:00:00Z",
      avg_confidence: 3.6667,
      question_ids: [1],
    } satisfies BlindSpot;

    expect(blindSpotMeta(spot)).toBe("Sai 3 lần · tự tin TB 3.7/4");
    expect(blindSpotMeta({ ...spot, count: 1, avg_confidence: 4 })).toBe(
      "Sai 1 lần · tự tin TB 4.0/4",
    );
  });
});
