import { afterEach, describe, expect, it, vi } from "vitest";

import { POST } from "@/app/api/records/call/route";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

describe("provider call route", () => {
  it("starts a bounded Vapi call from the imported Twilio number", async () => {
    vi.stubEnv("VAPI_PRIVATE_KEY", "private-test-key");
    vi.stubEnv("NEXT_PUBLIC_VAPI_ASSISTANT_ID", "assistant-test-id");
    vi.stubEnv("TWILIO_PHONE_NUMBER", "+16417854247");
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        Response.json([
          {
            id: "phone-number-id",
            number: "+16417854247",
            status: "active",
          },
        ]),
      )
      .mockResolvedValueOnce(
        Response.json({ id: "call-id", status: "queued" }),
      );

    const response = await POST(
      request({
        consent: true,
        providerName: "Mercy General Hospital",
        providerPhone: "(916) 555-0188",
      }),
    );

    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("no-store, max-age=0");
    await expect(response.json()).resolves.toEqual({
      callId: "call-id",
      status: "queued",
    });
    const callRequest = fetchMock.mock.calls[1];
    expect(callRequest[0]).toBe("https://api.vapi.ai/call");
    const options = callRequest[1] as RequestInit;
    const payload = JSON.parse(String(options.body)) as {
      assistantId: string;
      assistantOverrides: {
        maxDurationSeconds: number;
        model: { provider: string; messages: Array<{ content: string }> };
      };
      customer: { number: string };
      phoneNumberId: string;
    };
    expect(payload).toMatchObject({
      assistantId: "assistant-test-id",
      customer: { number: "+19165550188" },
      phoneNumberId: "phone-number-id",
    });
    expect(payload.assistantOverrides.maxDurationSeconds).toBe(180);
    expect(payload.assistantOverrides.model.provider).toBe("google");
    expect(payload.assistantOverrides.model.messages[0].content).toContain(
      "Do not provide or request the applicant's name",
    );
  });

  it("does not call without explicit consent", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch");
    const response = await POST(
      request({
        consent: false,
        providerName: "Mercy General Hospital",
        providerPhone: "(916) 555-0188",
      }),
    );

    expect(response.status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

function request(body: unknown) {
  return new Request("http://localhost/api/records/call", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-forwarded-for": `test-${crypto.randomUUID()}`,
    },
    body: JSON.stringify(body),
  });
}
