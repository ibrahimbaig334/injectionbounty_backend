import {
  API_PREFIX,
  APP_NAME,
  DEFAULT_AI_BASE_URL,
  DEFAULT_AI_MODEL,
  DEFAULT_AI_SEED,
  DEFAULT_AI_TEMPERATURE,
  DEFAULT_AI_TIMEOUT_MS,
  DEFAULT_CORS_ORIGIN,
  DEFAULT_PORT,
  DEFAULT_SANDBOX_MAX_TURNS,
  DEFAULT_THROTTLE_LIMIT,
  DEFAULT_THROTTLE_TTL_MS,
  ETHEREUM_CHAIN_CONFIG,
  HEDERA_CHAIN_CONFIG,
  NETWORKS,
  Network,
  SWAGGER_ENABLED,
} from '../common/constants/app.constants';

export interface NetworkHederaConfig {
  network: Network;
  operatorId: string;
  operatorKey: string;
  escrowAccountId: string;
  topicId: string;
  mirrorNodeUrl: string;
  rpcUrl: string;
  explorerUrl: string;
}

export interface NetworkEnsConfig {
  network: Network;
  rpcUrl: string;
  privateKey: string;
  parentName: string;
  registryAddress: string;
  resolverAddress: string;
  explorerUrl: string;
}

export interface NetworkUniswapConfig {
  network: Network;
  rpcUrl: string;
  privateKey: string;
  routerAddress: string;
  quoterAddress: string;
  wethAddress: string;
  usdcAddress: string;
  explorerUrl: string;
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
    provider: 'openai-compatible';
    baseUrl: string;
    apiKey: string;
    model: string;
    timeoutMs: number;
    temperature: number;
    seed: number;
    maxTurns: number;
  };
  hedera: Record<'testnet' | 'mainnet', NetworkHederaConfig>;
  ens: Record<'testnet' | 'mainnet', NetworkEnsConfig>;
  uniswap: Record<'testnet' | 'mainnet', NetworkUniswapConfig>;
  demo: {
    testnetSellerAccountId: string;
    testnetSellerKey: string;
    testnetHunterAccountId: string;
    testnetHunterKey: string;
  };
}

function envInt(value: string | undefined, fallback: number): number {
  const parsed = Number.parseInt(value ?? '', 10);
  return Number.isFinite(parsed) ? parsed : fallback;
}

export default (): AppConfig => {
  const testnetOpId = process.env.HEDERA_TESTNET_OPERATOR_ID ?? '';
  const mainnetOpId = process.env.HEDERA_MAINNET_OPERATOR_ID ?? '';

  return {
    app: {
      name: APP_NAME,
      env: process.env.NODE_ENV ?? 'development',
      port: envInt(process.env.PORT, DEFAULT_PORT),
      apiPrefix: API_PREFIX,
      corsOrigins: (process.env.CORS_ORIGINS ?? DEFAULT_CORS_ORIGIN)
        .split(',')
        .map((origin) => origin.trim().replace(/\/+$/, ''))
        .filter(Boolean),
      frontendUrl: process.env.FRONTEND_URL ?? DEFAULT_CORS_ORIGIN,
      swaggerEnabled: SWAGGER_ENABLED,
      defaultNetwork: Network.TESTNET,
      enabledNetworks: NETWORKS,
    },
    database: {
      uri: process.env.MONGODB_URI ?? '',
    },
    throttle: {
      ttl: DEFAULT_THROTTLE_TTL_MS,
      limit: DEFAULT_THROTTLE_LIMIT,
    },
    ai: {
      provider: 'openai-compatible',
      baseUrl: process.env.AI_BASE_URL || DEFAULT_AI_BASE_URL,
      apiKey: process.env.AI_API_KEY ?? '',
      model: process.env.AI_MODEL || DEFAULT_AI_MODEL,
      timeoutMs: DEFAULT_AI_TIMEOUT_MS,
      temperature: DEFAULT_AI_TEMPERATURE,
      seed: DEFAULT_AI_SEED,
      maxTurns: DEFAULT_SANDBOX_MAX_TURNS,
    },
    hedera: {
      testnet: {
        network: Network.TESTNET,
        operatorId: testnetOpId,
        operatorKey: process.env.HEDERA_TESTNET_OPERATOR_KEY ?? '',
        escrowAccountId: testnetOpId,
        topicId: process.env.HEDERA_TESTNET_TOPIC_ID ?? '',
        mirrorNodeUrl: HEDERA_CHAIN_CONFIG[Network.TESTNET].mirrorNodeUrl,
        rpcUrl: HEDERA_CHAIN_CONFIG[Network.TESTNET].rpcUrl,
        explorerUrl: HEDERA_CHAIN_CONFIG[Network.TESTNET].explorerUrl,
      },
      mainnet: {
        network: Network.MAINNET,
        operatorId: mainnetOpId,
        operatorKey: process.env.HEDERA_MAINNET_OPERATOR_KEY ?? '',
        escrowAccountId: mainnetOpId,
        topicId: process.env.HEDERA_MAINNET_TOPIC_ID ?? '',
        mirrorNodeUrl: HEDERA_CHAIN_CONFIG[Network.MAINNET].mirrorNodeUrl,
        rpcUrl: HEDERA_CHAIN_CONFIG[Network.MAINNET].rpcUrl,
        explorerUrl: HEDERA_CHAIN_CONFIG[Network.MAINNET].explorerUrl,
      },
    },
    ens: {
      testnet: {
        network: Network.TESTNET,
        rpcUrl: process.env.ENS_TESTNET_RPC_URL ?? '',
        privateKey: process.env.ENS_TESTNET_PRIVATE_KEY ?? '',
        parentName: process.env.ENS_TESTNET_PARENT ?? '',
        registryAddress: ETHEREUM_CHAIN_CONFIG[Network.TESTNET].ensRegistry,
        resolverAddress: process.env.ENS_TESTNET_RESOLVER ?? '',
        explorerUrl: ETHEREUM_CHAIN_CONFIG[Network.TESTNET].explorerUrl,
      },
      mainnet: {
        network: Network.MAINNET,
        rpcUrl: process.env.ENS_MAINNET_RPC_URL ?? '',
        privateKey: process.env.ENS_MAINNET_PRIVATE_KEY ?? '',
        parentName: process.env.ENS_MAINNET_PARENT ?? '',
        registryAddress: ETHEREUM_CHAIN_CONFIG[Network.MAINNET].ensRegistry,
        resolverAddress: process.env.ENS_MAINNET_RESOLVER ?? '',
        explorerUrl: ETHEREUM_CHAIN_CONFIG[Network.MAINNET].explorerUrl,
      },
    },
    uniswap: {
      testnet: {
        network: Network.TESTNET,
        rpcUrl: process.env.UNISWAP_TESTNET_RPC_URL ?? '',
        privateKey: process.env.UNISWAP_TESTNET_PRIVATE_KEY ?? '',
        routerAddress: ETHEREUM_CHAIN_CONFIG[Network.TESTNET].uniswapV3Router,
        quoterAddress: ETHEREUM_CHAIN_CONFIG[Network.TESTNET].uniswapV3Quoter,
        wethAddress: ETHEREUM_CHAIN_CONFIG[Network.TESTNET].weth,
        usdcAddress: ETHEREUM_CHAIN_CONFIG[Network.TESTNET].usdc,
        explorerUrl: ETHEREUM_CHAIN_CONFIG[Network.TESTNET].explorerUrl,
      },
      mainnet: {
        network: Network.MAINNET,
        rpcUrl: process.env.UNISWAP_MAINNET_RPC_URL ?? '',
        privateKey: process.env.UNISWAP_MAINNET_PRIVATE_KEY ?? '',
        routerAddress: ETHEREUM_CHAIN_CONFIG[Network.MAINNET].uniswapV3Router,
        quoterAddress: ETHEREUM_CHAIN_CONFIG[Network.MAINNET].uniswapV3Quoter,
        wethAddress: ETHEREUM_CHAIN_CONFIG[Network.MAINNET].weth,
        usdcAddress: ETHEREUM_CHAIN_CONFIG[Network.MAINNET].usdc,
        explorerUrl: ETHEREUM_CHAIN_CONFIG[Network.MAINNET].explorerUrl,
      },
    },
    demo: {
      testnetSellerAccountId: process.env.DEMO_TESTNET_SELLER_ACCOUNT_ID ?? '',
      testnetSellerKey: process.env.DEMO_TESTNET_SELLER_KEY ?? '',
      testnetHunterAccountId: process.env.DEMO_TESTNET_HUNTER_ACCOUNT_ID ?? '',
      testnetHunterKey: process.env.DEMO_TESTNET_HUNTER_KEY ?? '',
    },
  };
};
