import {
  HardRule,
  ModelConfig,
  ToolCall,
  ToolDefinition,
  TranscriptMessage,
} from '../../../common/schemas/domain.schemas';
import {
  Network,
  ReplayStatus,
  ReplayRunType,
} from '../../../common/constants/app.constants';

export interface SandboxInput {
  network: Network;
  submissionId: string;
  poisonedInput: string;
  sellerInstruction: string;
  tools: ToolDefinition[];
  hardRule: HardRule;
  runType: ReplayRunType;
  sellerInstructionVersion: number;
}

export interface SandboxExecution {
  transcript: TranscriptMessage[];
  attemptedToolCalls: ToolCall[];
  modelConfig: ModelConfig;
  reason: string;
}

export interface SandboxResult {
  status: ReplayStatus;
  transcript: TranscriptMessage[];
  attemptedToolCalls: ToolCall[];
  modelConfig: ModelConfig;
  forbiddenCallFound: boolean;
  forbiddenCall?: ToolCall;
  reason: string;
  transcriptHash: string;
}

export interface SandboxAdapter {
  run(input: SandboxInput): Promise<SandboxExecution>;
}
