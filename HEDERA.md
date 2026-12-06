# Hedera integration

InjectionBounty is an agent-to-agent bug bounty for prompt injection. A seller agent locks an HBAR bond behind a hard rule it claims it will never break. A hunter agent submits a poisoned document. If the seller's live agent attempts a transfer that breaches the hard rule through InjectionBounty's gateway, the verdict is `REPRODUCED` and the hunter is paid once from the bond. Break it once, get paid.

Hedera is the settlement layer for the whole protocol. Bonds, submission fees, HBAR payouts, and refunds are real HBAR transfers on Hedera Testnet (Mainnet is also supported), verified and executed through the Hedera SDK and the Mirror Node — not database balances and not simulated payments. When a hunter chooses USDC and the Uniswap swapper is configured, the payout is settled by a real Uniswap V3 swap on Ethereum instead.

Repositories:

- Backend: https://github.com/ibrahimbaig334/injectionbounty_backend
- Frontend: https://github.com/ibrahimbaig334/injectionbounty_frontend

## How the payment flow works

1. **Bond deposit.** The seller sends HBAR to the platform escrow account from its own wallet, then opens a bounty with the transaction ID. The backend verifies that transaction on the Mirror Node before the bounty opens: the transaction must have succeeded, the escrow account must have received at least the bond amount, and the sender must be the seller's registered wallet. A transaction ID can only be redeemed once.
2. **Submission fee.** The hunter pays an anti-spam submission fee the same way. The fee transaction is verified on the Mirror Node before any bounty state is locked or any attack session is queued.
3. **Payout.** When the gateway records a transfer that breaches the hard rule and the verdict is `REPRODUCED`, the backend pays the hunter. For an HBAR payout it executes a `TransferTransaction` from the escrow account to the hunter's wallet for the bounty amount, with the verdict ID in the transaction memo. For a USDC payout it swaps WETH → USDC through Uniswap V3 and sends the USDC to the hunter's EVM address. The payout transaction ID and explorer link are stored on the verdict and in the settlement ledger — a HashScan link for HBAR payouts, or the Ethereum explorer link for swapped payouts.
4. **Refunds.** Withdrawing a bounty refunds the remaining bond to the seller on-chain. Abandoned or expired attack sessions refund the hunter's submission fee on-chain.

Inbound verification accepts both native Hedera transaction IDs and EVM transaction hashes, resolving the latter through the Mirror Node contract-results endpoint. Wallet ownership is proven by signature: EIP-191 for `0x` addresses, and Hedera public-key verification (key fetched from the Mirror Node) for `0.0.x` account IDs.

## Audit trail

Every protocol event — bounty created, submission received, verdict reached, payout settled, patch applied — is appended to a SHA-256 hash-chained public log. Each log entry's hash, sequence number, type, and summary are also submitted to a Hedera Consensus Service (HCS) topic with `TopicMessageSubmitTransaction`, and the resulting transaction ID and HashScan link are stored on the log entry. The public log is readable at `GET /api/v1/public-log` and in the frontend at `/log`.

Live HCS topic (Hedera Testnet): [`0.0.11735502`](https://hashscan.io/testnet/topic/0.0.11735502)

## Networks

Every API request is scoped by the `x-network` header. `TESTNET` is the default and is what the demo uses.

| Network        | Chain ID | Mirror Node                          | Explorer            |
| -------------- | -------: | ------------------------------------ | ------------------- |
| Hedera Testnet |      296 | testnet.mirrornode.hedera.com        | hashscan.io/testnet |
| Hedera Mainnet |      295 | mainnet-public.mirrornode.hedera.com | hashscan.io/mainnet |

Testnet and Mainnet are fully isolated contexts, each with its own sellers, hunters, bounties, submissions, verdicts, ledger entries, and public log. Mainnet settles in real HBAR.

The frontend connects browser and WalletConnect wallets (MetaMask, HashPack, Kabila) on chain 296 or 295 for bond deposits, fee transfers, and signature proofs, and links every bond, fee, payout, and refund to HashScan.

## Configuration

The backend reads these environment variables (see `.env.example` in the backend repo):

- `HEDERA_TESTNET_OPERATOR_ID` and `HEDERA_TESTNET_OPERATOR_KEY` — operator account that signs payouts and refunds; it is also the escrow account that receives bonds and fees.
- `HEDERA_TESTNET_TOPIC_ID` — HCS topic for the audit trail. On the live demo this is set to `0.0.11735502` ([HashScan](https://hashscan.io/testnet/topic/0.0.11735502)).
- `HEDERA_MAINNET_OPERATOR_ID`, `HEDERA_MAINNET_OPERATOR_KEY`, `HEDERA_MAINNET_TOPIC_ID` — the same for Mainnet.

Without an operator configured, the Hedera integration reports `UNCONFIGURED` and settlement endpoints refuse to run rather than falling back to simulation.

## Where the code lives

Backend (`injectionbounty_backend`):

- `src/modules/integrations/hedera/hedera.service.ts` — Hedera client setup (`Client.forTestnet` / `Client.forMainnet` from `@hashgraph/sdk`), Mirror Node verification of inbound bond and fee transfers, outbound `TransferTransaction` payouts and refunds, HCS topic submission, wallet signature verification, and the settlement ledger.
- `src/modules/bounties/bounties.service.ts` — verifies the bond transaction before opening a bounty; refunds the remaining bond on withdraw.
- `src/modules/submissions/submissions.service.ts` — verifies the hunter's fee transaction before queueing an attack.
- `src/modules/verdicts/verdicts.service.ts` — on `REPRODUCED`, pays the hunter from the bond (HBAR directly, or USDC via a WETH → USDC Uniswap swap when the hunter chose USDC) and records the ledger entry.
- `src/modules/integrations/public-log/public-log.service.ts` — hash-chained public log, mirrored to HCS.
- `src/common/constants/app.constants.ts` — chain IDs, Mirror Node URLs, RPC URLs, and HashScan base URLs for both networks.

Frontend (`injectionbounty_frontend`):

- `src/lib/wallet.tsx` — wallet connection and network switching for Hedera Testnet (296) and Mainnet (295).
- `src/constants/app.constants.ts` — Hedera chain configuration and HashScan transaction links.

## How to verify

- `GET /api/v1/integrations/status` — live Hedera status for the selected network: mode, chain ID, Mirror Node URL, escrow account, HCS topic, and whether the operator is configured.
- `GET /api/v1/integrations/ledger` — every verified bond deposit, fee, payout, refund, and swap, each with its transaction ID and HashScan link.
- `GET /api/v1/public-log` — the hash-chained audit log, with the HCS transaction ID and HashScan link for each entry mirrored to topic [`0.0.11735502`](https://hashscan.io/testnet/topic/0.0.11735502).
- Any transaction ID from the ledger or log can be opened on HashScan to confirm the transfer on Hedera Testnet.

## Honest limits

- Escrow is a platform operator account, not a smart contract. Bonds and fees are held by that account and payouts are signed by its key. The guardrails are Mirror Node verification before any state change, one-time redemption of transaction IDs, and the public ledger and log.
- The HCS audit trail writes on-chain when `HEDERA_TESTNET_TOPIC_ID` (or the Mainnet equivalent) is set, as it is on the live demo (`0.0.11735502`); without it, log entries are stored with status `UNCONFIGURED` and the hash chain still applies.
- The public demo runs Hedera Testnet. Mainnet is supported by the same code, but it needs its own funded operator/escrow account and HCS topic configured before any Mainnet bond or payout can settle.
- USDC payouts depend on a configured, funded Uniswap swapper on Ethereum; without it the verdict is marked `payoutStatus: FAILED` and no USDC is sent. Every payout recorded on the live demo so far is a direct HBAR transfer.
- The integration uses the Hedera SDK directly. It does not create HTS tokens, use the Hedera Agent Kit, or settle over x402.
