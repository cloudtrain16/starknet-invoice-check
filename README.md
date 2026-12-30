# Starknet Invoice Check

[Open the bilingual demo](https://cloudtrain16.github.io/starknet-invoice-check/) · [Inspect the example transfer](https://voyager.online/tx/0x327e96ceb7cbe433d466905aa819258db984ffc9a8c97a53e5ea152779988c1)

A read-only browser tool and Node.js CLI for reconciling one Starknet mainnet native USDC payment against one invoice. No wallet, keys, signing, account creation or backend required. Switch to 中文 for Chinese.

## Try the example

The [saved public receipt](examples/mainnet.json) contains a transfer of **861.388369 USDC** in block **20165294**. The invoice is fictional. The parties are unrelated to this project. This transaction does not represent revenue, endorsement or customer adoption.

1. In Example, choose Exact, Short by 0.01 or Duplicate. These scenarios reuse the same receipt with different local invoice assumptions.
2. Switch to Live lookup and select Check payment. The public endpoint is queried again. You can replace all fields with your own public transaction and invoice details. Use the token transfer sender for the optional payer check.
3. Export the evidence as JSON. After independently confirming the invoice and payer, you can mark a matched hash as used in this browser.

## Pilots and integration

[19-second walkthrough](https://cloudtrain16.github.io/starknet-invoice-check/demo/en.mp4) · [中文演示](https://cloudtrain16.github.io/starknet-invoice-check/demo/zh.mp4). Both clips use fictional payments.

[Try six review scenarios](https://cloudtrain16.github.io/starknet-invoice-check/pilot/) in English or Chinese. A paid pilot can cover one agreed workflow with a repeatable test, expected results and a report for a payment operations team. Scope, pricing and delivery dates are agreed separately.

| Compare two outcomes | What to check |
| --- | --- |
| [Fee-inclusive deposit](https://cloudtrain16.github.io/starknet-invoice-check/pilot/#fees) | Compare a principal-only payment against one that includes the fee. |
| [Short first payment](https://cloudtrain16.github.io/starknet-invoice-check/pilot/#short) | Check the difference before a top-up or refund is considered. |
| [Two deposit addresses](https://cloudtrain16.github.io/starknet-invoice-check/pilot/#address) | Match equal transfers to their actual destinations. |
| [Two accounts](https://cloudtrain16.github.io/starknet-invoice-check/pilot/#claim) | Distinguish an identical retry from two accounts claiming one transfer after a restart. |
| [Rounded payment](https://cloudtrain16.github.io/starknet-invoice-check/pilot/#rounding) | Compare a single receipt to two order amounts. Keep the receipt unassigned even if the amount matches one order. |
| [Daily close](https://cloudtrain16.github.io/starknet-invoice-check/pilot/#close) | One order for 25.012 USDC. Count a repeated notification once. Two distinct full transfers total 50.024 USDC and require review. |

[Four payments, one order candidate](examples/statement.md) shows how a balanced statement can contain two transfers with the same buyer reference and one with no corresponding local sale.

These sample reports use entirely fictional receipts. They do not prove any live transaction or indicate a customer relationship. The examples page reads only its static assets. Run `node examples/pilot.mjs` to recreate the reports from the payment checker and the offline SQLite example. Run `node --test examples/pilot.test.mjs` to compare them with the published JSON. Use Node 22.22.0 for the SQLite examples.

[Discuss a pilot or paid integration](https://github.com/cloudtrain16/starknet-invoice-check/issues/new?template=integration.yml) with a fictional example of your workflow. GitHub issues are public. Keep all private information, wallet addresses, invoices and transaction hashes out of your post.

## Run locally

Node.js 22 or newer. No package installation. The first two commands work offline.

    node --test check.test.mjs
    node cli.mjs --example
    node cli.mjs --tx 0x327e96ceb7cbe433d466905aa819258db984ffc9a8c97a53e5ea152779988c1 \
      --to 0x355a41576c85e36cfdb0b4c2fad305b55c0d4c4523b21b9ac3f5a13b97d18a7 --amount 861.388369

The optional --payer takes a sender address. The optional --used reads a local JSON array of previous transaction hashes. CLI exit codes are 0 for a match, 2 for any other reconciliation result and 1 for a failed check. The CLI never changes the input ledger.

Serve this directory locally with Python 3 and open http://127.0.0.1:8765 in a browser.

    python3 -m http.server 8765 --bind 127.0.0.1

## Reconciliation rules

- Require SN_MAIN, matching transaction hash, SUCCEEDED and ACCEPTED_ON_L1. Live mode also checks that the accepted block at the receipt height has the same hash and contains the transaction.
- Read the indexed Transfer events emitted by [Circle's native USDC contract](https://developers.circle.com/stablecoins/usdc-contract-addresses) on Starknet. Bridged USDC, other tokens, transaction fees and unrelated events are excluded.
- Decode each amount from two unsigned 128-bit limbs. Sum credits and subtract outflows as integers at six decimal places. Zero-value transfers are ignored. The difference is net received minus expected.
- Use MATCH, SHORT, OVER or NO_CREDIT for unambiguous results. A different expected payer, multiple payers, mint, self-payment or outgoing amount triggers REVIEW. A hash in the provided usage history gives REUSED. Reverts give FAILED. Insufficient finality gives PENDING. Malformed data or an RPC failure cannot produce MATCH.
- The exported transfer indices are zero-based positions in the receipt event array. See the [Starknet RPC schema](https://github.com/starkware-libs/starknet-specs/blob/v0.10.3/api/starknet_api_openrpc.json) and [Cairo ERC-20 interface](https://docs.openzeppelin.com/contracts-cairo/3.x/api/erc20).

## Two tabs, one transfer

In live mode, the app checks browser storage after the RPC lookup and again before exporting an unmarked result. To mark a transfer, it takes an exclusive [Web Lock](https://developer.mozilla.org/en-US/docs/Web/API/Web_Locks_API) for its normalized transaction hash. An IndexedDB read/write transaction checks and inserts the marker under that key. The app waits for the transaction to commit before reporting a new mark. This keeps competing tabs from both claiming the same transfer even when one has a stale localStorage view.

The original localStorage marker remains in use for earlier records and cross-tab notifications. If writing that marker fails, the new database transaction is aborted. These two storage systems cannot commit atomically. If the browser stops after writing the marker but before the database confirms it, a later check can conservatively report a used transfer. Review the invoice independently before booking. Live checks need browser storage, while saved examples work without it.

On a successful first mark the export changes to `status: REUSED` with `localMark: CREATED`. Another tab that learns about the mark can report `localMark: EXISTING`. Subsequent lookups of a marked transaction return `REUSED`. A match by itself never reserves anything. Reload older tabs before using this version. All participating tabs must share the same origin and browser storage. Clearing all site data removes these local marks.

The browser regression tests use the saved mainnet receipt with a local server, simulated RPC reads and isolated Chrome profiles. The optional test dependency is separate from the app. With Chrome installed, run the following from the repository root. Set CHROME to your Chrome executable if using another path.

```sh
npm ci --prefix test --ignore-scripts --no-audit --no-fund
npm test --prefix test
```

[View the automated replay](https://github.com/cloudtrain16/starknet-invoice-check/actions/workflows/receipts.yml).

## Hosted billing example

Two fictional workspaces share a payer and a merchant. Both have an invoice for 49 USDC. The same receipt passes both individual amount checks. How should a hosted service handle the collision?

Run the [offline example](examples/billing.test.mjs) with Node 22.22.0. It uses the experimental built-in SQLite module, two independent processes, synthetic receipts and a temporary database.

```sh
node --test examples/billing.test.mjs
```

[The review queue](examples/billing-review.mjs) has a single unique key per network and normalized transaction across all workspaces. The first matching submission creates a pending review. An identical retry leaves it pending. A competing workspace, invoice or changed payment binding freezes that review for both parties. Reopening the database and retrying either claim still returns CONFLICT. Neither result grants access, records revenue or identifies the rightful customer.

The example is separate from the public web app. A service would need to authenticate each request, load the invoice from its own records, use server-side verified receipts, restrict access to stored billing data and resolve disputes before granting service. Accepting client-supplied evidence could let a stranger block a valid review. The example assumes one payment per transaction and does not resolve multiple payments to the same invoice.

## Limits and privacy

The live lookup trusts one public RPC provider, PublicNode. It sends the transaction hash and block height. The endpoint also sees ordinary network metadata. Your invoice amount, expected payer and recipient inputs are evaluated locally. Opening the explorer sends the hash to that site. Exported records contain payment details.

A matching amount cannot establish the commercial purpose of a transfer, who controls an address, or ownership of an invoice. Browser marks are local to one origin and profile and can be cleared. They cannot prevent concurrent claims across devices. A multi-invoice transaction needs manual allocation. Check your shared ledger before recording payment. This tool never moves funds or posts ledger entries.
