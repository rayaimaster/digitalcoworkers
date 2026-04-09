/**
 * PII Scanner - detects and redacts PII (Presidio + regex fallback)
 *
 * Redacted values are NEVER stored - only the entity TYPE is logged.
 */
import type pino from "pino";
interface PIIResult {
    hasPII: boolean;
    redactedText: string;
    entities: string[];
}
export declare class PIIScanner {
    private presidioUrl;
    private log;
    constructor({ presidioUrl, log }: {
        presidioUrl?: string;
        log: pino.Logger;
    });
    scan(text: string): Promise<PIIResult>;
}
export {};
//# sourceMappingURL=pii-scanner.d.ts.map