"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.LMStudioProvider = void 0;
const DEFAULT_BASE_URL = "http://localhost:1234";
const DEFAULT_MODEL = "local-model";
function parseToolArguments(raw) {
    try {
        return JSON.parse(raw);
    }
    catch {
        return {};
    }
}
class LMStudioProvider {
    baseUrl;
    model;
    timeoutMs;
    constructor(opts) {
        this.baseUrl = opts?.baseUrl ?? process.env["LMSTUDIO_BASE_URL"] ?? DEFAULT_BASE_URL;
        this.model = opts?.model ?? process.env["LMSTUDIO_MODEL"] ?? DEFAULT_MODEL;
        this.timeoutMs = opts?.timeoutMs ?? 120_000;
    }
    openAIMessages(messages) {
        return messages.map((message) => ({
            role: (message.role === "system" || message.role === "user" || message.role === "assistant")
                ? message.role
                : "user",
            content: message.content,
        }));
    }
    async complete(opts) {
        const { messages, sessionId, tools } = opts;
        const body = {
            model: this.model,
            messages: this.openAIMessages(messages),
            stream: false,
        };
        if (tools?.length) {
            body.tools = tools.map((tool) => ({
                type: "function",
                function: {
                    name: tool.name,
                    description: tool.description,
                    parameters: tool.inputSchema,
                },
            }));
        }
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), this.timeoutMs);
        try {
            const res = await fetch(`${this.baseUrl}/v1/chat/completions`, {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                    ...(process.env["LMSTUDIO_API_KEY"]
                        ? { Authorization: `Bearer ${process.env["LMSTUDIO_API_KEY"]}` }
                        : {}),
                },
                body: JSON.stringify(body),
                signal: controller.signal,
            });
            clearTimeout(timer);
            if (!res.ok) {
                const text = await res.text().catch(() => "");
                throw new Error(`LM Studio /v1/chat/completions returned ${res.status}: ${text}`);
            }
            const json = (await res.json());
            const choice = json.choices[0];
            const assistant = choice?.message;
            const toolCalls = (assistant?.tool_calls ?? []).map((toolCall, index) => ({
                id: `lmstudio-tc-${Date.now()}-${index}`,
                sessionId: sessionId ?? "",
                toolName: toolCall.function.name,
                inputParams: parseToolArguments(toolCall.function.arguments),
                status: "success",
                calledAt: new Date(),
            }));
            return {
                message: assistant?.content ?? "",
                toolCalls,
                usage: json.usage
                    ? {
                        promptTokens: json.usage.prompt_tokens,
                        completionTokens: json.usage.completion_tokens,
                        totalTokens: json.usage.total_tokens,
                    }
                    : undefined,
            };
        }
        catch (err) {
            clearTimeout(timer);
            if (err instanceof Error && err.name === "AbortError") {
                throw new Error(`LM Studio request timed out after ${this.timeoutMs}ms`);
            }
            throw err;
        }
    }
}
exports.LMStudioProvider = LMStudioProvider;
//# sourceMappingURL=lmstudio.js.map