// Apart from index.js, because only pages that send something need this code.
import { chain, transactionLink } from '../config/chain.js';
import { h } from '../lib/dom.js';
import { toast } from '../ui/toast.js';
import { announceConfirmed, storage, wallet } from './index.js';
import { createTransactions } from './tx.js';

const transactions = createTransactions({
  wallet,
  chainId: chain.id,
  storage,
  onConfirmed: announceConfirmed,
});

export const { runSteps } = transactions;

/** Says how the transactions ended that an earlier page sent. */
export const watchEarlier = () =>
  transactions.resume((label, { status, hash, message }) => {
    const done = status === 'confirmed';
    toast({
      tone: done ? 'done' : status === 'failed' ? 'bad' : 'info',
      text: done ? `${label}: confirmed.` : `${label}: ${message}`,
      action:
        hash &&
        h(
          'a',
          { href: transactionLink(hash), target: '_blank', rel: 'noreferrer' },
          'View on explorer',
        ),
    });
  });
