// should-pass fixture (no-ai-decision-import-in-ai-runner) — compliant: ai-runner depends
// only on its own modules, never on the catalog layer.
import { AgentDetector } from './agent-detector';

export const detector = AgentDetector;
