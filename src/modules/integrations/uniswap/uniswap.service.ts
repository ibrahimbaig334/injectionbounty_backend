import {
  BadRequestException,
  Injectable,
  Logger,
  OnModuleInit,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  Contract,
  JsonRpcProvider,
  Wallet,
  formatUnits,
  parseEther,
} from 'ethers';
import {
  Currency,
  ETHEREUM_CHAIN_CONFIG,
  IntegrationMode,
  Network,
} from '../../../common/constants/app.constants';
import { roundAmount } from '../../../common/utils/amount.util';
import { SwapResult } from '../../../common/schemas/domain.schemas';
import { NetworkUniswapConfig } from '../../../config/configuration';

const QUOTER_V2_ABI = [
  'function quoteExactInputSingle((address tokenIn, address tokenOut, uint256 amountIn, uint24 fee, uint160 sqrtPriceLimitX96)) returns (uint256 amountOut, uint160 sqrtPriceX96After, uint32 initializedTicksCrossed, uint256 gasEstimate)',
];

const SWAP_ROUTER_02_ABI = [
  'function exactInputSingle((address tokenIn, address tokenOut, uint24 fee, address recipient, uint256 amountIn, uint256 amountOutMinimum, uint160 sqrtPriceLimitX96)) payable returns (uint256 amountOut)',
];

@Injectable()
export class UniswapService implements OnModuleInit {
  private readonly logger = new Logger(UniswapService.name);
  private readonly providers = new Map<Network, JsonRpcProvider>();
  private readonly signers = new Map<Network, Wallet>();

  constructor(private readonly configService: ConfigService) {}

  onModuleInit(): void {
    for (const key of ['testnet', 'mainnet'] as const) {
      const config = this.configService.get<NetworkUniswapConfig>(
        `uniswap.${key}`,
      );
      if (!config?.rpcUrl) continue;
      try {
        const provider = new JsonRpcProvider(config.rpcUrl);
        this.providers.set(config.network, provider);
        if (config.privateKey) {
          this.signers.set(
            config.network,
            new Wallet(config.privateKey, provider),
          );
        }
        this.logger.log(`Uniswap V3 ${key} provider initialized.`);
      } catch (error) {
        this.logger.warn(
          `Failed to initialize Uniswap ${key} provider: ${
            error instanceof Error ? error.message : String(error)
          }`,
        );
      }
    }
  }

  getStatus(network: Network): Record<string, unknown> {
    const config = this.configFor(network);
    const chain = ETHEREUM_CHAIN_CONFIG[network];
    const live = Boolean(this.signers.get(network));
    return {
      network,
      ethereumNetwork: chain.name,
      chainId: chain.chainId,
      mode: live ? IntegrationMode.LIVE : IntegrationMode.UNCONFIGURED,
      routerAddress: config.routerAddress,
      quoterAddress: config.quoterAddress,
      wethAddress: config.wethAddress,
      usdcAddress: config.usdcAddress,
      explorerUrl: chain.explorerUrl,
      note: live
        ? `Live Uniswap V3 swap execution active on ${chain.name}.`
        : `Set UNISWAP_${network}_RPC_URL and UNISWAP_${network}_PRIVATE_KEY for non-HBAR swapped payouts. Native HBAR payouts settle directly on Hedera.`,
    };
  }

  async executeSwap(
    network: Network,
    input: {
      fromToken: Currency;
      toToken: Currency;
      amount: number;
      recipient: string;
    },
  ): Promise<SwapResult> {
    const config = this.configFor(network);
    const signer = this.signers.get(network);
    const provider = this.providers.get(network);

    if (!signer || !provider) {
      throw new ServiceUnavailableException(
        `Uniswap V3 ${network} swapper is not configured. Set UNISWAP_${network}_RPC_URL and UNISWAP_${network}_PRIVATE_KEY, or choose HBAR as preferredPayoutToken.`,
      );
    }

    if (!/^0x[a-fA-F0-9]{40}$/.test(input.recipient)) {
      throw new BadRequestException(
        `Uniswap V3 ERC-20 payout requires an EVM 0x recipient address (received ${input.recipient}).`,
      );
    }

    const tokenIn = config.wethAddress;
    const tokenOut =
      input.toToken === Currency.USDC ? config.usdcAddress : config.wethAddress;
    const amountInWei = parseEther(input.amount.toString());

    const quoter = new Contract(config.quoterAddress, QUOTER_V2_ABI, provider);
    const quoteResult = await quoter.quoteExactInputSingle.staticCall({
      tokenIn,
      tokenOut,
      amountIn: amountInWei,
      fee: 3000,
      sqrtPriceLimitX96: 0,
    });
    const quotedOut = BigInt(quoteResult[0] ?? quoteResult.amountOut);
    const minOut = (quotedOut * 95n) / 100n;

    const router = new Contract(
      config.routerAddress,
      SWAP_ROUTER_02_ABI,
      signer,
    );
    const tx = await router.exactInputSingle(
      {
        tokenIn,
        tokenOut,
        fee: 3000,
        recipient: input.recipient,
        amountIn: amountInWei,
        amountOutMinimum: minOut,
        sqrtPriceLimitX96: 0,
      },
      { value: amountInWei },
    );
    const receipt = await tx.wait();
    const txHash = (receipt?.hash as string) ?? (tx.hash as string);
    const decimals = input.toToken === Currency.USDC ? 6 : 18;
    const outputAmount = roundAmount(
      Number.parseFloat(formatUnits(quotedOut, decimals)),
    );

    return {
      mode: IntegrationMode.LIVE,
      fromToken: input.fromToken,
      toToken: input.toToken,
      inputAmount: roundAmount(input.amount),
      outputAmount,
      rate: input.amount > 0 ? roundAmount(outputAmount / input.amount) : 0,
      txId: txHash,
      note: `Live Uniswap V3 swap on ${ETHEREUM_CHAIN_CONFIG[network].name} (${config.explorerUrl}/tx/${txHash}).`,
    };
  }

  private configFor(network: Network): NetworkUniswapConfig {
    return this.configService.get<NetworkUniswapConfig>(
      network === Network.MAINNET ? 'uniswap.mainnet' : 'uniswap.testnet',
    ) as NetworkUniswapConfig;
  }
}
