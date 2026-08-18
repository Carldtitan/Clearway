import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const vapiMock = vi.hoisted(() => ({
  listeners: new Map<string, Set<(...args: unknown[]) => void>>(),
  say: vi.fn(),
  send: vi.fn(),
  setMuted: vi.fn(),
  start: vi.fn(),
  stop: vi.fn(),
}));

vi.mock("@vapi-ai/web", () => ({
  default: class MockVapi {
    on(event: string, listener: (...args: unknown[]) => void) {
      const listeners = vapiMock.listeners.get(event) ?? new Set();
      listeners.add(listener);
      vapiMock.listeners.set(event, listeners);
      return this;
    }

    removeAllListeners() {
      vapiMock.listeners.clear();
      return this;
    }

    async start(assistantId: string, overrides: object) {
      vapiMock.start(assistantId, overrides);
      emit("call-start");
      return { id: "test-call" };
    }

    async stop() {
      vapiMock.stop();
    }

    send(message: object) {
      vapiMock.send(message);
    }

    setMuted(muted: boolean) {
      vapiMock.setMuted(muted);
    }

    say(text: string) {
      vapiMock.say(text);
      emit("speech-start");
      window.setTimeout(() => emit("speech-end"), 0);
    }
  },
}));

import { useVoiceTurn } from "@/components/voice/use-voice-turn";

describe("Vapi voice turns", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vapiMock.listeners.clear();
    vi.stubEnv("NEXT_PUBLIC_VAPI_PUBLIC_KEY", "public-test-key");
    vi.stubEnv("NEXT_PUBLIC_VAPI_ASSISTANT_ID", "assistant-test-id");
  });

  it("starts the configured Vapi assistant and waits for Clearway's question", async () => {
    const { result } = renderHook(() => useVoiceTurn("en-US"));

    await act(async () => result.current.activate());

    expect(vapiMock.start).toHaveBeenCalledWith("assistant-test-id", {
      firstMessage: "",
      firstMessageMode: "assistant-waits-for-user",
    });
    expect(result.current.state).toBe("idle");
    expect(vapiMock.setMuted).toHaveBeenCalledWith(true);
  });

  it("speaks with Vapi, then resolves the final ElevenLabs transcript", async () => {
    const { result } = renderHook(() => useVoiceTurn("en-US"));
    await act(async () => result.current.activate());

    let answer: Promise<string> | undefined;
    act(() => {
      answer = result.current.ask("What is your full legal name?");
    });

    await waitFor(() =>
      expect(vapiMock.say).toHaveBeenCalledWith(
        "What is your full legal name?",
      ),
    );
    await waitFor(() => expect(result.current.state).toBe("listening"));

    act(() => {
      emit("message", {
        role: "user",
        transcript: "Elena Rivera",
        transcriptType: "final",
        type: "transcript",
      });
    });

    await expect(answer).resolves.toBe("Elena Rivera");
    expect(result.current.lastTranscript).toBe("Elena Rivera");
    expect(vapiMock.setMuted).toHaveBeenLastCalledWith(true);
  });

  it("mutes and unmutes the live Vapi microphone when paused", async () => {
    const { result } = renderHook(() => useVoiceTurn());
    await act(async () => result.current.activate());

    let answer: Promise<string> | undefined;
    act(() => {
      answer = result.current.listen();
    });
    await waitFor(() => expect(result.current.state).toBe("listening"));

    act(() => result.current.pause());
    expect(result.current.state).toBe("paused");
    expect(vapiMock.setMuted).toHaveBeenLastCalledWith(true);

    act(() => result.current.resume());
    expect(result.current.state).toBe("listening");
    expect(vapiMock.setMuted).toHaveBeenLastCalledWith(false);

    act(() => {
      emit("message", {
        role: "user",
        transcript: "Continue",
        transcriptType: "final",
        type: "transcript",
      });
    });
    await expect(answer).resolves.toBe("Continue");
  });
});

function emit(event: string, ...args: unknown[]) {
  vapiMock.listeners.get(event)?.forEach((listener) => listener(...args));
}
