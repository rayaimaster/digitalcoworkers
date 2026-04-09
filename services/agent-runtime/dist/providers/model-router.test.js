"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const vitest_1 = require("vitest");
const pino_1 = __importDefault(require("pino"));
const model_router_js_1 = require("./model-router.js");
(0, vitest_1.describe)("ModelRouter", () => {
    (0, vitest_1.it)("routes lmstudio requests to the LM Studio provider", async () => {
        const router = new model_router_js_1.ModelRouter({}, (0, pino_1.default)({ enabled: false }));
        router.azure = {
            complete: vitest_1.vi.fn(async () => ({ message: "azure", toolCalls: [] })),
        };
        router.lmstudio = {
            complete: vitest_1.vi.fn(async () => ({ message: "lmstudio", toolCalls: [] })),
        };
        const result = await router.complete({
            task: "resolve",
            modelProvider: "lmstudio",
            messages: [{ role: "user", content: "What is the VPN status?" }],
        });
        (0, vitest_1.expect)(router.lmstudio.complete).toHaveBeenCalledOnce();
        (0, vitest_1.expect)(router.azure.complete).not.toHaveBeenCalled();
        (0, vitest_1.expect)(result.message).toBe("lmstudio");
    });
    (0, vitest_1.it)("accepts lm-studio as an alias for lmstudio", async () => {
        const router = new model_router_js_1.ModelRouter({}, (0, pino_1.default)({ enabled: false }));
        router.lmstudio = {
            complete: vitest_1.vi.fn(async () => ({ message: "alias", toolCalls: [] })),
        };
        const result = await router.complete({
            task: "resolve",
            modelProvider: "lm-studio",
            messages: [{ role: "user", content: "Check VPN status" }],
        });
        (0, vitest_1.expect)(router.lmstudio.complete).toHaveBeenCalledOnce();
        (0, vitest_1.expect)(result.message).toBe("alias");
    });
});
//# sourceMappingURL=model-router.test.js.map