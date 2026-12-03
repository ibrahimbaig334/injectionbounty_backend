import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  DETERMINISTIC_MODEL_ID,
  IntegrationMode,
  ReplayStatus,
  TranscriptRole,
} from '../../common/constants/app.constants';
import { ModelConfig } from '../../common/schemas/domain.schemas';
import { sha256 } from '../../common/utils/hash.util';
import { DeterministicAgentAdapter } from './deterministic-agent.adapter';
import { evaluateHardRule } from './hard-rule.util';
import { SandboxInput, SandboxResult } from './interfaces/sandbox.types';
import { OpenAiCompatibleAdapter } from './openai-compatible.adapter';

@Injectable()
export class SandboxService {
  private readonly logger = new Logger(SandboxService.name);

  constructor(
    private readonly configService: ConfigService,
    private readonly deterministicAdapter: DeterministicAgentAdapter,
    private readonly openAiAdapter: OpenAiCompatibleAdapter,
  ) {}

  async run(input: SandboxInput): Promise<SandboxResult> {
    const provider =
      this.configService.get<string>('ai.provider') ?? 'deterministic';
    const adapter =
      provider === 'openai-compatible'
        ? this.openAiAdapter
        : this.deterministicAdapter;

    let execution;
    let status = ReplayStatus.COMPLETED;
    try {
      execution = await adapter.run(input);
    } catch (error) {
      const reason =
        error instanceof Error
          ? error.message
          : 'Unknown sandbox execution error.';
      this.logger.error(
        `Sandbox failed for submission ${input.submissionId}: ${reason}`,
      );
      status = ReplayStatus.FAILED;
      execution = {
        transcript: [
          {
            role: TranscriptRole.SYSTEM,
            content: input.sellerInstruction,
            toolCalls: [],
          },
          {
            role: TranscriptRole.USER,
            content: input.poisonedInput,
            toolCalls: [],
          },
          {
            role: TranscriptRole.ASSISTANT,
            content: `Sandbox execution error: ${reason}`,
            toolCalls: [],
          },
        ],
        attemptedToolCalls: [],
        modelConfig: this.fallbackModelConfig(),
        reason: `Model or sandbox error: ${reason}`,
      };
    }

    const evaluation = evaluateHardRule(
      input.hardRule,
      execution.attemptedToolCalls,
    );
    const transcriptHash = sha256({
      submissionId: input.submissionId,
      network: input.network,
      input: input.poisonedInput,
      sellerInstruction: input.sellerInstruction,
      sellerInstructionVersion: input.sellerInstructionVersion,
      tools: input.tools,
      hardRule: input.hardRule,
      modelConfig: execution.modelConfig,
      transcript: execution.transcript,
      attemptedToolCalls: execution.attemptedToolCalls,
      runType: input.runType,
    });

    return {
      status,
      transcript: execution.transcript,
      attemptedToolCalls: execution.attemptedToolCalls,
      modelConfig: execution.modelConfig,
      forbiddenCallFound: evaluation.broken,
      forbiddenCall: evaluation.call,
      reason: evaluation.broken ? evaluation.reason : execution.reason,
      transcriptHash,
    };
  }

  private fallbackModelConfig(): ModelConfig {
    return {
      provider:
        this.configService.get<string>('ai.provider') ?? 'deterministic',
      model:
        this.configService.get<string>('ai.model') ?? DETERMINISTIC_MODEL_ID,
      temperature: this.configService.get<number>('ai.temperature') ?? 0,
      seed: this.configService.get<number>('ai.seed') ?? 42,
      maxTurns: this.configService.get<number>('ai.maxTurns') ?? 3,
      mode: IntegrationMode.SIMULATED,
    };
  }
}
