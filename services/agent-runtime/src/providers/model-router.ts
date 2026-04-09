/**
 * ModelRouter — routes LLM requests with circuit breaker
 *
 * triage  → GPT-4o-mini (fast, cheap)
 * resolve  → GPT-4o       (high quality)
 * escalate → Claude      (knows its limits)
 *
 * Circuit breaker: trips after 3 consecutive failures, cool-down 60s.
 */
import type pino from "pino";
import type { ToolExecutionPolicy } from "@entclaw/types";
import { AzureOpenAIProvider } from "./azure-openai.js";
import { OllamaProvider } from './ollama.js';
import { VLLMProvider } from './vllm.js';
import { LMStudioProvider } from "./lmstudio.js";
import { BedrockProvider }      from "./bedrock.js";

interface CompletionRequest {
  task: "triage" | "resolve" | "escalate";
  messages: Array<{ role: string; content: string }>;
  sessionId?: string;
  modelProvider?: string;
  modelName?: string;
  fallbackChain?: string[];
  responseMode?: "text" | "structured_json";
  tools?: Array<{
    name: string;
    description: string;
    inputSchema: Record<string, unknown>;
    policy: ToolExecutionPolicy;
  }>;
}

interface CompletionResponse {
  message: string;
  toolCalls: Array<{ name: string; args: Record<string, unknown> }>;
}

interface CircuitState {
  failures: number;
  tripped: boolean;
  cooldownUntil: number;
}

export class ModelRouter {
  private azure:   AzureOpenAIProvider;
  private bedrock: BedrockProvider;
  private ollama: OllamaProvider | null = null;
  private vllm: VLLMProvider | null = null;
  private lmstudio: LMStudioProvider | null = null;
  private log:     pino.Logger;
  private circuit: CircuitState = { failures: 0, tripped: false, cooldownUntil: 0 };
  private readonly TRIP_THRESHOLD = 3;
  private readonly COOLDOWN_MS     = 60_000;

  constructor(_cfg: Record<string, unknown>, log: pino.Logger) {
    this.azure   = new AzureOpenAIProvider();
    this.bedrock = new BedrockProvider();
    this.ollama = new OllamaProvider();
    this.vllm = new VLLMProvider();
    this.lmstudio = new LMStudioProvider();
    this.log     = log;
    this.log.info("ModelRouter initialized");
  }

  async complete(req: CompletionRequest): Promise<CompletionResponse> {
    const providers = this.#selectProviders(req.modelProvider);

    if (this.circuit.tripped && Date.now() < this.circuit.cooldownUntil) {
      this.log.warn({ cooldownRemaining: this.circuit.cooldownUntil - Date.now() }, "Circuit breaker active — using Bedrock");
      return this.bedrock.complete(req).then(r => ({ message: r.message, toolCalls: r.toolCalls.map(tc => ({ name: tc.toolName, args: tc.inputParams })) }));
    }

    try {
      for (const provider of providers) {
        try {
          const result = await this.#completeWithProvider(provider, req);
          this.circuit.failures = 0;
          return result;
        } catch (err) {
          this.log.warn({ err, provider, task: req.task, modelName: req.modelName }, "Provider failed — falling back");
        }
      }

      throw new Error("No configured model provider succeeded");
    } catch (err) {
      this.circuit.failures++;
      this.log.error({ err, provider: "azure-openai", failures: this.circuit.failures }, "Azure OpenAI failed");
      if (this.circuit.failures >= this.TRIP_THRESHOLD) {
        this.circuit.tripped = true;
        this.circuit.cooldownUntil = Date.now() + this.COOLDOWN_MS;
        this.log.warn({ cooldownMs: this.COOLDOWN_MS }, "Circuit breaker TRIPPED — switching to Bedrock");
      }
      return this.bedrock.complete(req).then(r => ({ message: r.message, toolCalls: r.toolCalls.map(tc => ({ name: tc.toolName, args: tc.inputParams })) }));
    }
  }

  #selectProviders(provider?: string): Array<"azure" | "bedrock" | "ollama" | "vllm" | "lmstudio"> {
    switch (provider) {
      case "bedrock":
        return ["bedrock", "azure"];
      case "ollama":
        return ["ollama", "azure", "bedrock"];
      case "vllm":
        return ["vllm", "azure", "bedrock"];
      case "lm-studio":
      case "lmstudio":
        return ["lmstudio", "azure", "bedrock"];
      case "azure-openai":
      case "openai":
      default:
        return ["azure", "ollama", "vllm", "lmstudio", "bedrock"];
    }
  }

  async #completeWithProvider(
    provider: "azure" | "bedrock" | "ollama" | "vllm" | "lmstudio",
    req: CompletionRequest
  ): Promise<CompletionResponse> {
    if (provider === "ollama") {
      if (!this.ollama) {
        throw new Error("Ollama provider is not configured");
      }
      const result = await this.ollama.complete({
        messages: req.messages,
        sessionId: req.sessionId,
        tools: req.tools?.map((tool) => ({
          name: tool.name,
          description: tool.description,
          parameters: tool.inputSchema,
        })),
      });
      return {
        message: result.message,
        toolCalls: (result.toolCalls ?? []).map((tc: any) => ({ name: tc.toolName, args: tc.inputParams })),
      };
    }

    if (provider === "vllm") {
      if (!this.vllm) {
        throw new Error("vLLM provider is not configured");
      }
      const result = await this.vllm.complete({
        messages: req.messages,
        sessionId: req.sessionId,
        tools: req.tools?.map((tool) => ({
          name: tool.name,
          description: tool.description,
          inputSchema: tool.inputSchema,
        })),
      });
      return {
        message: result.message,
        toolCalls: (result.toolCalls ?? []).map((tc: any) => ({ name: tc.toolName, args: tc.inputParams })),
      };
    }

    if (provider === "lmstudio") {
      if (!this.lmstudio) {
        throw new Error("LM Studio provider is not configured");
      }
      const result = await this.lmstudio.complete({
        messages: req.messages,
        sessionId: req.sessionId,
        tools: req.tools?.map((tool) => ({
          name: tool.name,
          description: tool.description,
          inputSchema: tool.inputSchema,
        })),
      });
      return {
        message: result.message,
        toolCalls: (result.toolCalls ?? []).map((tc: any) => ({ name: tc.toolName, args: tc.inputParams })),
      };
    }

    if (provider === "bedrock") {
      const result = await this.bedrock.complete(req);
      return {
        message: result.message,
        toolCalls: result.toolCalls.map((tc) => ({ name: tc.toolName, args: tc.inputParams })),
      };
    }

    const result = await this.azure.complete(req);
    return {
      message: result.message,
      toolCalls: result.toolCalls.map((tc) => ({ name: tc.toolName, args: tc.inputParams })),
    };
  }
}
