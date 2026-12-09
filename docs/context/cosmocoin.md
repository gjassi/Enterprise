# CosmoCoin and the ledger

CosmoCoin (CC) is the user's **personal** currency, entirely separate from company credits. The wallet's tone is serious; jokes belong to the shops and bureaus around it.

## Rules

- **Integer minor units everywhere:** 1 CC = 100 (`CC_UNITS`). Only `formatCC` turns amounts into text; `parseCC` reads them.
- **One writer:** `packages/server/src/wallet/ledger.ts` is the only code that changes a balance. Everything else calls `post(tx, userId, { amount, kind, memo, ref })`.
- **Kinds:** every posting has a kind from `WALLET_KINDS` (`shared/src/wallet.ts`), which is also the statement label. Add one per feature (`slots`, `blackjack`, `bounty`, …).
- **Refs make payouts idempotent:** a posting with a `ref` applies at most once per user, and re-posting returns the first entry with `duplicate: true`. Use refs for anything that should pay once: `halt:<case>`, `golf:<case>:<tier>`, and later `census:<plot>:<tick>`.
- **Reading back what's been paid:** `refsWithPrefix(tx, userId, 'halt:')`. A feature whose only state is "paid or not" needs no table of its own.
- **Never negative:** `post` refuses a posting that would take the balance below zero. To check before acting (can they cover this bet?), call `getAccount(tx, userId, { lock: true })` in the same transaction.
- **Price first, post second:** work out a price or prize in the feature's own module, then post the number. Pricing can become dynamic later without touching the ledger.

## Server pattern

```ts
return db.transaction(async (tx) => {
  const acct = await getAccount(tx, userId, { lock: true });
  if (!acct) throw new WalletError('…open a CosmoBank account…');
  const { entry, duplicate } = await post(tx, userId, { amount, kind: 'bounty', ref, memo });
  …
});
// catch WalletError → reply.code(400).send({ error: e.message })
```

## Balance thinking

The opening deposit is **100 CC**. Lucky Nebula is a fair or negative-sum sink, Customs is a shop, and the Halting Bureau is a one-time pool of about 200 CC. A new earning feature should name its **lever**: a once-only ref, a cap per period, a cooldown, decay, or rent.
