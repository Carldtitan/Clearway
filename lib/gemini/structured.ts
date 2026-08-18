import "server-only";

import { GoogleGenAI } from "@google/genai";
import { z } from "zod";

type StructuredGenerationOptions<T> = {
  maxOutputTokens: number;
  prompt: string;
  responseJsonSchema?: Record<string, unknown>;
  schema: z.ZodType<T>;
  systemInstruction: string;
  timeoutMs?: number;
};

export async function generateStructured<T>({
  maxOutputTokens,
  prompt,
  responseJsonSchema,
  schema,
  systemInstruction,
  timeoutMs = 30_000,
}: StructuredGenerationOptions<T>): Promise<T> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) throw new Error("Gemini is not configured");

  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: { timeout: timeoutMs },
  });
  const jsonSchema = responseJsonSchema ??
    (z.toJSONSchema(schema) as Record<string, unknown>);
  delete jsonSchema.$schema;

  const response = await ai.models.generateContent({
    model: process.env.GEMINI_MODEL || "gemini-3.6-flash",
    contents: prompt,
    config: {
      maxOutputTokens,
      responseJsonSchema: jsonSchema,
      responseMimeType: "application/json",
      systemInstruction,
      temperature: 0,
    },
  });
  const text = response.text?.trim();
  if (!text) throw new Error("Gemini returned an empty structured response");

  return schema.parse(JSON.parse(text));
}
