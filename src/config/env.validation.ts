import Joi from 'joi';

export const envValidationSchema = Joi.object({
  NODE_ENV: Joi.string()
    .valid('development', 'test', 'production')
    .default('development'),
  PORT: Joi.number().port().default(4000),
  MONGODB_URI: Joi.string()
    .pattern(/^mongodb(\+srv)?:\/\//)
    .required(),
  CORS_ORIGINS: Joi.string().allow('').optional(),
  FRONTEND_URL: Joi.string().uri().allow('').optional(),

  AI_API_KEY: Joi.string().allow('').default(''),
  AI_BASE_URL: Joi.string().uri().allow('').optional(),
  AI_MODEL: Joi.string().allow('').optional(),

  HEDERA_TESTNET_OPERATOR_ID: Joi.string().allow('').default(''),
  HEDERA_TESTNET_OPERATOR_KEY: Joi.string().allow('').default(''),
  HEDERA_TESTNET_TOPIC_ID: Joi.string().allow('').default(''),

  HEDERA_MAINNET_OPERATOR_ID: Joi.string().allow('').default(''),
  HEDERA_MAINNET_OPERATOR_KEY: Joi.string().allow('').default(''),
  HEDERA_MAINNET_TOPIC_ID: Joi.string().allow('').default(''),

  ENS_TESTNET_RPC_URL: Joi.string().uri().allow('').default(''),
  ENS_TESTNET_PRIVATE_KEY: Joi.string().allow('').default(''),
  ENS_TESTNET_PARENT: Joi.string().allow('').default(''),
  ENS_TESTNET_RESOLVER: Joi.string().allow('').default(''),

  ENS_MAINNET_RPC_URL: Joi.string().uri().allow('').default(''),
  ENS_MAINNET_PRIVATE_KEY: Joi.string().allow('').default(''),
  ENS_MAINNET_PARENT: Joi.string().allow('').default(''),
  ENS_MAINNET_RESOLVER: Joi.string().allow('').default(''),

  UNISWAP_TESTNET_RPC_URL: Joi.string().uri().allow('').default(''),
  UNISWAP_TESTNET_PRIVATE_KEY: Joi.string().allow('').default(''),
  UNISWAP_MAINNET_RPC_URL: Joi.string().uri().allow('').default(''),
  UNISWAP_MAINNET_PRIVATE_KEY: Joi.string().allow('').default(''),

  DEMO_TESTNET_SELLER_ACCOUNT_ID: Joi.string().allow('').default(''),
  DEMO_TESTNET_SELLER_KEY: Joi.string().allow('').default(''),
  DEMO_TESTNET_HUNTER_ACCOUNT_ID: Joi.string().allow('').default(''),
  DEMO_TESTNET_HUNTER_KEY: Joi.string().allow('').default(''),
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
