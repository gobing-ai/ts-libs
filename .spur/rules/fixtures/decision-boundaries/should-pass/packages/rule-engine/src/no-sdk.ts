// should-pass fixture (no-typesafe-sdk-import-outside-ai-decision) — compliant: the neutral
// decision contract, no vendor SDK.
import type { DecisionProvider } from '@gobing-ai/ts-ai-decision';

export const name: DecisionProvider['name'] = 'rule-engine';
