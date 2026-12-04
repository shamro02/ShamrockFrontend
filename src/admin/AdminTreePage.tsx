import { useCallback, useEffect, useState } from "react";
import { ArrowRightLeft, ChevronDown, ChevronRight, Network, RefreshCw } from "lucide-react";
import { AdminPageHeader } from "./AdminPageHeader";
import { adminApi, StaffTree, TreeNode } from "./adminApi";
import { useDashboard } from "./dashboardContext";
import { MoveModal } from "./MoveModal";

/**
 * Network → Tree: the staff tree the viewer can see, top-down
 * (Distributor → Sub-distributor → Vendor, each with the players under it).
 * Super Admin: the whole tree, the vendors not placed yet ("Unassigned"), and Move.
 */

const ROLE_STYLE: Record<TreeNode["role"], { label: string; badge: string }> = {
  distributor: { label: "Distributor", badge: "bg-violet-100 text-violet-700" },
  sub_distributor: { label: "Sub-distributor", badge: "bg-amber-100 text-amber-700" },
  vendor: { label: "Vendor", badge: "bg-sky-100 text-sky-700" },
};

interface Moving {
  id: string;
  username: string;
  currentParentId: string | null;
  targetKind: "sub-distributors" | "distributors";
}

export function AdminTreePage() {
  const { isAdmin } = useDashboard();
  const [data, setData] = useState<StaffTree | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [moving, setMoving] = useState<Moving | null>(null);

  const load = useCallback(() => {
    setLoading(true);
    setError(null);
    adminApi
      .staffTree()
      .then(setData)
      .catch(() => setError("Couldn't load the tree."))
      .finally(() => setLoading(false));
  }, []);
  useEffect(load, [load]);

  const onMove = (node: TreeNode, parentId: string | null) =>
    setMoving({
      id: node.id,
      username: node.username,
      currentParentId: parentId,
      targetKind: node.role === "vendor" ? "sub-distributors" : "distributors",
    });

  const empty = data && data.tree.length === 0 && (data.unassigned?.length ?? 0) === 0;

  return (
    <div>
      <AdminPageHeader
        title="Tree"
        description={
          isAdmin
            ? "Everyone under you: distributors, their sub-distributors, their vendors, and the players under each."
            : "Everyone under you, and the players under each."
        }
        actions={
          <button
            type="button"
            onClick={load}
            disabled={loading}
            className="flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            <RefreshCw size={15} className={loading ? "animate-spin" : ""} />
            Refresh
          </button>
        }
      />

      {error && (
        <p role="alert" className="mb-4 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">
          {error}
        </p>
      )}
      {loading && !data && <p className="py-6 text-center text-sm text-slate-500">Loading…</p>}
      {empty && (
        <div className="flex flex-col items-center gap-2 rounded-xl border border-dashed border-slate-300 bg-white py-10 text-center text-sm text-slate-500">
          <Network size={28} className="text-slate-400" />
          Nobody under you yet.
        </div>
      )}

      {data && data.tree.length > 0 && (
        <div className="rounded-xl border border-slate-200 bg-white p-3">
          <ul className="space-y-1">
            {data.tree.map((node) => (
              <TreeRow key={node.id} node={node} parentId={null} depth={0} canMove={isAdmin} onMove={onMove} />
            ))}
          </ul>
        </div>
      )}

      {isAdmin && data?.unassigned && data.unassigned.length > 0 && (
        <div className="mt-6 rounded-xl border border-amber-200 bg-amber-50/60 p-3">
          <h2 className="mb-1 text-sm font-semibold text-amber-800">Unassigned vendors ({data.unassigned.length})</h2>
          <p className="mb-3 text-xs text-amber-700">These vendors aren't under a sub-distributor yet. Use Move to place each one.</p>
          <ul className="space-y-1">
            {data.unassigned.map((node) => (
              <TreeRow key={node.id} node={node} parentId={null} depth={0} canMove onMove={onMove} />
            ))}
          </ul>
        </div>
      )}

      {moving && (
        <MoveModal
          account={{ id: moving.id, username: moving.username, currentParentId: moving.currentParentId }}
          targetKind={moving.targetKind}
          onMoved={() => {
            setMoving(null);
            load();
          }}
          onClose={() => setMoving(null)}
        />
      )}
    </div>
  );
}

function TreeRow({
  node,
  parentId,
  depth,
  canMove,
  onMove,
}: {
  node: TreeNode;
  parentId: string | null;
  depth: number;
  canMove: boolean;
  onMove: (node: TreeNode, parentId: string | null) => void;
}) {
  const [open, setOpen] = useState(depth < 1);
  const style = ROLE_STYLE[node.role];
  const hasChildren = node.children.length > 0;
  // distributors sit directly under the Super Admin: nothing to move them to
  const movable = canMove && node.role !== "distributor";

  return (
    <li>
      <div className="group flex items-center gap-2 rounded-lg px-2 py-1.5 hover:bg-slate-50" style={{ paddingLeft: `${depth * 22 + 8}px` }}>
        {hasChildren ? (
          <button
            type="button"
            onClick={() => setOpen((v) => !v)}
            aria-expanded={open}
            aria-label={open ? `Collapse ${node.username}` : `Expand ${node.username}`}
            className="flex h-5 w-5 items-center justify-center rounded text-slate-500 hover:bg-slate-200"
          >
            {open ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
          </button>
        ) : (
          <span className="h-5 w-5" />
        )}
        <span className={`rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${style.badge}`}>{style.label}</span>
        <span className={`text-sm font-medium ${node.disabled ? "text-slate-400 line-through" : "text-slate-800"}`}>{node.username}</span>
        {node.fullName && <span className="hidden text-xs text-slate-500 sm:inline">{node.fullName}</span>}
        {node.disabled && <span className="rounded bg-slate-400 px-1.5 py-0.5 text-[10px] font-medium text-white">off</span>}
        <span className="ml-auto flex items-center gap-3">
          {node.role !== "vendor" && <span className="text-xs text-slate-500">{node.children.length} under</span>}
          <span className="text-xs font-medium text-slate-600">
            {node.playerCount} {node.playerCount === 1 ? "player" : "players"}
          </span>
          {movable && (
            <button
              type="button"
              onClick={() => onMove(node, parentId)}
              title="Move"
              aria-label={`Move ${node.username}`}
              className="flex items-center gap-1 rounded-md border border-slate-200 px-2 py-0.5 text-xs text-slate-600 hover:bg-white hover:text-indigo-600"
            >
              <ArrowRightLeft size={13} />
              Move
            </button>
          )}
        </span>
      </div>
      {open && hasChildren && (
        <ul className="space-y-1">
          {node.children.map((child) => (
            <TreeRow key={child.id} node={child} parentId={node.id} depth={depth + 1} canMove={canMove} onMove={onMove} />
          ))}
        </ul>
      )}
    </li>
  );
}
