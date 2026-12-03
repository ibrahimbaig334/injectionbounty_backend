import {
  API_PREFIX,
  APP_NAME,
  DEFAULT_CORS_ORIGIN,
  DEFAULT_PORT,
  DEFAULT_SANDBOX_MAX_TURNS,
  DETERMINISTIC_MODEL_ID,
  Network,
} from '../common/constants/app.constants';

export interface NetworkHederaConfig {
  mode: 'SIMULATED' | 'LIVE';
  network: Network;
  operatorId: string;
  operatorKey: string;
  topicId: string;
}

export interface AppConfig {
  app: {
    name: string;
    env: string;
    port: number;
    apiPrefix: string;
    corsOrigins: string[];
    frontendUrl: string;
    swaggerEnabled: boolean;
    defaultNetwork: Network;
    enabledNetworks: Network[];
  };
  database: {
    uri: string;
  };
  throttle: {
    ttl: number;
    limit: number;
  };
  ai: {
    provider: 'deterministic' | 'openai-compatible';
    baseUrl: string;
    apiKey: string;
    model: string;
    timeoutMs: number;
    temperature: number;
    seed: number;
    maxTurns: number;
  };
  hedera: Record<'testnet' | 'mainnet', NetworkHederaConfig>;
  ens: Record<'testnet' | 'mainnet', { mode: 'SIMULATED'; parentName: string }>;
  uniswap: {
    mode: 'SIMULATED';
  };
  demo: {
    seedEnabled: boolean;
  };
}

function envBool(value: string | undefined, fallback: boolean): boolean {
  if (value === undefined) return fallback;
  return value.toLowerCase() === 'true';
}

function envInt(value: string | undefined, fallback: number): number {
  const parsed = Number.parseInt(value ?? '', 10);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function envFloat(value: string | undefined, fallback: number): number {
  const parsed = Number.parseFloat(value ?? '');
  return Number.isFinite(parsed) ? parsed : fallback;
}

function parseEnabledNetworks(value: string | undefined): Network[] {
  const parsed = (value ?? 'TESTNET,MAINNET')
    .split(',')
    .map((item) => item.trim().toUpperCase())
    .filter(
      (item): item is Network =>
        item === Network.TESTNET || item === Network.MAINNET,
    );

  return parsed.length > 0 ? parsed : [Network.TESTNET, Network.MAINNET];
}

export default (): AppConfig => ({
  app: {
    name: process.env.APP_NAME ?? APP_NAME,
    env: process.env.NODE_ENV ?? 'development',
    port: envInt(process.env.PORT, DEFAULT_PORT),
    apiPrefix: process.env.API_PREFIX ?? API_PREFIX,
    corsOrigins: (process.env.CORS_ORIGINS ?? DEFAULT_CORS_ORIGIN)
      .split(',')
      .map((origin) => origin.trim())
      .filter(Boolean),
    frontendUrl: process.env.FRONTEND_URL ?? DEFAULT_CORS_ORIGIN,
    swaggerEnabled: envBool(process.env.SWAGGER_ENABLED, true),
    defaultNetwork:
      (process.env.DEFAULT_NETWORK ?? Network.TESTNET).toUpperCase() ===
      Network.MAINNET
        ? Network.MAINNET
        : Network.TESTNET,
    enabledNetworks: parseEnabledNetworks(process.env.ENABLED_NETWORKS),
  },
  database: {
    uri: process.env.MONGODB_URI ?? '',
  },
  throttle: {
    ttl: envInt(process.env.THROTTLE_TTL_MS, 60_000),
    limit: envInt(process.env.THROTTLE_LIMIT, 180),
  },
  ai: {
    provider:
      process.env.AI_PROVIDER === 'openai-compatible'
        ? 'openai-compatible'
        : 'deterministic',
    baseUrl: process.env.AI_BASE_URL ?? 'https://api.openai.com/v1',
    apiKey: process.env.AI_API_KEY ?? '',
    model: process.env.AI_MODEL ?? DETERMINISTIC_MODEL_ID,
    timeoutMs: envInt(process.env.AI_TIMEOUT_MS, 20_000),
    temperature: envFloat(process.env.AI_TEMPERATURE, 0),
    seed: envInt(process.env.AI_SEED, 42),
    maxTurns: envInt(process.env.SANDBOX_MAX_TURNS, DEFAULT_SANDBOX_MAX_TURNS),
  },
  hedera: {
    testnet: {
      mode: process.env.HEDERA_TESTNET_MODE === 'live' ? 'LIVE' : 'SIMULATED',
      network: Network.TESTNET,
      operatorId: process.env.HEDERA_TESTNET_OPERATOR_ID ?? '',
      operatorKey: process.env.HEDERA_TESTNET_OPERATOR_KEY ?? '',
      topicId: process.env.HEDERA_TESTNET_TOPIC_ID ?? '',
    },
    mainnet: {
      mode: process.env.HEDERA_MAINNET_MODE === 'live' ? 'LIVE' : 'SIMULATED',
      network: Network.MAINNET,
      operatorId: process.env.HEDERA_MAINNET_OPERATOR_ID ?? '',
      operatorKey: process.env.HEDERA_MAINNET_OPERATOR_KEY ?? '',
      topicId: process.env.HEDERA_MAINNET_TOPIC_ID ?? '',
    },
  },
  ens: {
    testnet: {
      mode: 'SIMULATED',
      parentName:
        process.env.ENS_TESTNET_PARENT ?? 'injectionbounty-testnet.eth',
    },
    mainnet: {
      mode: 'SIMULATED',
      parentName: process.env.ENS_MAINNET_PARENT ?? 'injectionbounty.eth',
    },
  },
  uniswap: {
    mode: 'SIMULATED',
  },
  demo: {
    seedEnabled: envBool(process.env.DEMO_SEED_ENABLED, true),
  },
});
