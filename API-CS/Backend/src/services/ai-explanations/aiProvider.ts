export interface AiChatMessage {
  role: "system" | "user";
  content: string;
}

export interface AiInferenceRequest {
  messages: readonly AiChatMessage[];
  maxOutputTokens: number;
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
