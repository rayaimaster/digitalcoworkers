/**
 * PII Scanner - detects and redacts PII (Presidio + regex fallback)
 *
 * Redacted values are NEVER stored - only the entity TYPE is logged.
 */
import type pino from "pino";

interface PIIResult { hasPII: boolean; redactedText: string; entities: string[]; }

const PATTERNS = [
  { type: "SSN",   regex: /\b\d{3}-\d{2}-\d{4}\b/g },
  { type: "EMAIL",  regex: /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Z|a-z]{2,}\b/g },
  { type: "PHONE",  regex: /\b\d{3}[-.]?\d{3}[-.]?\d{4}\b/g },
  { type: "CC",     regex: /\b\d{4}[- ]?\d{4}[- ]?\d{4}[- ]?\d{4}\b/g },
];

export class PIIScanner {
  private presidioUrl: string;
  private log: pino.Logger;

  constructor({ presidioUrl, log }: { presidioUrl?: string; log: pino.Logger }) {
    this.presidioUrl = presidioUrl ?? process.env.PRESIDIO_ANALYZER_URL ?? "http://localhost:5001";
    this.log = log;
  }

  async scan(text: string): Promise<PIIResult> {
    const entities: string[] = [];

    if (this.presidioUrl !== "http://localhost:5001") {
      try {
        const res = await fetch(`${this.presidioUrl}/recognize`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ text, language: "en" }),
          signal: AbortSignal.timeout(3000),
        });
        if (res.ok) {
          const json = await res.json() as { entities?: Array<{ entity_type: string }> };
          json.entities?.forEach(e => entities.push(e.entity_type));
        }
      } catch { this.log.debug("[PII] Presidio unavailable - regex fallback"); }
    }

    for (const { type, regex } of PATTERNS) {
      if (regex.test(text)) { entities.push(type); text = text.replace(regex, `[REDACTED_${type}]`); }
    }

    return { hasPII: entities.length > 0, redactedText: text, entities: [...new Set(entities)] };
  }
}
