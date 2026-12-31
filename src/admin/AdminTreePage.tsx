import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowRightLeft,
  Building2,
  ChevronRight,
  MinusSquare,
  Network,
  PlusSquare,
  RefreshCw,
  Store,
  TriangleAlert,
  type LucideIcon,
} from "lucide-react";
import { adminApi, StaffTree, TreeNode } from "./adminApi";
import { useDashboard } from "./dashboardContext";
import { MoveModal } from "./MoveModal";
import { CARD, CONTROL, GRAY_HEAD, GRAY_ICON, LabelSelect, Skel, useFitHeight, SuggestSearch, type Suggestion } from "./tableUi";

/**
 * Network → Tree: the staff tree the viewer can see, top-down
 * (Distributor → Sub-distributor → Vendor, each with the players under it).
 * Super Admin: the whole tree, the vendors not placed yet ("Unassigned"), and Move.
 * Search / type: the matching accounts, with the accounts above them (opened) for context.
 */

type Role = TreeNode["role"];
const ROLE_STYLE: Record<Role, { label: string; badge: string; tile: string; icon: LucideIcon }> = {
  distributor: { label: "Distributor", badge: "bg-violet-100 text-violet-700", tile: "bg-violet-50 text-violet-600 ring-violet-100", icon: Network },
  sub_distributor: { label: "Sub-distributor", badge: "bg-amber-100 text-amber-700", tile: "bg-amber-50 text-amber-600 ring-amber-100", icon: Building2 },
  vendor: { label: "Vendor", badge: "bg-sky-100 text-sky-700", tile: "bg-sky-50 text-sky-600 ring-sky-100", icon: Store },
};

type TypeFilter = "all" | Role;
const TYPES: { id: TypeFilter; label: string }[] = [
  { id: "all", label: "All types" },
  { id: "distributor", label: "Distributors" },
  { id: "sub_distributor", label: "Sub-distributors" },
  { id: "vendor", label: "Vendors" },
];

/** Columns of the tree rows (name · under · players · action). */
const COLS = "grid grid-cols-[minmax(0,1fr)_5.5rem_6.5rem_6.5rem] items-center gap-2 sm:grid-cols-[minmax(0,1fr)_7rem_8rem_7.5rem]";

interface Moving {
  id: string;
  username: string;
  currentParentId: string | null;
  targetKind: "sub-distributors" | "distributors";
}

/** Every id in the tree that has children (what "Expand all" opens). */
const parentsIn = (nodes: TreeNode[], out = new Set<string>()) => {
  for (const n of nodes) {
    if (n.children.length) {
      out.add(n.id);
      parentsIn(n.children, out);
    }
  }
  return out;
};

/**
 * The tree cut down to the accounts that match (and the accounts above them); `open` gets the ids
 * on the way to each match, so the matches show. No filter = the whole tree.
 */
function filterTree(nodes: TreeNode[], match: ((n: TreeNode) => boolean) | null, open: Set<string>): TreeNode[] {
  if (!match) return nodes;
  const out: TreeNode[] = [];
  for (const n of nodes) {
    const kids = filterTree(n.children, match, open);
    if (match(n) || kids.length) {
      if (kids.length) open.add(n.id);
      out.push({ ...n, children: match(n) && !kids.length ? n.children : kids });
    }
  }
  return out;
}

const countNodes = (nodes: TreeNode[]): number => nodes.reduce((sum, n) => sum + 1 + countNodes(n.children), 0);

/** The small role tag beside each name in the search list. */
const ROLE_TAG: Record<TreeNode["role"], string> = { distributor: "Distributor", sub_distributor: "Sub-distributor", vendor: "Vendor" };

export function AdminTreePage() {
  const { isAdmin } = useDashboard();
  const [data, setData] = useState<StaffTree | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [moving, setMoving] = useState<Moving | null>(null);
  const [search, setSearch] = useState("");
  const [type, setType] = useState<TypeFilter>("all");
  // the open accounts (by default the top level is open)
  const [open, setOpen] = useState<Set<string>>(new Set());
  const firstLoad = useRef(true);

  const load = useCallback(() => {
    setLoading(true);
    setError(null);
    adminApi
      .staffTree()
      .then((d) => {
        setData(d);
        if (firstLoad.current) {
          firstLoad.current = false;
          setOpen(new Set(d.tree.filter((n) => n.children.length).map((n) => n.id)));
        }
      })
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

  const q = search.trim().toLowerCase();
  // every name in the network for the search box's list (only the type picked, when one is)
  const treeNames = useMemo(() => {
    const out: Suggestion[] = [];
    const walk = (n: TreeNode) => {
      if (type === "all" || n.role === type) out.push({ id: n.id, label: n.username, sub: n.fullName, tag: ROLE_TAG[n.role] });
      n.children.forEach(walk);
    };
    [...(data?.tree ?? []), ...(data?.unassigned ?? [])].forEach(walk);
    return out.sort((a, b) => a.label.localeCompare(b.label));
  }, [data, type]);
  const filtering = q !== "" || type !== "all";
  const { tree, unassigned, forcedOpen } = useMemo(() => {
    const match = filtering
      ? (n: TreeNode) =>
          (type === "all" || n.role === type) && (!q || n.username.toLowerCase().includes(q) || (n.fullName ?? "").toLowerCase().includes(q))
      : null;
    const forced = new Set<string>();
    return {
      tree: filterTree(data?.tree ?? [], match, forced),
      unassigned: filterTree(data?.unassigned ?? [], match, forced),
      forcedOpen: forced,
    };
  }, [data, q, type, filtering]);
  // while filtering, the way to every match is open too
  const isOpen = (id: string) => open.has(id) || forcedOpen.has(id);
  const toggle = (id: string) =>
    setOpen((prev) => {
      const next = new Set(prev);
      if (isOpen(id)) {
        next.delete(id);
        forcedOpen.delete(id);
      } else next.add(id);
      return next;
    });
  const allParents = useMemo(() => parentsIn([...(data?.tree ?? []), ...(data?.unassigned ?? [])]), [data]);

  const total = countNodes(tree);
  const unassignedList = isAdmin ? unassigned : [];
  const nothing = data && data.tree.length === 0 && (data.unassigned?.length ?? 0) === 0;

  // the tree fills the rest of the screen; only it scrolls
  const treeBox = useRef<HTMLDivElement>(null);
  const treeMax = useFitHeight(treeBox);

  return (
    <div className="space-y-2 sm:space-y-3">
      {/* Filters: one row on desktop */}
      <div className="grid grid-cols-2 gap-2 md:grid-cols-6 xl:flex xl:items-stretch">
        <SuggestSearch value={search} onChange={setSearch} options={treeNames} placeholder="Search network..." ariaLabel="Search the network by username or name" noun="accounts" className="col-span-2 md:col-span-4 xl:min-w-0 xl:flex-1" />
        <LabelSelect label="Type" labelShown="never" value={type} options={TYPES} onChange={setType} className="col-span-2 md:col-span-2 xl:w-[220px] xl:flex-none" />
        <span className="hidden w-px self-stretch bg-slate-300 xl:block" aria-hidden />
        <button
          type="button"
          onClick={() => setOpen(new Set(allParents))}
          className={`flex items-center justify-center gap-2 px-3 font-semibold text-sky-700 md:col-span-2 xl:flex-none xl:px-4 ${CONTROL}`}
        >
          <PlusSquare size={17} />
          Expand all
        </button>
        <button
          type="button"
          onClick={() => {
            setOpen(new Set());
            forcedOpen.clear();
          }}
          className={`flex items-center justify-center gap-2 px-3 font-semibold text-sky-700 md:col-span-2 xl:flex-none xl:px-4 ${CONTROL}`}
        >
          <MinusSquare size={17} />
          Collapse all
        </button>
        <button
          type="button"
          onClick={load}
          disabled={loading}
          className={`col-span-2 flex items-center justify-center gap-2 px-3 font-semibold disabled:opacity-60 md:col-span-2 xl:ml-auto xl:flex-none xl:px-4 ${CONTROL}`}
        >
          <RefreshCw size={16} className={`text-sky-600 ${loading ? "animate-spin" : ""}`} />
          Refresh
        </button>
      </div>

      {error && (
        <p role="alert" className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">
          {error}
        </p>
      )}

      {/* Unassigned vendors: an action item, so first */}
      {unassignedList.length > 0 && (
        <section className={`overflow-hidden border-l-4 border-l-amber-500 ${CARD}`}>
          <div className="flex items-start gap-3 px-3 py-2.5 sm:px-4">
            <span className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-lg bg-amber-50 text-amber-600 ring-1 ring-amber-100 sm:h-10 sm:w-10">
              <TriangleAlert className="h-5 w-5" />
            </span>
            <div className="min-w-0">
              <h2 className="flex items-center gap-2 text-base font-bold text-slate-900 sm:text-lg">
                Unassigned vendors
                <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-bold text-amber-700">{unassignedList.length}</span>
              </h2>
              <p className="text-xs text-amber-800 sm:text-sm">These vendors aren't under a sub-distributor yet. Use Move to place each one.</p>
            </div>
          </div>
          <div className="overflow-x-auto">
            <div className="min-w-[560px]">
              <HeadRow first="Vendor" />
              <ul>
                {unassignedList.map((node, i) => (
                  <TreeRow
                    key={node.id}
                    node={node}
                    parentId={null}
                    depth={1}
                    last={i === unassignedList.length - 1}
                    guides={[]}
                    canMove
                    isOpen={isOpen}
                    toggle={toggle}
                    onMove={onMove}
                    stripe={i % 2 === 1}
                  />
                ))}
              </ul>
            </div>
          </div>
        </section>
      )}

      {/* The tree */}
      <section className={`overflow-hidden ${CARD}`}>
        <div className={`flex flex-wrap items-center justify-between gap-x-3 gap-y-2 px-3 py-2.5 sm:h-[60px] sm:flex-nowrap sm:px-4 sm:py-0 ${GRAY_HEAD}`}>
          <div className="flex min-w-0 items-center gap-3">
            <span className={`flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-lg sm:h-9 sm:w-9 ${GRAY_ICON}`}>
              <Network className="h-4 w-4 sm:h-[18px] sm:w-[18px]" />
            </span>
            <h2 className="truncate text-base font-bold text-white sm:text-lg">Network tree</h2>
            <span className="flex-shrink-0 rounded-full bg-white/10 px-2.5 py-0.5 text-xs font-medium text-slate-200 ring-1 ring-white/10">
              {loading && !data ? "…" : `${total} ${filtering ? "shown" : total === 1 ? "account" : "accounts"}`}
            </span>
          </div>
        </div>
        <p className="border-b border-slate-200 bg-white px-3 py-2 text-xs text-slate-600 sm:px-4 sm:text-[13px] xl:truncate xl:whitespace-nowrap">
          {isAdmin
            ? "Everyone under you: distributors, their sub-distributors, their vendors, and the players under each."
            : "Everyone under you, and the players under each."}
        </p>

        <div ref={treeBox} className="flex flex-col overflow-auto overscroll-contain" style={treeMax ? { height: treeMax } : undefined}>
          <div className="min-w-[560px]">
            <div className="sticky top-0 z-10">
              <HeadRow first="Account" />
            </div>
            {loading && !data && (
              <ul aria-hidden>
                {Array.from({ length: 12 }, (_, i) => (
                  <li key={i} className={`${COLS} border-b border-slate-200/80 px-3 py-1.5 sm:px-4 ${i % 2 ? "bg-slate-50/70" : "bg-white"}`}>
                    <span className="flex min-w-0 items-center gap-2" style={{ paddingLeft: (i % 3) * 26 }}>
                      <Skel className="h-6 w-6 flex-shrink-0" />
                      <Skel className={i % 2 ? "w-28" : "w-36"} />
                    </span>
                    <Skel className="w-10" />
                    <Skel className="w-12" />
                    <Skel className="h-7 w-16" />
                  </li>
                ))}
              </ul>
            )}
            {tree.length > 0 && (
              <ul>
                {tree.map((node, i) => (
                  <TreeRow
                    key={node.id}
                    node={node}
                    parentId={null}
                    depth={0}
                    last={i === tree.length - 1}
                    guides={[]}
                    canMove={isAdmin}
                    isOpen={isOpen}
                    toggle={toggle}
                    onMove={onMove}
                    stripe={i % 2 === 1}
                  />
                ))}
              </ul>
            )}
          </div>
          {tree.length === 0 && !(loading && !data) && (
            <div className="flex flex-1 flex-col items-center justify-center gap-1.5 px-3 py-10 text-center">
              {loading && !data ? (
                <p className="text-sm text-slate-500">Loading…</p>
              ) : (
                <>
                  <Network className="h-10 w-10 text-sky-500" strokeWidth={1.8} />
                  <p className="text-lg font-bold text-slate-900">{nothing ? "Nobody under you yet" : filtering ? "No matches" : "No accounts in the tree yet"}</p>
                  <p className="text-sm text-slate-500">
                    {nothing
                      ? "Add a distributor under Network → Distributors to start the tree."
                      : filtering
                        ? "Nothing in the tree matches this search or type."
                        : "Place the unassigned vendors above to build the tree."}
                  </p>
                </>
              )}
            </div>
          )}
        </div>
      </section>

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

function HeadRow({ first }: { first: string }) {
  return (
    <div className={`${COLS} border-b border-slate-200 bg-slate-100 px-3 py-2 text-xs font-semibold uppercase tracking-wide text-slate-600 sm:px-4 sm:text-[13px]`}>
      <span className="pl-12">{first}</span>
      <span>Under</span>
      <span>Players</span>
      <span>Action</span>
    </div>
  );
}

/** Indent per level, and where each level's line runs (px from the row's left padding). */
const STEP = 26;
const lineX = (level: number) => level * STEP + 11;

function TreeRow({
  node,
  parentId,
  depth,
  last,
  guides,
  canMove,
  isOpen,
  toggle,
  onMove,
  stripe,
}: {
  node: TreeNode;
  parentId: string | null;
  depth: number;
  /** The last of its siblings (its line stops half way). */
  last: boolean;
  /** For each level above: does a line still run down past this row? */
  guides: boolean[];
  canMove: boolean;
  isOpen: (id: string) => boolean;
  toggle: (id: string) => void;
  onMove: (node: TreeNode, parentId: string | null) => void;
  stripe: boolean;
}) {
  const style = ROLE_STYLE[node.role];
  const Icon = style.icon;
  const hasChildren = node.children.length > 0;
  const open = hasChildren && isOpen(node.id);
  // distributors sit directly under the Super Admin: nothing to move them to
  const movable = canMove && node.role !== "distributor";

  return (
    <li>
      <div className={`${COLS} border-b border-slate-200/80 px-3 py-1.5 transition-colors hover:bg-sky-50/60 sm:px-4 ${stripe ? "bg-slate-50/70" : "bg-white"}`}>
        <div className="relative flex min-w-0 items-center gap-2.5" style={{ paddingLeft: depth * STEP }}>
          {/* the tree lines: the levels above that continue, then this row's own branch */}
          {guides.map((on, level) =>
            on ? <span key={level} className="absolute -bottom-1.5 -top-1.5 w-px bg-slate-300" style={{ left: lineX(level) }} aria-hidden /> : null
          )}
          {depth > 0 && (
            <>
              <span
                className={`absolute -top-1.5 w-px bg-slate-300 ${last ? "h-[calc(50%+6px)]" : "-bottom-1.5"}`}
                style={{ left: lineX(depth - 1) }}
                aria-hidden
              />
              <span className="absolute top-1/2 h-px bg-slate-300" style={{ left: lineX(depth - 1), width: STEP - 11 }} aria-hidden />
              <span className="absolute top-1/2 h-1.5 w-1.5 -translate-y-1/2 rounded-full bg-slate-300" style={{ left: lineX(depth - 1) - 2.5 }} aria-hidden />
            </>
          )}
          {hasChildren ? (
            <button
              type="button"
              onClick={() => toggle(node.id)}
              aria-expanded={open}
              aria-label={open ? `Collapse ${node.username}` : `Expand ${node.username}`}
              className="relative z-[1] flex h-6 w-6 flex-shrink-0 items-center justify-center rounded-md text-slate-500 hover:bg-slate-200"
            >
              <ChevronRight size={16} className={`transition-transform ${open ? "rotate-90" : ""}`} />
            </button>
          ) : (
            <span className="h-6 w-6 flex-shrink-0" />
          )}
          <span className={`flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-lg ring-1 ${style.tile}`}>
            <Icon size={17} />
          </span>
          <span className={`hidden flex-shrink-0 rounded-md px-2 py-0.5 text-[11px] font-bold uppercase tracking-wide sm:inline ${style.badge}`}>{style.label}</span>
          <span className={`truncate font-semibold ${node.disabled ? "text-slate-400 line-through" : "text-slate-900"}`}>{node.username}</span>
          {node.fullName && <span className="hidden truncate text-sm text-slate-500 md:inline">{node.fullName}</span>}
          {node.disabled && <span className="flex-shrink-0 rounded bg-slate-400 px-1.5 py-0.5 text-[10px] font-medium text-white">off</span>}
        </div>
        <span className="text-sm text-slate-600">{node.role !== "vendor" ? `${node.children.length} under` : "—"}</span>
        <span className="text-sm font-medium text-slate-800">
          {node.playerCount} {node.playerCount === 1 ? "player" : "players"}
        </span>
        <span>
          {movable && (
            <button
              type="button"
              onClick={() => onMove(node, parentId)}
              aria-label={`Move ${node.username}`}
              className="flex h-8 items-center gap-1.5 rounded-lg border border-sky-300 bg-white px-3 text-sm font-semibold text-sky-700 shadow-sm transition hover:border-sky-400 hover:bg-sky-50"
            >
              <ArrowRightLeft size={15} />
              Move
            </button>
          )}
        </span>
      </div>
      {open && (
        <ul>
          {node.children.map((child, i) => (
            <TreeRow
              key={child.id}
              node={child}
              parentId={node.id}
              depth={depth + 1}
              last={i === node.children.length - 1}
              guides={depth > 0 ? [...guides, !last] : guides}
              canMove={canMove}
              isOpen={isOpen}
              toggle={toggle}
              onMove={onMove}
              stripe={stripe}
            />
          ))}
        </ul>
      )}
    </li>
  );
}
