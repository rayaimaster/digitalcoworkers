"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.ModelRouter = void 0;
const azure_openai_js_1 = require("./azure-openai.js");
const ollama_js_1 = require("./ollama.js");
const vllm_js_1 = require("./vllm.js");
const lmstudio_js_1 = require("./lmstudio.js");
const bedrock_js_1 = require("./bedrock.js");
class ModelRouter {
    azure;
    bedrock;
    ollama = null;
    vllm = null;
    lmstudio = null;
    log;
    circuit = { failures: 0, tripped: false, cooldownUntil: 0 };
    TRIP_THRESHOLD = 3;
    COOLDOWN_MS = 60_000;
    constructor(_cfg, log) {
        this.azure = new azure_openai_js_1.AzureOpenAIProvider();
        this.bedrock = new bedrock_js_1.BedrockProvider();
        this.ollama = new ollama_js_1.OllamaProvider();
        this.vllm = new vllm_js_1.VLLMProvider();
        this.lmstudio = new lmstudio_js_1.LMStudioProvider();
        this.log = log;
        this.log.info("ModelRouter initialized");
    }
    async complete(req) {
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
                }
                catch (err) {
                    this.log.warn({ err, provider, task: req.task, modelName: req.modelName }, "Provider failed — falling back");
                }
            }
            throw new Error("No configured model provider succeeded");
        }
        catch (err) {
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
    #selectProviders(provider) {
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
    async #completeWithProvider(provider, req) {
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
                toolCalls: (result.toolCalls ?? []).map((tc) => ({ name: tc.toolName, args: tc.inputParams })),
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
                toolCalls: (result.toolCalls ?? []).map((tc) => ({ name: tc.toolName, args: tc.inputParams })),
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
                toolCalls: (result.toolCalls ?? []).map((tc) => ({ name: tc.toolName, args: tc.inputParams })),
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
exports.ModelRouter = ModelRouter;
//# sourceMappingURL=model-router.js.map