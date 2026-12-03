// should-fire fixture (no-ai-decision-import-in-ai-runner) — non-compliant: ai-runner
// imports the catalog layer, which sits above it (ADR-043).
import { DecisionMakerRegistry } from '@gobing-ai/ts-ai-decision';

export const catalogLayer = DecisionMakerRegistry;
