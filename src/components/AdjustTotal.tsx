import { useState } from 'react';
import { useSQLiteContext } from 'expo-sqlite';

import { ConfirmSheet } from './ConfirmSheet';
import { NumberPadSheet } from './NumberPadSheet';
import { saveAdjustment } from '../db/repo';
import { writer } from '../device';
import { adjustDraft, adjustReadback, adjustSameWords, adjustSavedWords, adjustTitle, type AdjustTarget } from '../domain/adjust';
import { speak } from '../lib/speak';
import { syncAfterSave } from '../sync/app';

/**
 * ⚙ › হিসাব ঠিক করা (হাতে ক্যাশ / আজ বিক্রি): big number pad → "… থেকে … করবো?" হ্যাঁ / না → an
 * adjustments row (db v18). Nothing is saved without হ্যাঁ. Render `sheets` once on the screen.
 */
export function useAdjustTotal(onSaved: () => void) {
  const db = useSQLiteContext();
  const [open, setOpen] = useState<{ target: AdjustTarget; fromPoisha: number } | null>(null);
  const [ask, setAsk] = useState<{ target: AdjustTarget; fromPoisha: number; toPoisha: number } | null>(null);
  const [saving, setSaving] = useState(false);

  const start = (target: AdjustTarget, fromPoisha: number) => {
    setOpen({ target, fromPoisha });
    void speak(`${adjustTitle(target)} নতুন টাকা লিখে ঠিক আছে চাপুন।`);
  };

  const typed = (taka: number | null) => {
    if (!open) return;
    const d = adjustDraft(open.target, open.fromPoisha, taka === null ? null : taka * 100);
    setOpen(null);
    if (!d) {
      if (taka !== null) void speak(adjustSameWords(open.target));
      return;
    }
    setAsk({ target: d.target, fromPoisha: d.fromPoisha, toPoisha: d.toPoisha });
  };

  const save = async () => {
    if (!ask || saving) return;
    setSaving(true);
    try {
      await saveAdjustment(db, writer(), ask.target, ask.fromPoisha, ask.toPoisha);
      syncAfterSave();
      void speak(adjustSavedWords(ask.target, ask.toPoisha));
      onSaved();
    } finally {
      setSaving(false);
      setAsk(null);
    }
  };

  const sheets = (
    <>
      <NumberPadSheet
        visible={open !== null}
        title={open ? adjustTitle(open.target) : ''}
        prefix="৳"
        // a negative cash (more out than in) starts empty
        initial={open && open.fromPoisha >= 0 ? Math.round(open.fromPoisha / 100) : null}
        onDone={typed}
        onClose={() => setOpen(null)}
      />
      <ConfirmSheet
        visible={ask !== null}
        text={ask ? adjustReadback(ask.target, ask.fromPoisha, ask.toPoisha) : ''}
        busy={saving}
        onYes={() => void save()}
        onNo={() => setAsk(null)}
      />
    </>
  );

  return { start, sheets };
}
