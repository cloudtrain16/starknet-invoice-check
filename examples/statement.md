# Four payments, one order candidate

A seller's statement balances at **1.00 USDC**. The same reference appears on two different transfers. Which receipts should the seller check before crediting an order?

This offline example uses four fictional Starknet transfers of native USDC to one collection address. All four pass the token, sender, amount and destination checks against their respective statement rows.

| Transaction | Reference on file | Gross USDC | What the operator sees |
| --- | --- | ---: | --- |
| `0xa0` | R-7 | 0.25 | Check both R-7 payments against the order history. |
| `0xa1` | R-7 | 0.25 | A second transfer with the same reference. Keep both receipts. |
| `0xa2` | Missing | 0.25 | No local sale record. Check other sales records before attributing the funds. |
| `0xa3` | R-8 | 0.25 | A single candidate. Confirm it against the seller's original order. |

**0.75 USDC needs further investigation.** The remaining 0.25 has one candidate reference in this sample. No order has been credited, no funds have been held and no customer's identity has been established. A buyer can supply the wrong reference even if it is unique.

## Verify the result

[View the report](statement.json) · [Inspect the fictional inputs](statement.mjs) · [See the checks](statement.test.mjs)

Run from the repository root with Node.js 22.22.0. No installation, account, wallet or network is needed for this example.

```sh
node examples/statement.mjs
node --test examples/statement.test.mjs
```

Change R-8 to R-7 in the sample and run the first command again. The entire 1.00 USDC now needs further investigation. Repeating a transaction hash instead stops the report to prevent double counting.

## Scope of a paid pilot

One possible pilot compares one synthetic statement layout with prepared receipts and a separate fictional order register. The output would list each discrepancy and its reason, plus a repeatable acceptance test. A useful test is whether changing the row order, repeating a transaction or reusing a buyer reference changes which receipts get flagged.

The example above works with normalized payment rows, integer amounts in millionths of USDC and one credit per transaction. It compares the **gross** transfer to the collection address. It assumes complete inputs for one batch. It does not import provider files, verify statement completeness, calculate commissions, check withdrawals, link customers across batches or authorize delivery.

[Discuss a pilot](https://github.com/cloudtrain16/starknet-invoice-check/issues/new?template=integration.yml) using a fictional scenario only. GitHub issues are public. Keep personal data, real transaction details and credentials private.
