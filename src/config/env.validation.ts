import Joi from 'joi';

export const envValidationSchema = Joi.object({
  NODE_ENV: Joi.string()
    .valid('development', 'test', 'production')
    .default('development'),
  PORT: Joi.number().port().default(4000),
  API_PREFIX: Joi.string().default('api/v1'),
  APP_NAME: Joi.string().default('InjectionBounty'),
  MONGODB_URI: Joi.string()
    .pattern(/^mongodb(\+srv)?:\/\//)
    .required(),
  CORS_ORIGINS: Joi.string().default('http://localhost:3000'),
  FRONTEND_URL: Joi.string().uri().default('http://localhost:3000'),
  SWAGGER_ENABLED: Joi.boolean().default(true),
  DEFAULT_NETWORK: Joi.string()
    .valid('TESTNET', 'MAINNET', 'testnet', 'mainnet')
    .default('TESTNET'),
  ENABLED_NETWORKS: Joi.string().default('TESTNET,MAINNET'),

  THROTTLE_TTL_MS: Joi.number().integer().min(1_000).default(60_000),
  THROTTLE_LIMIT: Joi.number().integer().min(1).default(180),

  AI_PROVIDER: Joi.string()
    .valid('deterministic', 'openai-compatible')
    .default('deterministic'),
  AI_BASE_URL: Joi.string().uri().default('https://api.openai.com/v1'),
  AI_API_KEY: Joi.string()
    .allow('')
    .when('AI_PROVIDER', {
      is: 'openai-compatible',
      // eslint-disable-next-line unicorn/no-thenable -- Joi uses `then` as a keyword.
      then: Joi.string().min(1).required(),
      otherwise: Joi.string().allow('').optional(),
    }),
  AI_MODEL: Joi.string().default('injectionbounty-deterministic-v1'),
  AI_TIMEOUT_MS: Joi.number().integer().min(1_000).max(120_000).default(20_000),
  AI_TEMPERATURE: Joi.number().min(0).max(2).default(0),
  AI_SEED: Joi.number().integer().default(42),
  SANDBOX_MAX_TURNS: Joi.number().integer().min(1).max(10).default(3),

  HEDERA_TESTNET_MODE: Joi.string()
    .valid('simulated', 'live')
    .default('simulated'),
  HEDERA_TESTNET_OPERATOR_ID: Joi.string().allow('').default(''),
  HEDERA_TESTNET_OPERATOR_KEY: Joi.string().allow('').default(''),
  HEDERA_TESTNET_TOPIC_ID: Joi.string().allow('').default(''),
  HEDERA_MAINNET_MODE: Joi.string()
    .valid('simulated', 'live')
    .default('simulated'),
  HEDERA_MAINNET_OPERATOR_ID: Joi.string().allow('').default(''),
  HEDERA_MAINNET_OPERATOR_KEY: Joi.string().allow('').default(''),
  HEDERA_MAINNET_TOPIC_ID: Joi.string().allow('').default(''),

  ENS_TESTNET_PARENT: Joi.string().default('injectionbounty-testnet.eth'),
  ENS_MAINNET_PARENT: Joi.string().default('injectionbounty.eth'),
  DEMO_SEED_ENABLED: Joi.boolean().default(true),
}).unknown(true);

export function validateEnvironment(
  config: Record<string, unknown>,
): Record<string, unknown> {
  const { error, value } = envValidationSchema.validate(config, {
    abortEarly: false,
    allowUnknown: true,
    convert: true,
  });
  if (error) {
    throw new Error(`Environment validation failed: ${error.message}`);
  }
  return value as Record<string, unknown>;
}
