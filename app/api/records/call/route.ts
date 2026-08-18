import { NextResponse } from "next/server";
import { z } from "zod";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const callRequestSchema = z.object({
  consent: z.literal(true),
  providerName: z.string().trim().min(2).max(200),
  providerPhone: z.string().trim().min(7).max(40),
});

const callAttempts = new Map<string, number[]>();
const MAX_CALLS_PER_HOUR = 3;

export async function POST(request: Request) {
  const parsed = callRequestSchema.safeParse(await safeJson(request));
  if (!parsed.success) {
    return noStore(
      NextResponse.json(
        { error: "Confirm the provider and phone number before calling." },
        { status: 400 },
      ),
    );
  }

  const apiKey = process.env.VAPI_PRIVATE_KEY;
  const assistantId = process.env.NEXT_PUBLIC_VAPI_ASSISTANT_ID;
  if (!apiKey || !assistantId) {
    return noStore(
      NextResponse.json(
        { error: "Provider calling is not configured." },
        { status: 503 },
      ),
    );
  }

  const providerPhone = normalizePhone(parsed.data.providerPhone);
  if (!providerPhone) {
    return noStore(
      NextResponse.json(
        { error: "Add a valid provider phone number before calling." },
        { status: 400 },
      ),
    );
  }

  const caller = request.headers.get("x-forwarded-for")?.split(",")[0] ??
    "local";
  if (!reserveCall(caller)) {
    return noStore(
      NextResponse.json(
        { error: "Three calls were already started this hour. Try later." },
        { status: 429 },
      ),
    );
  }

  try {
    const phoneNumberId = await resolvePhoneNumberId(apiKey);
    if (!phoneNumberId) {
      throw new Error("No active Vapi phone number matches this deployment");
    }

    const response = await fetch("https://api.vapi.ai/call", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        assistantId,
        assistantOverrides: {
          firstMessage: `Hello. I am Clearway, an automated assistant calling at an applicant's request. Is this the medical records office for ${parsed.data.providerName}?`,
          firstMessageMode: "assistant-speaks-first",
          maxDurationSeconds: 180,
          model: {
            provider: "google",
            model: process.env.VAPI_GEMINI_MODEL || "gemini-3.5-flash",
            temperature: 0.2,
            messages: [
              {
                role: "system",
                content: providerCallPrompt(parsed.data.providerName),
              },
            ],
          },
        },
        customer: { number: providerPhone },
        phoneNumberId,
      }),
      cache: "no-store",
      signal: AbortSignal.timeout(20_000),
    });
    const body = (await response.json()) as {
      id?: string;
      message?: string;
      status?: string;
    };
    if (!response.ok || !body.id) {
      throw new Error(body.message || `Vapi returned ${response.status}`);
    }

    return noStore(
      NextResponse.json({
        callId: body.id,
        status: body.status ?? "queued",
      }),
    );
  } catch (error) {
    releaseCall(caller);
    console.error("Vapi provider call failed", {
      errorType: error instanceof Error ? error.name : "UnknownError",
      message: error instanceof Error ? error.message : "Unknown error",
    });
    return noStore(
      NextResponse.json(
        { error: "The provider call could not start. Check Vapi and try again." },
        { status: 502 },
      ),
    );
  }
}

function providerCallPrompt(providerName: string) {
  return `You are Clearway, an automated accessibility assistant. You are calling ${providerName} because an applicant explicitly asked you to contact its medical records office.

Your limited job:
- Identify yourself as an automated assistant. Never impersonate the applicant or a lawyer.
- Confirm this is the medical records office.
- Ask for the general process to request or follow up on a patient's own records, including the secure portal, fax, or mailing route, normal turnaround, and copy fees.
- Do not provide or request the applicant's name, Social Security number, date of birth, diagnosis, address, account number, password, or medical details.
- If the office needs identity verification or patient-specific information, say the applicant will complete that step personally.
- Do not agree to charges, make legal claims, transfer records, or leave sensitive voicemail.
- Keep the call under three minutes. Thank the person and end after you have the process or learn that the applicant must call personally.`;
}

async function resolvePhoneNumberId(apiKey: string) {
  if (process.env.VAPI_PHONE_NUMBER_ID) return process.env.VAPI_PHONE_NUMBER_ID;
  const configuredNumber = normalizePhone(process.env.TWILIO_PHONE_NUMBER ?? "");
  if (!configuredNumber) return null;

  const response = await fetch("https://api.vapi.ai/phone-number", {
    headers: { Authorization: `Bearer ${apiKey}` },
    cache: "no-store",
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) return null;
  const numbers = (await response.json()) as Array<{
    id?: string;
    number?: string;
    status?: string;
    twilioPhoneNumber?: string;
  }>;
  return numbers.find(
    (entry) =>
      entry.status === "active" &&
      normalizePhone(entry.number ?? entry.twilioPhoneNumber ?? "") ===
        configuredNumber,
  )?.id;
}

function normalizePhone(value: string) {
  const digits = value.replace(/\D/g, "");
  if (digits.length === 10) return `+1${digits}`;
  if (digits.length >= 8 && digits.length <= 15) return `+${digits}`;
  return null;
}

function reserveCall(key: string) {
  const cutoff = Date.now() - 60 * 60 * 1_000;
  const recent = (callAttempts.get(key) ?? []).filter((time) => time > cutoff);
  if (recent.length >= MAX_CALLS_PER_HOUR) return false;
  recent.push(Date.now());
  callAttempts.set(key, recent);
  return true;
}

function releaseCall(key: string) {
  const recent = callAttempts.get(key);
  recent?.pop();
  if (!recent?.length) callAttempts.delete(key);
}

async function safeJson(request: Request): Promise<unknown> {
  try {
    return await request.json();
  } catch {
    return null;
  }
}

function noStore(response: NextResponse) {
  response.headers.set("Cache-Control", "no-store, max-age=0");
  return response;
}
