import { useEffect, useState } from 'react';
import { useSQLiteContext } from 'expo-sqlite';

import { getSetup, ledgerCustomer } from '../db/repo';
import { getDevice } from '../device';
import { splitItems, splitLine } from '../domain/goodsSplit';
import { entryText, goodsText, waNumber } from '../domain/reminder';
import { dayLabel } from '../lib/bn';
import { speak } from '../lib/speak';
import { onSplitDone, type SplitDone } from '../lib/splitGoods';
import { openWhatsapp } from '../lib/whatsapp';
import { ConfirmSheet } from './ConfirmSheet';

interface Tell {
  name: string;
  phone: string;
  text: string;
}

/**
 * Gemini finished a বাকি's goods (lib/splitGoods): "<নাম>কে হোয়াটসঅ্যাপে বাকির হিসাব পাঠাবো?"
 * on whatever screen is open, one at a time. হ্যাঁ opens WhatsApp with the product list
 * (reminder.goodsText), or with the goods as said when Gemini made no list (entryText).
 * Only for a customer with a usable number.
 */
export function SplitTell() {
  const db = useSQLiteContext();
  const [queue, setQueue] = useState<Tell[]>([]);

  useEffect(
    () =>
      onSplitDone((d: SplitDone) => {
        void (async () => {
          try {
            const l = await ledgerCustomer(db, d.ledgerId);
            const c = l?.customer;
            if (!l || !c?.phone || !waNumber(c.phone)) return;
            const { shopName } = await getSetup(db, getDevice().id);
            const items = splitItems(JSON.stringify(d.items));
            const text = items
              ? goodsText(dayLabel(l.at), d.amountPoisha, items.map(splitLine), c.balance_poisha, shopName)
              : entryText('baki', d.amountPoisha, c.balance_poisha, shopName, d.goods);
            setQueue((q) => [...q, { name: c.name, phone: c.phone!, text }]);
          } catch (e) {
            console.warn('split tell failed', e);
          }
        })();
      }),
    [db],
  );

  const head = queue[0] ?? null;

  const answer = async (yes: boolean) => {
    if (!head) return;
    setQueue((q) => q.slice(1));
    if (yes && !(await openWhatsapp(head.phone, head.text))) void speak('এই ফোনে হোয়াটসঅ্যাপ পাওয়া গেল না।');
  };

  return (
    <ConfirmSheet
      visible={head !== null}
      text={head ? `${head.name}কে হোয়াটসঅ্যাপে বাকির হিসাব পাঠাবো? ঠিক আছে?` : ''}
      onYes={() => void answer(true)}
      onNo={() => void answer(false)}
    />
  );
}
