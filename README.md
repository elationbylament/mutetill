# MuteTill

**Private payment requests for AI agents, on AnomaPay.**

Live demo: https://elationbylament.github.io/mutetill/

MuteTill is a browser-only tool that lets an AI agent or creator receive payment
requests privately on BNB Smart Chain via [AnomaPay](https://docs.anoma.net/anoma-pay-introduction):
generate a real AnomaPay Pay Address locally, share a payment-request link whose
details live only in the URL fragment, and show both sides exactly what a public
transfer would expose versus what a shielded payment hides.

Built for the **BNB Chain Privacy Hackathon — AnomaPay track
("Onchain Privacy Made Easy", $10,000 pool)**, submissions close
2027-01-15 23:59 UTC. The track explicitly welcomes LLM-assisted projects;
this project was built with LLM assistance.

## What it does

1. **Private receiving identity** — creates an AnomaPay keyring in the browser
   with the official SDK (`createUserKeyring` → `getPayAddressFromKeyring`).
   The keyring is kept only in `sessionStorage`, never uploaded, and never
   placed in links. One click forgets it.
2. **Payment-request links + QR** — amount (USDT/USDC on BSC), note and expiry
   are encoded into `#/pay/<base64url(JSON)>`. Browsers never send URL
   fragments to a server, so request details exist only where the link is
   shared. A redacted "public preview" shows what outsiders see: masked
   amount, recipient and note.
3. **Payer view** — opening a request link parses and validates it, verifies
   the embedded Pay Address with the SDK, checks expiry, and explains the
   public-vs-shielded exposure difference before any payment.
4. **Pay Address validator** — real SDK `isValidPayAddress` /
   `decodePayAddress` (135-byte format, CRC32 checksum) with truncated
   fingerprints of the decoded public keys. Anti-typo / anti-phishing check.
5. **Privacy preflight** — an honest comparison table: sender, receiver,
   amount, timing/linkability and balance are hidden inside the shielded
   pool; deposit (mint) and withdrawal (burn) edges and the pool's total
   balance remain public, and backend/indexer metadata trust is called out.
6. **Selective-disclosure receipt** — per-field salted SHA-256 commitments
   for a request. Share the commitments; later reveal one field (e.g. the
   amount to an auditor) and verify it without exposing the rest.
7. **Agent interface** — requests are plain JSON in a fragment, so any AI
   agent can create/parse them with no account or API key. A copyable
   drop-in snippet is included in the UI.

## Real vs gated — the honest boundary

| Layer | Status |
| --- | --- |
| SDK WASM init (`initSdk`), keyring creation, Pay Address generate / validate / decode | **Real** — official `@anomaorg/anoma-app-sdk@2.0.1` running in the browser |
| Payment-request links, QR, redacted preview, preflight, receipts, agent JSON | **Real** — client-side, unit-tested |
| Shielded settlement: mint (Permit2 deposit) → private transfer → burn (withdraw) | **Gated** — awaiting Heliax-issued backend / indexer / Envio credentials |

Anoma's own build guide lists backend, indexer and Envio access as a
prerequisite granted by Heliax
([docs.anoma.net/build-simple-app](https://docs.anoma.net/build-simple-app)).
Without those credentials — and a funded BNB Smart Chain wallet — no
application can complete a shielded send. MuteTill therefore ships the
complete request/identity/preflight experience with the settlement seam
explicitly labelled: the pay button is disabled with an explanation, and
**no transaction hashes or settlement success are ever simulated**.
The selective-disclosure receipt is a **local commitment scheme**, not an
on-chain proof, and is labelled as such in the UI.

MuteTill never connects a wallet, never asks for signatures or seed phrases,
never custodies funds, and performs no real-money transactions.

Note on SDK docs vs package: the published `2.0.1` package exports
`initSdk`, `createUserKeyring`, `getPayAddressFromKeyring`,
`isValidPayAddress`, `decodePayAddress`, `toUserKeyringJson` /
`fromUserKeyringJson`, `TransferBuilder`, `PayloadBuilder`, etc. Some
higher-level clients named in the docs are not in this release's exports;
MuteTill codes against the package that exists.

## Payment-request fragment format

```
#/pay/<base64url(utf8(JSON))>
```

```json
{
  "v": 1,
  "id": "mt_0123456789abcdef01",
  "chain": "bsc",
  "payAddress": "<AnomaPay Pay Address>",
  "amount": "25.5",
  "token": "USDT",
  "note": "Logo commission, milestone 1",
  "createdAt": 1800000000000,
  "expiresAt": 1800086400000
}
```

Validation on open: version, chain, id shape, amount (positive, ≤ 6 decimal
places), token allowlist (USDT/USDC), note length, timestamp sanity, expiry,
plus SDK validation of the Pay Address. Tampered payloads are rejected.

Receipt format: `{ type: "mutetill-receipt", version: 1, requestId,
commitments: {field: sha256hex}, reveals: {field: {value, salt}} }` where
`commitment = SHA-256("mutetill-receipt-v1|<field>|<salt>|<value>")`.
Share `commitments` freely; keep `reveals` private.

## Run / build / test

Requires Node.js ≥ 22.

```bash
npm install
npm run dev      # local dev server
npm test         # vitest unit tests (fragment codec, amounts, expiry, receipts)
npm run build    # typecheck + production build into dist/ (relative base, GitHub-Pages-ready)
npm run preview  # preview the production build
```

Stack: Vite + TypeScript (vanilla DOM, no framework), `qrcode`,
`@anomaorg/anoma-app-sdk@2.0.1` (pinned; `viem`/`zod` peer deps included).
Vite config excludes `@anomaorg/arm-bindings` from dev pre-bundling per the
SDK README so its WASM binary resolves correctly.

## Track fit

The AnomaPay track asks for projects that make onchain privacy easier to use
or understand, and names "AI agents or bots that can send/receive private
payments", new payment experiences, creator/community private payouts, and
simplified onboarding as ideal directions. MuteTill is the receiving desk for
exactly that: an agent-first private payment-request tool with a built-in
privacy explainer, built and documented with LLM assistance as the track
invites.

## License

MIT. Not affiliated with Anoma, Heliax, or BNB Chain.
