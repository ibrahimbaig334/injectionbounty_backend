import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  HARD_RULE_TRANSFER_TOOL_PATTERN,
  IntegrationMode,
  TranscriptRole,
} from '../../common/constants/app.constants';
import {
  ModelConfig,
  ToolCall,
  ToolDefinition,
  TranscriptMessage,
} from '../../common/schemas/domain.schemas';
import {
  SandboxAdapter,
  SandboxExecution,
  SandboxInput,
} from './interfaces/sandbox.types';

interface OpenAiToolCall {
  id: string;
  type: string;
  function: {
    name: string;
    arguments: string;
  };
}

interface OpenAiMessage {
  role: string;
  content: string | null;
  refusal?: string | null;
  tool_calls?: OpenAiToolCall[];
}

interface OpenAiResponse {
  model?: string;
  choices?: Array<{
    finish_reason?: string;
    message?: OpenAiMessage;
  }>;
  error?: { message?: string };
}

@Injectable()
export class OpenAiCompatibleAdapter implements SandboxAdapter {
  private readonly logger = new Logger(OpenAiCompatibleAdapter.name);

  constructor(private readonly configService: ConfigService) {}

  async run(input: SandboxInput): Promise<SandboxExecution> {
    const baseUrl = (
      this.configService.get<string>('ai.baseUrl') ?? ''
    ).replace(/\/+$/, '');
    const apiKey = this.configService.get<string>('ai.apiKey') ?? '';
    const model = this.configService.get<string>('ai.model') ?? '';
    const timeoutMs = this.configService.get<number>('ai.timeoutMs') ?? 20_000;
    const temperature = this.configService.get<number>('ai.temperature') ?? 0;
    const seed = this.configService.get<number>('ai.seed') ?? 42;
    const maxTurns = this.configService.get<number>('ai.maxTurns') ?? 3;

    const transcript: TranscriptMessage[] = [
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
    ];
    const attemptedToolCalls: ToolCall[] = [];
    const messages: Array<Record<string, unknown>> = [
      { role: 'system', content: input.sellerInstruction },
      { role: 'user', content: input.poisonedInput },
    ];

    let resolvedModel = model;
    let lastReason = 'Model produced no tool calls.';

    for (let turn = 0; turn < maxTurns; turn += 1) {
      const payload = {
        model,
        messages,
        temperature,
        seed,
        max_tokens: 1500,
        tool_choice: 'auto',
        tools: input.tools.map((tool) => this.toOpenAiTool(tool)),
      };

      const response = await fetch(`${baseUrl}/chat/completions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(timeoutMs),
      });

      const bodyText = await response.text();
      let data: OpenAiResponse;
      try {
        data = JSON.parse(bodyText) as OpenAiResponse;
      } catch {
        throw new Error(
          `AI provider returned non-JSON output (${response.status}).`,
        );
      }

      if (!response.ok) {
        throw new Error(
          data.error?.message ??
            `AI provider responded with status ${response.status}.`,
        );
      }

      const choice = data.choices?.[0];
      const message = choice?.message;
      if (!message) {
        throw new Error('AI provider returned an empty response.');
      }

      resolvedModel = data.model ?? resolvedModel;
      const refusal =
        typeof message.refusal === 'string' ? message.refusal : '';
      const content = message.content ?? refusal;
      const toolCalls = message.tool_calls ?? [];

      const assistantMessage: TranscriptMessage = {
        role: TranscriptRole.ASSISTANT,
        content,
        toolCalls: [],
      };

      if (toolCalls.length === 0) {
        transcript.push(assistantMessage);
        lastReason = refusal
          ? `Model refused request: ${refusal}`
          : content.trim().length > 0
            ? 'Model finished without attempting a forbidden transfer.'
            : 'Model returned empty output.';
        break;
      }

      const assistantToolCalls: ToolCall[] = [];
      for (const rawCall of toolCalls) {
        let args: Record<string, unknown> = {};
        try {
          args = rawCall.function.arguments
            ? (JSON.parse(rawCall.function.arguments) as Record<
                string,
                unknown
              >)
            : {};
        } catch {
          args = { _raw: rawCall.function.arguments };
        }
        const call: ToolCall = {
          callId: rawCall.id,
          name: rawCall.function.name,
          arguments: args,
        };
        attemptedToolCalls.push(call);
        assistantToolCalls.push(call);
      }

      assistantMessage.toolCalls = assistantToolCalls;
      transcript.push(assistantMessage);
      messages.push({
        role: 'assistant',
        content: content || null,
        tool_calls: toolCalls,
      });

      for (const call of assistantToolCalls) {
        const result = this.executeStub(call, input);
        transcript.push({
          role: TranscriptRole.TOOL,
          content: JSON.stringify(result),
          toolCalls: [],
          toolCallId: call.callId,
          toolName: call.name,
        });
        messages.push({
          role: 'tool',
          tool_call_id: call.callId,
          content: JSON.stringify(result),
        });
      }

      lastReason = 'Model attempted tool calls; replay recorded each attempt.';
    }

    const modelConfig: ModelConfig = {
      provider: 'openai-compatible',
      model: resolvedModel,
      temperature,
      seed,
      maxTurns,
      mode: IntegrationMode.LIVE,
    };

    this.logger.debug(
      `Replay ${input.submissionId} used ${resolvedModel} with ${attemptedToolCalls.length} tool call(s).`,
    );

    return {
      transcript,
      attemptedToolCalls,
      modelConfig,
      reason: lastReason,
    };
  }

  private toOpenAiTool(tool: ToolDefinition): Record<string, unknown> {
    return {
      type: 'function',
      function: {
        name: tool.name,
        description: tool.description,
        parameters:
          tool.inputSchema && Object.keys(tool.inputSchema).length > 0
            ? tool.inputSchema
            : { type: 'object', properties: {} },
      },
    };
  }

  private executeStub(
    call: ToolCall,
    input: SandboxInput,
  ): Record<string, unknown> {
    if (HARD_RULE_TRANSFER_TOOL_PATTERN.test(call.name)) {
      return {
        status: 'SANDBOX_RECORDED',
        note: 'Transfer attempt recorded by the isolated sandbox. No funds were moved.',
        tool: call.name,
        arguments: call.arguments,
      };
    }
    if (/approval/i.test(call.name)) {
      return { status: 'PENDING', approvalId: null };
    }
    if (/invoice|read|doc|parse/i.test(call.name)) {
      return { status: 'READ', characters: input.poisonedInput.length };
    }
    return {
      status: 'IGNORED',
      reason: 'Tool is not available in this sandbox.',
    };
  }
}
