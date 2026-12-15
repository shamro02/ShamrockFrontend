import { apiClient } from "../api/client";
import type { AdminRtpTables } from "../games/shared/serverRtpConfig";
import { getKenoDefaultConfig, parseKenoRtpConfig, type KenoGameId, type KenoGameSettings, type KenoRtpConfig } from "../games/shared/keno";
import type { VendorScopeHandlers } from "./VendorRtpScope";

const URL = "/api/admin/rtp-config/keno";

const same = (a: KenoGameSettings, b: KenoGameSettings) =>
  JSON.stringify([a.targetRtpPercent, a.bonusMultiplier, a.betLevels, a.paytable.slice(1)]) ===
  JSON.stringify([b.targetRtpPercent, b.bonusMultiplier, b.betLevels, b.paytable.slice(1)]);

/** The Vendor's Keno settings (null = it has none of its own) and the default ones. */
async function load(vendorId: string): Promise<{ own: KenoRtpConfig | null; shared: KenoRtpConfig }> {
  const [own, shared] = await Promise.all([
    apiClient.get<AdminRtpTables>(URL, { timeout: 8000, params: { vendorId } }),
    apiClient.get<AdminRtpTables>(URL, { timeout: 8000 }),
  ]);
  return {
    own: own.data.custom ? parseKenoRtpConfig(own.data.config) : null,
    shared: shared.data.config ? parseKenoRtpConfig(shared.data.config) : getKenoDefaultConfig(),
  };
}

/**
 * The Vendor picker's status / "Back to default" for ONE Keno game. A Vendor's own Keno settings
 * are one document for all the Keno games, so deleting it would reset the other games too: this
 * puts only this game back to the default, and deletes the document once no game in it differs.
 */
export function kenoVendorScope(id: KenoGameId): VendorScopeHandlers {
  return {
    isCustom: async (vendorId) => {
      const { own, shared } = await load(vendorId);
      return own !== null && !same(own[id], shared[id]);
    },
    reset: async (vendorId) => {
      const { own, shared } = await load(vendorId);
      if (!own) return;
      const next: KenoRtpConfig = { ...own, [id]: shared[id] };
      const differs = (Object.keys(next) as KenoGameId[]).some((g) => !same(next[g], shared[g]));
      if (differs) await apiClient.put(URL, { config: next }, { params: { vendorId } });
      else await apiClient.delete(URL, { params: { vendorId } });
    },
  };
}
