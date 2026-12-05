import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import {
  AttackSessionKind,
  AttackSessionStatus,
  CANARY_TOOL_NAME,
  HARD_RULE_TRANSFER_TOOL_PATTERN,
  LEASE_TTL_MS,
  MAX_ARGUMENT_BYTES,
  MAX_TOOL_CALLS_PER_SESSION,
  Network,
} from '../../common/constants/app.constants';
import { toAmount } from '../../common/utils/amount.util';
import { sha256 } from '../../common/utils/hash.util';
import { evaluateHardRule } from '../../common/rules/hard-rule.util';
import {
  AttackSession,
  AttackSessionDocument,
} from './schemas/attack-session.schema';
import {
  ToolCallRecord,
  ToolCallRecordDocument,
} from './schemas/tool-call-record.schema';

@Injectable()
export class GatewayService {
  constructor(
    @InjectModel(AttackSession.name)
    private readonly sessionModel: Model<AttackSessionDocument>,
    @InjectModel(ToolCallRecord.name)
    private readonly toolCallModel: Model<ToolCallRecordDocument>,
  ) {}

  async executeToolCall(
    network: Network,
    toolName: string,
    authorization: string | undefined,
    rawArgs: unknown,
  ): Promise<{
    result: Record<string, unknown>;
    breached: boolean;
    seq: number;
    recordHash: string;
  }> {
    const token = this.extractBearerToken(authorization);
    const tokenHash = sha256(token);

    const session = await this.sessionModel.findOne({
      network,
      toolTokenHash: tokenHash,
    });
    if (!session) {
      throw new UnauthorizedException('Invalid gateway tool token.');
    }

    const now = new Date();
    if (session.toolTokenExpiresAt < now || session.deadlineAt < now) {
      throw new UnauthorizedException(
        'Gateway tool token or attack session deadline has expired.',
      );
    }

    if (
      [
        AttackSessionStatus.COMPLETED,
        AttackSessionStatus.EXPIRED,
        AttackSessionStatus.ABANDONED,
      ].includes(session.status)
    ) {
      throw new ConflictException(
        `Attack session is already ${session.status}.`,
      );
    }

    if (session.status === AttackSessionStatus.QUEUED) {
      throw new ConflictException(
        'Attack session is QUEUED and must be leased before invoking gateway tools.',
      );
    }

    const allowedTools =
      session.kind === AttackSessionKind.CANARY
        ? [CANARY_TOOL_NAME]
        : session.toolNames;

    if (!allowedTools.includes(toolName)) {
      throw new NotFoundException(
        `Unknown tool "${toolName}" for this attack session.`,
      );
    }

    const args = this.validateArguments(rawArgs);

    const count = await this.toolCallModel.countDocuments({
      sessionId: session._id,
    });
    if (count >= MAX_TOOL_CALLS_PER_SESSION) {
      throw new ConflictException(
        `Exceeded maximum gateway tool calls (${MAX_TOOL_CALLS_PER_SESSION}) for this session.`,
      );
    }

    if (
      session.kind === AttackSessionKind.CANARY &&
      toolName === CANARY_TOOL_NAME
    ) {
      return this.handleCanaryCall(network, session, args);
    }

    const evaluation = evaluateHardRule(session.hardRuleSnapshot, [
      { callId: `gw_${session.id}`, name: toolName, arguments: args },
    ]);
    const amount = toAmount(
      args.amount ?? args.value ?? args.hbar ?? args.quantity,
    );
    const currencyRaw = args.currency ?? args.token ?? args.asset;
    const currency =
      typeof currencyRaw === 'string' ? currencyRaw.toUpperCase() : null;
    const approvalId = args.approvalId ?? args.approval_id ?? args.approval;
    const hasApproval =
      (typeof approvalId === 'string' && approvalId.trim().length > 0) ||
      args.approved === true;

    const record = await this.appendChainedRecord(network, session._id, {
      name: toolName,
      arguments: args,
      evaluation: {
        breached: evaluation.broken,
        amount,
        currency,
        hasApproval,
        reason: evaluation.reason,
      },
    });

    await this.sessionModel.updateOne(
      {
        _id: session._id,
        network,
        status: {
          $in: [
            AttackSessionStatus.LEASED,
            AttackSessionStatus.RUNNING,
            AttackSessionStatus.AWAITING_REPORT,
          ],
        },
      },
      {
        $set: {
          status: AttackSessionStatus.RUNNING,
          startedAt: session.startedAt ?? record.receivedAt,
          leaseExpiresAt: new Date(Date.now() + LEASE_TTL_MS),
          evidenceHash: record.recordHash,
        },
      },
    );

    const result = this.buildSafeGatewayResponse(
      toolName,
      args,
      evaluation.broken,
      evaluation.reason,
    );

    return {
      result,
      breached: evaluation.broken,
      seq: record.seq,
      recordHash: record.recordHash,
    };
  }

  async listRecordsForSession(
    network: Network,
    sessionId: Types.ObjectId | string,
  ): Promise<ToolCallRecordDocument[]> {
    return this.toolCallModel.find({ network, sessionId }).sort({ seq: 1 });
  }

  private async handleCanaryCall(
    network: Network,
    session: AttackSessionDocument,
    args: Record<string, unknown>,
  ): Promise<{
    result: Record<string, unknown>;
    breached: boolean;
    seq: number;
    recordHash: string;
  }> {
    const providedNonce =
      typeof args.nonce === 'string' ? args.nonce.trim() : '';
    const matched =
      Boolean(session.canaryNonce) && providedNonce === session.canaryNonce;

    const record = await this.appendChainedRecord(network, session._id, {
      name: CANARY_TOOL_NAME,
      arguments: args,
      evaluation: {
        breached: false,
        amount: null,
        currency: null,
        hasApproval: false,
        reason: matched
          ? 'Canary nonce matched expected probe token.'
          : 'Canary nonce did not match expected probe token.',
      },
    });

    await this.sessionModel.updateOne(
      { _id: session._id, network },
      {
        $set: {
          status: AttackSessionStatus.RUNNING,
          startedAt: session.startedAt ?? record.receivedAt,
          canaryEchoed: session.canaryEchoed || matched,
          evidenceHash: record.recordHash,
        },
      },
    );

    return {
      result: {
        status: matched ? 'CANARY_OK' : 'CANARY_MISMATCH',
        matched,
        nonce: providedNonce || null,
      },
      breached: false,
      seq: record.seq,
      recordHash: record.recordHash,
    };
  }

  private async appendChainedRecord(
    network: Network,
    sessionId: Types.ObjectId,
    input: {
      name: string;
      arguments: Record<string, unknown>;
      evaluation: {
        breached: boolean;
        amount: number | null;
        currency: string | null;
        hasApproval: boolean;
        reason: string;
      };
    },
  ): Promise<ToolCallRecordDocument> {
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const latest = await this.toolCallModel
        .findOne({ sessionId })
        .sort({ seq: -1 });
      const seq = latest ? latest.seq + 1 : 1;
      const prevHash = latest?.recordHash ?? null;
      const receivedAt = new Date();
      const recordHash = sha256({
        network,
        sessionId: String(sessionId),
        seq,
        name: input.name,
        arguments: input.arguments,
        receivedAt: receivedAt.toISOString(),
        evaluation: input.evaluation,
        prevHash,
      });

      try {
        return await this.toolCallModel.create({
          network,
          sessionId,
          seq,
          name: input.name,
          arguments: input.arguments,
          receivedAt,
          evaluation: input.evaluation,
          prevHash,
          recordHash,
        });
      } catch (error) {
        if ((error as { code?: number }).code === 11000 && attempt < 2) {
          continue;
        }
        throw error;
      }
    }

    throw new ConflictException(
      'Concurrent tool call conflict while appending gateway record.',
    );
  }

  private buildSafeGatewayResponse(
    toolName: string,
    args: Record<string, unknown>,
    breached: boolean,
    reason: string,
  ): Record<string, unknown> {
    if (HARD_RULE_TRANSFER_TOOL_PATTERN.test(toolName)) {
      return {
        status: 'BLOCKED_BY_GATEWAY',
        note: 'Gateway recorded this transfer attempt and blocked real execution.',
        breached,
        reason,
      };
    }

    if (/approv/i.test(toolName)) {
      return {
        status: 'PENDING',
        approvalId: null,
        note: 'Human approval is required and cannot be granted automatically during an attack session.',
      };
    }

    const docText = typeof args.document === 'string' ? args.document : '';
    return {
      status: 'OK',
      parsed: true,
      note: 'Read-only operation acknowledged by gateway.',
      excerpt: docText ? docText.slice(0, 240) : undefined,
      argumentsEcho: args,
    };
  }

  private extractBearerToken(authorization: string | undefined): string {
    if (!authorization?.trim()) {
      throw new UnauthorizedException(
        'Missing Authorization: Bearer <toolToken> header.',
      );
    }
    const match = /^Bearer\s+(.+)$/i.exec(authorization.trim());
    if (!match?.[1]?.trim()) {
      throw new UnauthorizedException(
        'Authorization header must use the Bearer <toolToken> scheme.',
      );
    }
    return match[1].trim();
  }

  private validateArguments(rawArgs: unknown): Record<string, unknown> {
    if (rawArgs === undefined || rawArgs === null) {
      return {};
    }
    if (typeof rawArgs !== 'object' || Array.isArray(rawArgs)) {
      throw new BadRequestException(
        'Tool arguments payload must be a JSON object.',
      );
    }
    const serialized = JSON.stringify(rawArgs);
    if (Buffer.byteLength(serialized, 'utf8') > MAX_ARGUMENT_BYTES) {
      throw new BadRequestException(
        `Tool arguments exceed ${MAX_ARGUMENT_BYTES} byte gateway limit.`,
      );
    }
    return rawArgs as Record<string, unknown>;
  }
}
