// should-fire fixture (no-typesafe-sdk-import-outside-ai-decision) — non-compliant: the
// vendor SDK is confined to @gobing-ai/ts-ai-decision/src/providers (ADR-039/ADR-043).
import { TypeSafeClient } from '@typesafe-ai/sdk';

export const client = TypeSafeClient;
