export interface AiChatMessage {
  role: "system" | "user";
  content: string;
}

export type AiResponseFormat =
  | { type: "json_object" }
  | {
      type: "json_schema";
      jsonSchema: {
        name: string;
        strict: boolean;
        schema: Record<string, unknown>;
      };
    };

export interface AiInferenceRequest {
  messages: readonly AiChatMessage[];
  maxOutputTokens: number;
  responseFormat?: AiResponseFormat;
  signal?: AbortSignal;
}

export interface AiInferenceResult {
  content: string;
  provider: string;
  model: string;
  structuredOutput: boolean;
}

export interface AiExplanationProvider {
  readonly provider: string;
  readonly model: string;
  generate(request: AiInferenceRequest): Promise<AiInferenceResult>;
}
