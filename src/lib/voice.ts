export interface RecognitionAlternativeLike {
  transcript: string;
}

export interface RecognitionResultLike {
  isFinal: boolean;
  0?: RecognitionAlternativeLike;
  length?: number;
}

export interface VoiceSessionState {
  committedFinals: string[];
  processedFinalIndices: Set<number>;
}

export function createVoiceSessionState(): VoiceSessionState {
  return {
    committedFinals: [],
    processedFinalIndices: new Set<number>(),
  };
}

export function isActiveVoiceSession(
  currentSessionId: number,
  eventSessionId: number
): boolean {
  return currentSessionId === eventSessionId;
}

/**
 * Processes a SpeechRecognitionResultList safely across desktop Chrome and Android Chrome.
 * - Deduplicates repeated final events at the same index or identical trailing segment (Android Chrome quirk).
 * - Returns updated committed final text + current temporary interim text.
 */
export function processRecognitionResults(
  results: ArrayLike<RecognitionResultLike>,
  state: VoiceSessionState
): { committedText: string; interimText: string } {
  const interimParts: string[] = [];

  for (let i = 0; i < results.length; i++) {
    const res = results[i];
    if (!res) continue;
    const raw = (res[0]?.transcript ?? "").trim();
    if (!raw) continue;

    if (res.isFinal) {
      if (state.processedFinalIndices.has(i)) continue;
      state.processedFinalIndices.add(i);

      const lastCommitted =
        state.committedFinals[state.committedFinals.length - 1] ?? "";
      // Android Chrome sometimes emits a duplicate final result at a new index
      if (lastCommitted.toLowerCase() === raw.toLowerCase()) {
        continue;
      }
      // Or emits an extended prefix containing the previous final
      if (
        lastCommitted &&
        raw.toLowerCase().startsWith(lastCommitted.toLowerCase())
      ) {
        state.committedFinals[state.committedFinals.length - 1] = raw;
      } else {
        state.committedFinals.push(raw);
      }
    } else {
      interimParts.push(raw);
    }
  }

  return {
    committedText: state.committedFinals.join(" ").trim(),
    interimText: interimParts.join(" ").trim(),
  };
}

/**
 * Combines pre-typed user text, committed final speech, and temporary live interim speech
 * without duplicating words or losing what the user typed before clicking the mic.
 */
export function combineVoiceInput(
  baseInput: string,
  committedText: string,
  interimText: string
): string {
  const parts = [baseInput.trim(), committedText.trim(), interimText.trim()].filter(
    Boolean
  );
  return parts.join(" ");
}

export function mapVoiceErrorMessage(errorCode: string): string | null {
  switch (errorCode) {
    case "aborted":
      return null;
    case "not-allowed":
    case "service-not-allowed":
      return "Microphone permission denied. Allow mic access in browser settings or type your order.";
    case "no-speech":
      return "No speech detected. Try speaking again or type your order.";
    case "audio-capture":
      return "No microphone found. Connect a microphone or type your order.";
    case "network":
      return "Voice recognition network error. Check your connection or type your order.";
    default:
      return "Voice input could not capture audio. You can still type your order.";
  }
}
