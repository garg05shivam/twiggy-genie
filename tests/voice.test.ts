import { describe, it, expect } from "vitest";
import {
  combineVoiceInput,
  createVoiceSessionState,
  isActiveVoiceSession,
  mapVoiceErrorMessage,
  processRecognitionResults,
} from "@/lib/voice";

describe("Voice recognition result handling", () => {
  it("replaces interim words live and commits final sentence once without piling up", () => {
    const state = createVoiceSessionState();
    const base = "please";

    // Event 1: interim "order"
    const r1 = processRecognitionResults([{ isFinal: false, 0: { transcript: "order" } }], state);
    expect(combineVoiceInput(base, r1.committedText, r1.interimText)).toBe("please order");

    // Event 2: interim "order two paneer"
    const r2 = processRecognitionResults(
      [{ isFinal: false, 0: { transcript: "order two paneer" } }],
      state
    );
    expect(combineVoiceInput(base, r2.committedText, r2.interimText)).toBe(
      "please order two paneer"
    );

    // Event 3: final "order two paneer biryani under 500"
    const r3 = processRecognitionResults(
      [{ isFinal: true, 0: { transcript: "order two paneer biryani under 500" } }],
      state
    );
    expect(combineVoiceInput(base, r3.committedText, r3.interimText)).toBe(
      "please order two paneer biryani under 500"
    );

    // Event 4: repeated event with same final index (e.g. Android Chrome)
    const r4 = processRecognitionResults(
      [{ isFinal: true, 0: { transcript: "order two paneer biryani under 500" } }],
      state
    );
    expect(combineVoiceInput(base, r4.committedText, r4.interimText)).toBe(
      "please order two paneer biryani under 500"
    );
  });

  it("deduplicates Android Chrome duplicate final results at new indices", () => {
    const state = createVoiceSessionState();
    processRecognitionResults([{ isFinal: true, 0: { transcript: "haan order kar do" } }], state);
    const r2 = processRecognitionResults(
      [
        { isFinal: true, 0: { transcript: "haan order kar do" } },
        { isFinal: true, 0: { transcript: "haan order kar do" } },
      ],
      state
    );
    expect(r2.committedText).toBe("haan order kar do");
  });

  it("maps permission, no-speech, audio-capture, and network errors clearly", () => {
    expect(mapVoiceErrorMessage("not-allowed")).toContain("permission denied");
    expect(mapVoiceErrorMessage("no-speech")).toContain("No speech");
    expect(mapVoiceErrorMessage("audio-capture")).toContain("No microphone");
    expect(mapVoiceErrorMessage("network")).toContain("network error");
    expect(mapVoiceErrorMessage("aborted")).toBeNull();
  });

  it("ignores late events and onend/onerror from superseded or aborted sessions", () => {
    let activeSessionId = 1;
    expect(isActiveVoiceSession(activeSessionId, 1)).toBe(true);

    // User sends message -> aborts session 1 and increments activeSessionId
    activeSessionId += 1;
    expect(isActiveVoiceSession(activeSessionId, 1)).toBe(false);

    // User starts session 2 (id=3) -> old session 1's late onend/onresult cannot affect session 2
    activeSessionId += 1;
    expect(isActiveVoiceSession(activeSessionId, 1)).toBe(false);
    expect(isActiveVoiceSession(activeSessionId, 3)).toBe(true);
  });
});
