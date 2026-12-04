import { useEffect, useState } from "react";
import { ArrowRightLeft } from "lucide-react";
import { adminApi, Partner } from "./adminApi";
import { Modal, CANCEL_BUTTON, SAVE_BUTTON, LABEL, INPUT, apiError } from "./accountUi";

/**
 * Super Admin → "Move": puts a vendor under another sub-distributor (its players go with it), or a
 * sub-distributor under another distributor (its vendors and their players go with it). The server
 * checks it again (backEnd partnersController moveAccount).
 */
export function MoveModal({
  account,
  targetKind,
  onMoved,
  onClose,
}: {
  account: { id: string; username: string; currentParentId: string | null };
  /** Where it can go: a vendor → "sub-distributors", a sub-distributor → "distributors". */
  targetKind: "sub-distributors" | "distributors";
  onMoved: () => void;
  onClose: () => void;
}) {
  const [targets, setTargets] = useState<Partner[] | null>(null);
  const [parentId, setParentId] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const label = targetKind === "sub-distributors" ? "sub-distributor" : "distributor";

  useEffect(() => {
    adminApi
      .listPartners(targetKind)
      .then((list) => setTargets(list.filter((t) => t._id !== account.currentParentId)))
      .catch(() => setError(`Couldn't load the ${label}s.`));
  }, [targetKind, account.currentParentId, label]);

  const save = async () => {
    if (!parentId || saving) return;
    setSaving(true);
    setError(null);
    try {
      await adminApi.moveAccount(account.id, parentId);
      onMoved();
    } catch (err) {
      setError(apiError(err, "Couldn't move it."));
      setSaving(false);
    }
  };

  return (
    <Modal
      title={`Move ${account.username}`}
      subtitle={
        targetKind === "sub-distributors"
          ? "Choose the sub-distributor this vendor goes under. Its players go with it."
          : "Choose the distributor this sub-distributor goes under. Its vendors and their players go with it."
      }
      busy={saving}
      onClose={onClose}
      footer={
        <>
          {error && (
            <p role="alert" className="mb-3 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">
              {error}
            </p>
          )}
          <div className="flex justify-end gap-2">
            <button type="button" onClick={onClose} disabled={saving} className={CANCEL_BUTTON}>
              Cancel
            </button>
            <button type="button" onClick={() => void save()} disabled={!parentId || saving} className={SAVE_BUTTON}>
              <ArrowRightLeft size={16} />
              {saving ? "Moving…" : "Move"}
            </button>
          </div>
        </>
      }
    >
      <label htmlFor="move-target" className={LABEL}>
        New {label}
      </label>
      <select id="move-target" value={parentId} onChange={(e) => setParentId(e.target.value)} className={INPUT} disabled={!targets}>
        <option value="">{targets ? `Select a ${label}…` : "Loading…"}</option>
        {targets?.map((t) => (
          <option key={t._id} value={t._id}>
            {t.fullName ? `${t.fullName} (${t.username})` : t.username}
            {t.parentUsername ? ` — under ${t.parentUsername}` : ""}
          </option>
        ))}
      </select>
      {targets && targets.length === 0 && <p className="mt-2 text-xs text-amber-700">There's nowhere else to move it yet.</p>}
    </Modal>
  );
}
