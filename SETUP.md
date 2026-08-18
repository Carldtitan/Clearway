# Clearway setup

V1 is a Next.js application with in-memory case state. Vapi runs the live browser voice session with ElevenLabs speech and Gemini orchestration. Gemini also performs server-side structured extraction and Windows planning. Anvil generates the application packet.

## Run locally

```bash
npm install
copy .env.example .env
npm run dev
```

Open `http://localhost:3000`. The deterministic eligibility check works without an external service. Live voice, interview extraction, computer planning, and packet generation require the variables below.

## Required V1 service variables

```text
GEMINI_API_KEY
GEMINI_MODEL
NEXT_PUBLIC_VAPI_PUBLIC_KEY
NEXT_PUBLIC_VAPI_ASSISTANT_ID
ANVIL_API_KEY
ANVIL_EID_SSA16
ANVIL_EID_SSA3368
ANVIL_EID_SSA3369
ANVIL_EID_SSA827
```

Never commit `.env`; Git ignores it. Only the Vapi public key and assistant ID reach the browser. Gemini, Anvil, Vapi private, and Twilio credentials stay server-side.

In Vapi, configure the saved assistant with Google Gemini, ElevenLabs Scribe realtime transcription, and an ElevenLabs Flash v2.5 voice. Add `VAPI_PRIVATE_KEY` and `VAPI_PHONE_NUMBER_ID` only when enabling outbound records calls.

## Prepare the Anvil templates

1. Upload the four source PDFs from `MD_files/` to Anvil as standardized PDF templates.
2. Let Document AI tag the fields, review the aliases, and publish each template.
3. Copy each template EID into the matching `.env` variable.
4. Keep the current applicant-fillable alias counts: SSA-16 114, SSA-3368 336, SSA-3369 320, and SSA-827 20.
5. Generate one SSA-827 for the case. Do not create a copy per provider; the applicant-owned provider follow-up uses the separate HIPAA Right of Access script.

## Validate the build

```bash
npm run typecheck
npm run lint
npm test
npm run test:e2e
npm run build
npm run design:detect
```

The end-to-end suite uses the synthetic Elena Rivera case and calls the configured Anvil templates. It verifies the 39-page, five-document packet download, desktop and mobile layouts, browser errors, and automated WCAG A/AA checks.

To inspect Anvil aliases or regenerate and verify the live packet directly:

```bash
npm run inspect:anvil
npm run verify:packet:live
```

Generated packet and screenshot artifacts are written under ignored `output/` directories and are never committed.
Fresh-input verification must use real files selected at runtime; there is no prerecorded fallback command.

## V1 boundaries

- Case data and completed PDFs remain in memory only.
- The app prepares a working packet; it does not file with SSA.
- The default packet contains exactly one blank-signature SSA-827.
- Persistence, reminders, SMS, avatar, and SSA website submission are later work.
