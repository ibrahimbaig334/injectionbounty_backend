# Uniswap Developer Feedback — InjectionBounty

**Project:** InjectionBounty — "Break it once, get paid." Agent-to-agent bug
bounties with live gateway-attested attack execution and Hedera settlement.
A seller agent locks an HBAR bounty bond; a hunter agent submits a poisoned
document; if the seller's live agent attempts a transfer that breaches the
hard rule through InjectionBounty's gateway, the verdict is `REPRODUCED` and
the hunter is paid once from the bond. Hunters can choose USDC as a non-HBAR
payout token, and that USDC payout is swapped from WETH through Uniswap V3.

**Hackathon:** ETHGlobal Agentic Markets, 3–6 Dec 2026

**Repositories:**

- Backend: https://github.com/ibrahimbaig334/injectionbounty_backend
- Frontend: https://github.com/ibrahimbaig334/injectionbounty_frontend

## What we used

We integrated the **Uniswap V3 contracts directly** (not the Uniswap API),
using `ethers` v6 from the backend:

- `QuoterV2.quoteExactInputSingle` — quoted via `staticCall` before swapping.
- `SwapRouter02.exactInputSingle` — executed with the quoted amount, a
  minimum output of 95% of the quote, the 0.3% fee tier (`fee: 3000`), and
  the hunter's EVM address as `recipient`.
- Networks: Ethereum Sepolia for the `TESTNET` context and Ethereum Mainnet
  for the `MAINNET` context, with per-network router, quoter, WETH and USDC
  addresses held in backend configuration.
- Pair: WETH → USDC when the hunter's `preferredPayoutToken` is `USDC`.
  Native HBAR payouts settle directly on Hedera and do not touch Uniswap;
  no other payout token has a configured Uniswap pair.

## Where the integration lives

- `src/modules/integrations/uniswap/uniswap.service.ts` — the whole swap
  path: minimal `QuoterV2` / `SwapRouter02` ABI fragments (lines 26–32),
  provider/signer setup per network, and `executeSwap` (quote, slippage
  floor, swap, receipt).
- `src/modules/verdicts/verdicts.service.ts` (lines 132–139) — on a
  `REPRODUCED` verdict, a USDC payout token routes through
  `UniswapService.executeSwap` before the payout is recorded.
- `src/common/constants/app.constants.ts` — Sepolia and Mainnet router,
  quoter, WETH and USDC addresses.
- `src/config/configuration.ts` — `UNISWAP_TESTNET_RPC_URL` /
  `UNISWAP_TESTNET_PRIVATE_KEY` and the Mainnet equivalents.
- `GET /integrations/status` reports whether the Uniswap swapper is live or
  unconfigured for the selected network.

## Honest status of the integration

The swap path is implemented end to end in code, but it is optional and
config-gated: it only runs when a hunter's preferred payout token is USDC
(the only non-HBAR token with a configured pair) **and** the backend has an
RPC URL plus a funded swapper wallet configured for that network. Without
that configuration the service throws a clear "not configured" error and the
verdict is marked `payoutStatus: FAILED`; it does not silently fall back to
HBAR. HBAR remains the payout route for hunters who choose HBAR. The
hunter's payout wallet must also be an EVM `0x` address, because the ERC-20
output cannot be sent directly to a Hedera `0.0.x` account ID. The frontend
registration flow defaults hunters to HBAR, so the Uniswap path is only
reachable through API-registered hunters who choose USDC. No swap has run on
the live demo yet: every recorded payout to date is a direct HBAR transfer.

The HBAR bounty amount is passed to the swap as `parseEther(amount)`, so the
current implementation treats 1 HBAR of bounty as 1 ETH of WETH input. That
denomination is an operator decision and must be funded accordingly; it is
not an HBAR/ETH price quote. The escrowed HBAR is not sold automatically:
the payout reservation reduces the bounty's remaining bond, while the swap
itself is funded from the swapper wallet's WETH/ETH, so the operator carries
the cross-chain inventory.

## What worked

- The V3 contracts were easy to call from a backend service with nothing
  more than `ethers` v6 and two one-function ABI fragments — no extra SDK
  was needed for a quote-then-swap flow.
- `QuoterV2` returning the expected output (plus gas estimate) in a single
  `staticCall` made it straightforward to derive an `amountOutMinimum`
  before sending the swap transaction.
- `SwapRouter02.exactInputSingle` being payable meant the WETH-input swap
  could be funded with native ETH value in the same call, with no separate
  ERC-20 approval step in our flow.
- Keeping router/quoter/token addresses in per-network config made the
  Sepolia and Mainnet paths identical apart from configuration.

## What was confusing or hard

- **Fee-tier and pool selection is manual.** We hardcode the 0.3% tier
  (`fee: 3000`) because there is no simple "best pool for this pair"
  lookup in the contract flow; picking the wrong tier for a pair would
  just revert or quote poorly.
- **Slippage and price limits are hand-rolled.** We set
  `amountOutMinimum` to 95% of the quote and `sqrtPriceLimitX96` to 0
  ourselves; there is no helper that turns a quote into safe swap
  parameters.
- **The reported output amount comes from the quote, not the receipt.**
  Reading the actual amount received means parsing swap/transfer logs from
  the transaction receipt, so our recorded `outputAmount` is the quoted
  figure rather than a post-trade measurement.
- **Decimals are manual.** USDC (6) versus WETH (18) handling is coded by
  hand when formatting the quoted output.
- **Cross-chain denomination is our problem to solve.** The bounty is
  denominated in HBAR on Hedera while the swap spends WETH/ETH on
  Ethereum, so the backend swapper wallet must be funded separately and
  the amount mapping between the two chains is an operator decision, not
  something Uniswap can price for us.
- **Backend signer setup is bring-your-own.** Each network needs its own
  RPC URL and funded private-key wallet in env config; there is no
  testnet faucet or sandbox signer for trying the swap path quickly.

## What was missing / what we wish existed

- A documented backend (server-side signer) example for the
  quote → swap flow, since most examples assume a browser wallet.
- A small helper or documented pattern for choosing the fee tier / pool
  for a pair and deriving `amountOutMinimum` from a quote.
- Clearer revert reasons when a pool does not exist for the chosen fee
  tier, so a wrong tier is distinguishable from a liquidity problem.
- An easy way to confirm Sepolia pool liquidity for a pair (e.g.
  WETH/USDC) before wiring a demo payout through it.

## What we would change in our integration next

- Read the actual output amount from the swap receipt logs instead of
  recording the quoted amount.
- Make the fee tier and slippage tolerance configurable per pair instead
  of fixed constants.
- Release or retry a payout when the swap fails, instead of leaving the
  reserved bond consumed with `payoutStatus: FAILED`. The verdict UI
  already links the swap transaction next to the Hedera payout record.

## Submission

This file lives in the root of the public backend repository. The Uniswap
Developer Feedback Form is at
https://developers.uniswap.org/hackathon-feedback and is submitted with a
link to this `FEEDBACK.md`.
