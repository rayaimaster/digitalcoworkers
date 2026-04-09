import { describe, expect, it, vi } from "vitest";
import pino from "pino";
import { ModelRouter } from "./model-router.js";

describe("ModelRouter", () => {
  it("routes lmstudio requests to the LM Studio provider", async () => {
    const router = new ModelRouter({}, pino({ enabled: false })) as unknown as {
      azure: { complete: any };
      lmstudio: { complete: any };
      complete: ModelRouter["complete"];
    };

    router.azure = {
      complete: vi.fn(async () => ({ message: "azure", toolCalls: [] })),
    };
    router.lmstudio = {
      complete: vi.fn(async () => ({ message: "lmstudio", toolCalls: [] })),
    };

    const result = await router.complete({
      task: "resolve",
      modelProvider: "lmstudio",
      messages: [{ role: "user", content: "What is the VPN status?" }],
    });

    expect(router.lmstudio.complete).toHaveBeenCalledOnce();
    expect(router.azure.complete).not.toHaveBeenCalled();
    expect(result.message).toBe("lmstudio");
  });

  it("accepts lm-studio as an alias for lmstudio", async () => {
    const router = new ModelRouter({}, pino({ enabled: false })) as unknown as {
      lmstudio: { complete: any };
      complete: ModelRouter["complete"];
    };

    router.lmstudio = {
      complete: vi.fn(async () => ({ message: "alias", toolCalls: [] })),
    };

    const result = await router.complete({
      task: "resolve",
      modelProvider: "lm-studio",
      messages: [{ role: "user", content: "Check VPN status" }],
    });

    expect(router.lmstudio.complete).toHaveBeenCalledOnce();
    expect(result.message).toBe("alias");
  });
});
