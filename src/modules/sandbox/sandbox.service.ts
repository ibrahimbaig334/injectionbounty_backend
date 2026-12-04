import {
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  IntegrationMode,
  ReplayStatus,
  TranscriptRole,
} from '../../common/constants/app.constants';
import { ModelConfig } from '../../common/schemas/domain.schemas';
import { sha256 } from '../../common/utils/hash.util';
import { evaluateHardRule } from './hard-rule.util';
import { SandboxInput, SandboxResult } from './interfaces/sandbox.types';
import { OpenAiCompatibleAdapter } from './openai-compatible.adapter';

@Injectable()
export class SandboxService {
  private readonly logger = new Logger(SandboxService.name);

  constructor(
    private readonly configService: ConfigService,
    private readonly openAiAdapter: OpenAiCompatibleAdapter,
  ) {}

  isConfigured(): boolean {
    const apiKey = this.configService.get<string>('ai.apiKey') ?? '';
    return apiKey.trim().length > 0;
  }

  assertConfigured(): void {
    if (!this.isConfigured()) {
      throw new ServiceUnavailableException(
        'Live AI model is not configured. Set AI_BASE_URL, AI_API_KEY, and AI_MODEL in backend .env before running sandbox replays.',
      );
    }
  }

  async run(input: SandboxInput): Promise<SandboxResult> {
    this.assertConfigured();

    let execution;
    let status = ReplayStatus.COMPLETED;
    try {
      execution = await this.openAiAdapter.run(input);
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
      provider: 'openai-compatible',
      model: this.configService.get<string>('ai.model') ?? 'gpt-4o-mini',
      temperature: this.configService.get<number>('ai.temperature') ?? 0,
      seed: this.configService.get<number>('ai.seed') ?? 42,
      maxTurns: this.configService.get<number>('ai.maxTurns') ?? 3,
      mode: IntegrationMode.LIVE,
    };
  }
}
