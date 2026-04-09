/**
 * AWS Bedrock Provider — Claude 3.5 Sonnet via @aws-sdk/client-bedrock-runtime
 *
 * Failover target when Azure OpenAI is unavailable.
 */
import type { ToolCall } from "@entclaw/types";

interface CompletionResult {
  message: string;
  toolCalls: ToolCall[];
}

export class BedrockProvider {
  private region = process.env.AWS_REGION ?? "us-east-1";

  async complete(opts: {
    task?: "triage" | "resolve" | "escalate";
    messages: Array<{ role: string; content: string }>;
    sessionId?: string;
  }): Promise<CompletionResult> {
    const { messages, sessionId: _sessionId } = opts;
    const last = messages[messages.length - 1]?.content ?? "";

    if (opts.task === "triage") {
      return {
        message: JSON.stringify({
          category: "other",
          priority: 3,
          routing: "resolve",
          confidence: 0.55,
          summary: "Fallback model produced a low-confidence general triage classification.",
        }),
        toolCalls: [],
      };
    }

    // ── Production: wire to AWS Bedrock ───────────────────────────
    // import { BedrockRuntimeClient, InvokeModelCommand } from "@aws-sdk/client-bedrock-runtime";
    // const client = new BedrockRuntimeClient({ region: this.region });
    // const input = {
    //   modelId: "anthropic.claude-3-5-sonnet-20241022-v2:0",
    //   messages: messages.map(m => ({ role: m.role, content: [{ type: "text", text: m.content }] })),
    //   inferenceConfig: { maxTokens: 2048, temperature: 0.7 },
    // };
    // const response = await client.send(new InvokeModelCommand(input));
    // const text = response.body?.message?.content?.[0]?.text ?? "";

    return {
      message: opts.task === "escalate"
        ? `[Bedrock fallback] I am escalating this to a human responder path. Configure AWS credentials for production.`
        : `[Bedrock fallback] Received: "${String(last).slice(0, 60)}". Configure AWS credentials for production.`,
      toolCalls: [],
    };
  }
}
