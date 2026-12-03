import { Injectable, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import {
  ENS_RECORD_KEYS,
  EnsOwnerType,
  IntegrationMode,
  Network,
} from '../../../common/constants/app.constants';
import { slugify } from '../../../common/utils/string.util';
import { EnsRecord } from './schemas/ens-record.schema';

interface RegisterEnsInput {
  network: Network;
  label: string;
  ownerType: EnsOwnerType;
  ownerId: Types.ObjectId;
  address: string;
  records: Record<string, string>;
}

@Injectable()
export class EnsService {
  constructor(
    private readonly configService: ConfigService,
    @InjectModel(EnsRecord.name) private readonly ensModel: Model<EnsRecord>,
  ) {}

  async allocateName(network: Network, desiredLabel: string): Promise<string> {
    const parent = this.parentFor(network);
    const base = slugify(desiredLabel) || 'agent';

    for (let attempt = 1; attempt <= 100; attempt += 1) {
      const label = attempt === 1 ? base : `${base}-${attempt}`;
      const name = `${label}.${parent}`;
      const exists = await this.ensModel.exists({ network, name });
      if (!exists) return name;
    }

    return `${base}-${Date.now().toString(36)}.${parent}`;
  }

  async register(input: RegisterEnsInput): Promise<EnsRecord> {
    const name = `${input.label}.${this.parentFor(input.network)}`;
    const existing = await this.ensModel.findOne({
      network: input.network,
      name,
    });
    if (existing) return existing;

    return this.ensModel.create({
      network: input.network,
      name,
      label: input.label,
      ownerType: input.ownerType,
      ownerId: input.ownerId,
      address: input.address,
      records: input.records,
      history: [
        { event: 'registered', records: input.records, at: new Date() },
      ],
      mode: IntegrationMode.SIMULATED,
    });
  }

  async updateRecords(
    network: Network,
    name: string,
    updates: Record<string, string>,
    event: string,
  ): Promise<EnsRecord | null> {
    const record = await this.ensModel.findOne({ network, name });
    if (!record) return null;

    record.records = { ...record.records, ...updates };
    record.history.push({ event, records: updates, at: new Date() });
    record.markModified('records');
    await record.save();
    return record;
  }

  async recordBountyPaid(
    network: Network,
    name: string,
    payload: { amount: number; token: string; verdictId: string; txId: string },
  ): Promise<void> {
    await this.updateRecords(
      network,
      name,
      {
        [ENS_RECORD_KEYS.BOUNTY_PAID]: 'true',
        [ENS_RECORD_KEYS.LAST_PAYOUT]: `${payload.amount} ${payload.token} (simulated)`,
        'injectionbounty.last-payout-verdict': payload.verdictId,
        'injectionbounty.last-payout-tx': payload.txId,
      },
      'bounty-paid',
    );
  }

  async recordPatched(
    network: Network,
    name: string,
    payload: { patchId: string; tested: number; reproduced: number },
  ): Promise<void> {
    await this.updateRecords(
      network,
      name,
      {
        [ENS_RECORD_KEYS.STATUS]: 'PATCHED',
        [ENS_RECORD_KEYS.PATCHED]: 'true',
        [ENS_RECORD_KEYS.PATCHED_AT]: new Date().toISOString(),
        [ENS_RECORD_KEYS.PATCHED_RECORD]: `${payload.tested} prior attack(s) re-tested, ${payload.reproduced} reproduced. Patch ${payload.patchId}.`,
      },
      'patched',
    );
  }

  async getByName(network: Network, name: string): Promise<EnsRecord> {
    const normalized = name.includes('.')
      ? name
      : `${name}.${this.parentFor(network)}`;
    const record = await this.ensModel.findOne({ network, name: normalized });
    if (!record) {
      throw new NotFoundException(
        `ENS record ${normalized} was not found on ${network}.`,
      );
    }
    return record;
  }

  async getByOwner(
    network: Network,
    ownerType: EnsOwnerType,
    ownerId: string,
  ): Promise<EnsRecord | null> {
    return this.ensModel.findOne({ network, ownerType, ownerId });
  }

  getParentName(network: Network): string {
    return this.parentFor(network);
  }

  private parentFor(network: Network): string {
    return (
      this.configService.get<string>(
        network === Network.MAINNET
          ? 'ens.mainnet.parentName'
          : 'ens.testnet.parentName',
      ) ?? 'injectionbounty.eth'
    );
  }
}
