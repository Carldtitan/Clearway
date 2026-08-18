"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type Vapi from "@vapi-ai/web";

import type { SupportedLocale } from "@/lib/case/types";

export type VoiceTurnState =
  | "idle"
  | "requesting"
  | "speaking"
  | "listening"
  | "paused"
  | "processing"
  | "error";

type TranscriptMessage = {
  transcript: string;
  transcriptType?: "partial" | "final";
  role?: "assistant" | "user";
  type: "transcript";
};

type VapiMessage = { type?: string; [key: string]: unknown };

type PendingListen = {
  reject: (error: Error) => void;
  resolve: (transcript: string) => void;
};

declare global {
  interface Window {
    __CLEARWAY_E2E_VAPI_FACTORY__?: (apiKey: string) => Vapi;
  }
}

export function useVoiceTurn(locale: SupportedLocale = "en-US") {
  const [state, setState] = useState<VoiceTurnState>("idle");
  const [error, setError] = useState<string | null>(null);
  const [lastTranscript, setLastTranscript] = useState("");
  const [level, setLevel] = useState(0);
  const clientRef = useRef<Vapi | null>(null);
  const connectPromiseRef = useRef<Promise<void> | null>(null);
  const activeRef = useRef(false);
  const pendingListenRef = useRef<PendingListen | null>(null);
  const partialTranscriptRef = useRef("");
  const speechCompletionRef = useRef<(() => void) | null>(null);
  const speechTimeoutRef = useRef<number | null>(null);
  const mountedRef = useRef(true);

  const settleSpeech = useCallback(() => {
    if (speechTimeoutRef.current !== null) {
      window.clearTimeout(speechTimeoutRef.current);
      speechTimeoutRef.current = null;
    }
    speechCompletionRef.current?.();
    speechCompletionRef.current = null;
  }, []);

  const rejectPendingListen = useCallback((message: string) => {
    pendingListenRef.current?.reject(new Error(message));
    pendingListenRef.current = null;
    partialTranscriptRef.current = "";
  }, []);

  const activate = useCallback(async () => {
    setError(null);
    if (activeRef.current) return;
    if (connectPromiseRef.current) return connectPromiseRef.current;

    const connect = async () => {
      const publicKey = process.env.NEXT_PUBLIC_VAPI_PUBLIC_KEY;
      const assistantId = process.env.NEXT_PUBLIC_VAPI_ASSISTANT_ID;
      if (!publicKey || !assistantId) {
        throw new Error(
          "Voice is not configured. Add the Vapi public key and assistant ID.",
        );
      }

      setState("requesting");
      const testFactory = /^(?:127\.0\.0\.1|localhost)$/.test(
        window.location.hostname,
      )
        ? window.__CLEARWAY_E2E_VAPI_FACTORY__
        : undefined;
      const client = testFactory
        ? testFactory(publicKey)
        : new (await import("@vapi-ai/web")).default(publicKey);
      if (!mountedRef.current) return;
      clientRef.current = client;
      let resolveCallStarted: () => void = () => {};
      const callStarted = new Promise<void>((resolve) => {
        resolveCallStarted = resolve;
      });

      client.on("call-start", () => {
        activeRef.current = true;
        client.setMuted(true);
        client.send({
          type: "control",
          control: "mute-assistant",
        });
        client.send({
          type: "add-message",
          message: {
            role: "system",
            content: `The Clearway interface controls each guided question. The applicant's language is ${locale}. Transcribe accurately and wait while the interface validates and saves each answer.`,
          },
          triggerResponseEnabled: false,
        });
        setState("idle");
        resolveCallStarted();
      });

      client.on("call-end", () => {
        activeRef.current = false;
        settleSpeech();
        rejectPendingListen("The voice session ended. Start voice again to continue.");
        if (mountedRef.current) setState("idle");
      });

      client.on("local-volume-level", (volume) => {
        if (mountedRef.current) setLevel(Math.min(1, Math.max(0, volume)));
      });

      client.on("speech-start", () => {
        if (mountedRef.current) setState("speaking");
      });

      client.on("speech-end", () => {
        client.send({ type: "control", control: "mute-assistant" });
        client.setMuted(true);
        settleSpeech();
        if (mountedRef.current && !pendingListenRef.current) setState("idle");
      });

      client.on("message", (message: VapiMessage) => {
        if (!isUserTranscript(message)) {
          window.dispatchEvent(
            new CustomEvent("clearway:vapi-message", { detail: message }),
          );
          return;
        }

        const transcript = message.transcript.trim();
        partialTranscriptRef.current = transcript;
        if (message.transcriptType !== "final") return;

        client.send({ type: "control", control: "mute-assistant" });
        client.setMuted(true);
        setLevel(0);
        setLastTranscript(transcript);
        const pending = pendingListenRef.current;
        pendingListenRef.current = null;
        partialTranscriptRef.current = "";
        if (mountedRef.current) setState("processing");
        pending?.resolve(transcript);
        window.dispatchEvent(
          new CustomEvent("clearway:vapi-transcript", {
            detail: { locale, transcript },
          }),
        );
      });

      client.on("error", (problem: unknown) => {
        const message = vapiErrorMessage(problem);
        settleSpeech();
        rejectPendingListen(message);
        if (!mountedRef.current) return;
        setError(message);
        setState("error");
      });

      const call = await client.start(assistantId, {
        firstMessage: "",
        firstMessageMode: "assistant-waits-for-user",
      });
      if (!call) throw new Error("Vapi could not start the voice session.");
      if (!activeRef.current) {
        await Promise.race([
          callStarted,
          new Promise<never>((_resolve, reject) => {
            window.setTimeout(
              () => reject(new Error("Vapi did not connect the voice session.")),
              10_000,
            );
          }),
        ]);
      }
    };

    connectPromiseRef.current = connect()
      .catch((problem: unknown) => {
        const message = vapiErrorMessage(problem);
        setError(message);
        setState("error");
        throw problem instanceof Error ? problem : new Error(message);
      })
      .finally(() => {
        connectPromiseRef.current = null;
      });
    return connectPromiseRef.current;
  }, [locale, rejectPendingListen, settleSpeech]);

  const skipSpeech = useCallback(() => {
    clientRef.current?.send({ type: "control", control: "mute-assistant" });
    clientRef.current?.setMuted(true);
    settleSpeech();
    setError(null);
    setState("idle");
  }, [settleSpeech]);

  const cancel = useCallback(() => {
    skipSpeech();
    rejectPendingListen("Listening stopped.");
    setLevel(0);
    const client = clientRef.current;
    clientRef.current = null;
    activeRef.current = false;
    if (client) void client.stop();
  }, [rejectPendingListen, skipSpeech]);

  const speak = useCallback(
    async (text: string) => {
      await activate();
      const client = clientRef.current;
      if (!client || !activeRef.current) {
        throw new Error("The Vapi voice session is not ready.");
      }

      settleSpeech();
      setError(null);
      setState("speaking");
      client.setMuted(true);
      client.send({ type: "control", control: "unmute-assistant" });

      await new Promise<void>((resolve) => {
        speechCompletionRef.current = resolve;
        speechTimeoutRef.current = window.setTimeout(
          settleSpeech,
          Math.max(8_000, text.length * 120),
        );
        client.say(text, false, true, true);
      });

      client.send({ type: "control", control: "mute-assistant" });
      if (mountedRef.current) setState("idle");
    },
    [activate, settleSpeech],
  );

  const listen = useCallback(async (): Promise<string> => {
    await activate();
    const client = clientRef.current;
    if (!client || !activeRef.current) {
      throw new Error("The Vapi voice session is not ready.");
    }

    rejectPendingListen("A new listening turn started.");
    setError(null);
    partialTranscriptRef.current = "";
    client.send({ type: "control", control: "mute-assistant" });
    client.setMuted(false);
    setState("listening");

    return new Promise<string>((resolve, reject) => {
      pendingListenRef.current = { reject, resolve };
    }).finally(() => {
      if (mountedRef.current) setState("idle");
    });
  }, [activate, rejectPendingListen]);

  const finishAnswer = useCallback(() => {
    const transcript = partialTranscriptRef.current.trim();
    const pending = pendingListenRef.current;
    if (!pending) return;

    clientRef.current?.setMuted(true);
    setLevel(0);
    if (!transcript) {
      const message = "We could not hear a clear answer. Try again or type it.";
      pendingListenRef.current = null;
      setError(message);
      setState("error");
      pending.reject(new Error(message));
      return;
    }
    pendingListenRef.current = null;
    partialTranscriptRef.current = "";
    setLastTranscript(transcript);
    setState("processing");
    pending.resolve(transcript);
  }, []);

  const pause = useCallback(() => {
    if (!pendingListenRef.current) return;
    clientRef.current?.setMuted(true);
    setLevel(0);
    setState("paused");
  }, []);

  const resume = useCallback(() => {
    if (!pendingListenRef.current) return;
    clientRef.current?.setMuted(false);
    setState("listening");
  }, []);

  const ask = useCallback(
    async (prompt: string) => {
      await speak(prompt);
      return listen();
    },
    [listen, speak],
  );

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      settleSpeech();
      rejectPendingListen("Voice session closed.");
      const client = clientRef.current;
      clientRef.current = null;
      activeRef.current = false;
      if (client) {
        client.removeAllListeners();
        void client.stop();
      }
    };
  }, [rejectPendingListen, settleSpeech]);

  return {
    activate,
    ask,
    cancel,
    error,
    finishAnswer,
    lastTranscript,
    level,
    listen,
    pause,
    resume,
    skipSpeech,
    speak,
    state,
  };
}

function vapiErrorMessage(problem: unknown) {
  if (problem instanceof Error && problem.message) return problem.message;
  if (typeof problem === "string" && problem) return problem;
  if (problem && typeof problem === "object") {
    const candidate = problem as {
      error?: { message?: string };
      message?: string;
    };
    return (
      candidate.error?.message ??
      candidate.message ??
      "The Vapi voice session failed. Please try again."
    );
  }
  return "The Vapi voice session failed. Please try again.";
}

function isUserTranscript(message: VapiMessage): message is TranscriptMessage {
  return (
    message.type === "transcript" &&
    message.role === "user" &&
    typeof message.transcript === "string" &&
    Boolean(message.transcript.trim())
  );
}
