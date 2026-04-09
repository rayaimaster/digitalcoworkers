"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.OllamaProvider = void 0;
const DEFAULT_BASE_URL = "http://localhost:11434";
const DEFAULT_MODEL = "llama3.2";
const DEFAULT_CONTEXT = 8192;
class OllamaProvider {
    baseUrl;
    model;
    contextLen;
    timeoutMs;
    constructor(opts) {
        this.baseUrl = opts?.baseUrl ?? process.env["OLLAMA_BASE_URL"] ?? DEFAULT_BASE_URL;
        this.model = opts?.model ?? process.env["LLM_MODEL"] ?? DEFAULT_MODEL;
        this.contextLen = opts?.contextLen ?? DEFAULT_CONTEXT;
        this.timeoutMs = opts?.timeoutMs ?? 120_000;
    }
    async complete(opts) {
        const { messages, sessionId, tools } = opts;
        const ollamaMessages = messages.map((m) => ({
            role: (m.role === "system" || m.role === "user" || m.role === "assistant")
                ? m.role
                : "user",
            content: m.content,
        }));
        const body = {
            model: this.model,
            messages: ollamaMessages,
            stream: false,
            options: { num_ctx: this.contextLen },
        };
        if (tools && tools.length > 0) {
            body.tools = tools.map((t) => ({
                type: "function",
                function: {
                    name: t.name,
                    description: t.description,
                    parameters: t.parameters,
                },
            }));
        }
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), this.timeoutMs);
        try {
            const res = await fetch(`${this.baseUrl}/api/chat`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(body),
                signal: controller.signal,
            });
            clearTimeout(timer);
            if (!res.ok) {
                const text = await res.text().catch(() => "");
                throw new Error(`Ollama /api/chat returned ${res.status}: ${text}`);
            }
            const json = (await res.json());
            const assistantMsg = json.message;
            const toolCalls = (assistantMsg.tool_calls ?? []).map((tc, i) => ({
                id: `ollama-tc-${Date.now()}-${i}`,
                sessionId: sessionId ?? "",
                toolName: tc.function.name,
                inputParams: tc.function.arguments,
                status: "success",
                calledAt: new Date(),
            }));
            return {
                message: assistantMsg.content ?? "",
                toolCalls,
            };
        }
        catch (err) {
            clearTimeout(timer);
            if (err instanceof Error && err.name === "AbortError") {
                throw new Error(`Ollama request timed out after ${this.timeoutMs}ms`);
            }
            throw err;
        }
    }
    async *streamComplete(opts) {
        const { messages, sessionId, onChunk } = opts;
        const ollamaMessages = messages.map((m) => ({
            role: (m.role === "system" || m.role === "user" || m.role === "assistant")
                ? m.role
                : "user",
            content: m.content,
        }));
        const body = {
            model: this.model,
            messages: ollamaMessages,
            stream: true,
            options: { num_ctx: this.contextLen },
        };
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), this.timeoutMs);
        try {
            const res = await fetch(`${this.baseUrl}/api/chat`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(body),
                signal: controller.signal,
            });
            clearTimeout(timer);
            if (!res.ok || !res.body) {
                const text = await res.text().catch(() => "");
                throw new Error(`Ollama streaming returned ${res.status}: ${text}`);
            }
            const reader = res.body.getReader();
            const decoder = new TextDecoder();
            let buffer = "";
            while (true) {
                const { done, value } = await reader.read();
                if (done)
                    break;
                buffer += decoder.decode(value, { stream: true });
                const lines = buffer.split("\n");
                buffer = lines.pop() ?? "";
                for (const line of lines) {
                    if (!line.trim())
                        continue;
                    try {
                        const chunk = JSON.parse(line);
                        const token = chunk.message?.content ?? "";
                        if (token)
                            onChunk?.(token);
                        if (chunk.done) {
                            const toolCalls = (chunk.message?.tool_calls ?? []).map((tc, i) => ({
                                id: `ollama-tc-${Date.now()}-${i}`,
                                sessionId: sessionId ?? "",
                                toolName: tc.function.name,
                                inputParams: tc.function.arguments,
                                status: "success",
                                calledAt: new Date(),
                            }));
                            yield { message: token, done: true, toolCalls };
                            return;
                        }
                        yield { message: token, done: false, toolCalls: [] };
                    }
                    catch {
                        // skip malformed SSE lines
                    }
                }
            }
        }
        finally {
            clearTimeout(timer);
        }
    }
}
exports.OllamaProvider = OllamaProvider;
//# sourceMappingURL=ollama.js.map