# Clearway service setup

Copy `.env.example` to `.env`. Never commit `.env` or paste secret values into documentation.

## 1. Anvil

Create an Anvil API key and publish the four SSA templates. Add:

```text
ANVIL_API_KEY
ANVIL_EID_SSA16
ANVIL_EID_SSA3368
ANVIL_EID_SSA3369
ANVIL_EID_SSA827
```

Run `npm run inspect:anvil` to validate the template aliases.

## 2. Google Gemini

Create an API key in Google AI Studio. Add:

```text
GEMINI_API_KEY
GEMINI_MODEL=gemini-3.6-flash
```

Gemini extracts confirmed application facts and plans typed Windows actions.

## 3. Vapi, ElevenLabs, and Gemini voice

Create a Vapi assistant. Configure it with:

- Google Gemini model
- ElevenLabs Scribe realtime transcriber
- ElevenLabs Flash v2.5 voice
- Clearway's system prompt

Add the browser-safe Vapi values:

```text
NEXT_PUBLIC_VAPI_PUBLIC_KEY
NEXT_PUBLIC_VAPI_ASSISTANT_ID
```

Store the ElevenLabs and Google credentials in Vapi's provider integrations. Do not expose those provider keys in browser variables.

## 4. Optional outbound records calls

Import the voice-capable Twilio number into Vapi. Add:

```text
VAPI_PRIVATE_KEY
VAPI_PHONE_NUMBER_ID
TWILIO_ACCOUNT_SID
TWILIO_AUTH_TOKEN
TWILIO_PHONE_NUMBER
```

`VAPI_PRIVATE_KEY` and all Twilio values are server-only.

## Check

```bash
npm run typecheck
npm run lint
npm test
npm run build
```
