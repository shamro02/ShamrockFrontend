import { Suspense, lazy } from "react";
import { BrowserRouter, Routes, Route, Navigate, useLocation } from "react-router-dom";
import { AuthProvider, useAuth } from "./context/AuthContext";
import { Navbar } from "./components/Navbar";
import { FullscreenHelper } from "./components/FullscreenHelper";
import { InspectLock } from "./components/InspectLock";
import { RotatePhone } from "./components/RotatePhone";
import { IOSFullscreen } from "./components/IOSFullscreen";
import { AndroidChromeFullscreen } from "./components/AndroidChromeFullscreen";
import { IS_ANDROID_CHROME, IS_IOS, IS_NATIVE, USES_ROTATE_SCREEN } from "./platform";
import { isPortraitGamePath } from "./games/registry";
import { NativeAppBridge } from "./native/NativeAppBridge";
import { ProtectedRoute } from "./components/ProtectedRoute";
import { RequireVendor } from "./components/RequireAdmin";
import { KENO_RTP_PAGES } from "./admin/kenoPages";
import { STAFF_LOGIN_PATHS, firstSegment, isStaffPage, looksLikeVendorSlug, staffPortalAt, vendorBase, type StaffPortal } from "./admin/vendorPath";
// import { HomePage } from "./pages/HomePage"; // "/" now renders Home2Page
import { LoginModalProvider, LoginRedirect } from "./context/LoginModalContext";
import { UserPanelPage } from "./pages/UserPanelPage";
import { GamePage } from "./pages/GamePage";
import { GraphicsRecovery } from "./games/shared/GraphicsRecovery";
import { IdleLogout } from "./auth/IdleLogout";
import { DesktopFullscreen } from "./components/DesktopFullscreen";
import { SessionGuard } from "./auth/SessionGuard";
import { LogoutSpinner } from "./components/LogoutSpinner";
import { MaintenanceGate } from "./components/MaintenanceGate";
import { GameAccessGate } from "./components/GameAccessGate";
// Tiger Strike: loaded only when opened, like every other game (imported up front it put the whole
// game and PixiJS into the main script every visitor downloads first).
import { GameLoadingFallback } from "./games/shared/LoadingScreen";
const TigerStrikeGame = lazy(() => import("./games/TigerStrike/TigerStrikeGame").then((m) => ({ default: m.TigerStrikeGame })));
import { hasOwnDashboard } from "./auth/roles";

const AdminLayout = lazy(() => import("./admin/AdminLayout").then((m) => ({ default: m.AdminLayout })));
const AdminOverviewPage = lazy(() =>
  import("./admin/AdminOverviewPage").then((m) => ({ default: m.AdminOverviewPage }))
);
const AdminEarningsPage = lazy(() =>
  import("./admin/AdminEarningsPage").then((m) => ({ default: m.AdminEarningsPage }))
);
const AdminUsersPage = lazy(() => import("./admin/AdminUsersPage").then((m) => ({ default: m.AdminUsersPage })));
const AdminAddVendorPage = lazy(() =>
  import("./admin/AdminAddVendorPage").then((m) => ({ default: m.AdminAddVendorPage }))
);
// the staff tree: distributors / sub-distributors pages and the tree view
const AdminPartnersPage = lazy(() =>
  import("./admin/AdminPartnersPage").then((m) => ({ default: m.AdminPartnersPage }))
);
const AdminTreePage = lazy(() => import("./admin/AdminTreePage").then((m) => ({ default: m.AdminTreePage })));
const AdminVendorRewardPage = lazy(() =>
  import("./admin/AdminVendorRewardPage").then((m) => ({ default: m.AdminVendorRewardPage }))
);
const AdminVendorPoolsPage = lazy(() =>
  import("./admin/AdminVendorPoolsPage").then((m) => ({ default: m.AdminVendorPoolsPage }))
);
const AdminVendorReportPage = lazy(() =>
  import("./admin/AdminVendorReportPage").then((m) => ({ default: m.AdminVendorReportPage }))
);
const AdminProfilePage = lazy(() => import("./admin/AdminProfilePage").then((m) => ({ default: m.AdminProfilePage })));
const AdminAnnouncementsPage = lazy(() =>
  import("./admin/AdminAnnouncementsPage").then((m) => ({ default: m.AdminAnnouncementsPage }))
);
const AdminPlayerDetailPage = lazy(() =>
  import("./admin/AdminPlayerDetailPage").then((m) => ({ default: m.AdminPlayerDetailPage }))
);
const AdminTransactionsPage = lazy(() =>
  import("./admin/AdminTransactionsPage").then((m) => ({ default: m.AdminTransactionsPage }))
);
const AdminJackpotPage = lazy(() => import("./admin/AdminJackpotPage").then((m) => ({ default: m.AdminJackpotPage })));
const AdminLobbyGamesPage = lazy(() =>
  import("./admin/AdminLobbyGamesPage").then((m) => ({ default: m.AdminLobbyGamesPage }))
);
const AdminGamesOnOffPage = lazy(() =>
  import("./admin/AdminGamesOnOffPage").then((m) => ({ default: m.AdminGamesOnOffPage }))
);
const AdminGameHoldPage = lazy(() => import("./admin/AdminGameHoldPage").then((m) => ({ default: m.AdminGameHoldPage })));
const AdminHouseTesterPage = lazy(() => import("./admin/AdminHouseTesterPage").then((m) => ({ default: m.AdminHouseTesterPage })));
const AdminHoldReportPage = lazy(() => import("./admin/AdminHoldReportPage").then((m) => ({ default: m.AdminHoldReportPage })));
const AdminVendorEarningsPage = lazy(() =>
  import("./admin/AdminVendorEarningsPage").then((m) => ({ default: m.AdminVendorEarningsPage }))
);
const AdminBalanceReportPage = lazy(() =>
  import("./admin/AdminBalanceReportPage").then((m) => ({ default: m.AdminBalanceReportPage }))
);
const AdminJackpotRecordsPage = lazy(() =>
  import("./admin/AdminJackpotRecordsPage").then((m) => ({ default: m.AdminJackpotRecordsPage }))
);
const AdminWithdrawalsPage = lazy(() =>
  import("./admin/AdminWithdrawalsPage").then((m) => ({ default: m.AdminWithdrawalsPage }))
);
const AdminForceOutcomePage = lazy(() =>
  import("./admin/AdminForceOutcomePage").then((m) => ({ default: m.AdminForceOutcomePage }))
);
const RtpTableSwitcher = lazy(() => import("./admin/RtpTableSwitcher").then((m) => ({ default: m.RtpTableSwitcher })));
const VendorRtpScope = lazy(() => import("./admin/VendorRtpScope").then((m) => ({ default: m.VendorRtpScope })));
/** Tiger Strike keeps its per-Vendor settings on its own admin routes. */
const TIGER_STRIKE_VENDOR_SCOPE = {
  isCustom: (vendorId: string) => import("./admin/adminApi").then((m) => m.adminApi.vendorHasOwnTigerStrikeConfig(vendorId)),
  reset: (vendorId: string) => import("./admin/adminApi").then((m) => m.adminApi.resetVendorTigerStrikeConfig(vendorId)),
};
const AdminRtpPage = lazy(() => import("./admin/AdminRtpPage").then((m) => ({ default: m.AdminRtpPage })));
const AdminBuffaloRtpPage = lazy(() =>
  import("./admin/AdminBuffaloRtpPage").then((m) => ({ default: m.AdminBuffaloRtpPage }))
);
const AdminTigerStrikePage = lazy(() =>
  import("./admin/AdminTigerStrikePage").then((m) => ({ default: m.AdminTigerStrikePage }))
);
const AdminSizzlingRtpPage = lazy(() =>
  import("./admin/AdminSizzlingRtpPage").then((m) => ({ default: m.AdminSizzlingRtpPage }))
);
const AdminLifeOfLuxuryRtpPage = lazy(() =>
  import("./admin/AdminLifeOfLuxuryRtpPage").then((m) => ({ default: m.AdminLifeOfLuxuryRtpPage }))
);
const AdminTheFinerThingRtpPage = lazy(() =>
  import("./admin/AdminTheFinerThingRtpPage").then((m) => ({ default: m.AdminTheFinerThingRtpPage }))
);
const AdminGeneralRtpPage = lazy(() =>
  import("./admin/AdminGeneralRtpPage").then((m) => ({ default: m.AdminGeneralRtpPage }))
);
const AdminPresident47RtpPage = lazy(() =>
  import("./admin/AdminPresident47RtpPage").then((m) => ({ default: m.AdminPresident47RtpPage }))
);
const AdminCrazy7RtpPage = lazy(() => import("./admin/AdminCrazy7RtpPage").then((m) => ({ default: m.AdminCrazy7RtpPage })));
const AdminGoldBar7sRtpPage = lazy(() => import("./admin/AdminGoldBar7sRtpPage").then((m) => ({ default: m.AdminGoldBar7sRtpPage })));
const AdminFortuneLuckRtpPage = lazy(() => import("./admin/AdminFortuneLuckRtpPage").then((m) => ({ default: m.AdminFortuneLuckRtpPage })));
const AdminPancncksGoldRtpPage = lazy(() =>
  import("./admin/AdminPancncksGoldRtpPage").then((m) => ({ default: m.AdminPancncksGoldRtpPage }))
);
const AdminShamrockRtpPage = lazy(() =>
  import("./admin/AdminShamrockRtpPage").then((m) => ({ default: m.AdminShamrockRtpPage }))
);
const AdminCrazy777RtpPage = lazy(() =>
  import("./admin/AdminCrazy777RtpPage").then((m) => ({ default: m.AdminCrazy777RtpPage }))
);
const AdminFiveXRtpPage = lazy(() =>
  import("./admin/AdminFiveXRtpPage").then((m) => ({ default: m.AdminFiveXRtpPage }))
);
const AdminGemTempleRtpPage = lazy(() =>
  import("./admin/AdminGemTempleRtpPage").then((m) => ({ default: m.AdminGemTempleRtpPage }))
);
const AdminGoldenDragonRtpPage = lazy(() =>
  import("./admin/AdminGoldenDragonRtpPage").then((m) => ({ default: m.AdminGoldenDragonRtpPage }))
);
const AdminHot7RtpPage = lazy(() =>
  import("./admin/AdminHot7RtpPage").then((m) => ({ default: m.AdminHot7RtpPage }))
);
const AdminMilkyMoolahRtpPage = lazy(() =>
  import("./admin/AdminMilkyMoolahRtpPage").then((m) => ({ default: m.AdminMilkyMoolahRtpPage }))
);
const AdminLuckShamrockRtpPage = lazy(() =>
  import("./admin/AdminLuckShamrockRtpPage").then((m) => ({ default: m.AdminLuckShamrockRtpPage }))
);
const AdminLucky777RtpPage = lazy(() =>
  import("./admin/AdminLucky777RtpPage").then((m) => ({ default: m.AdminLucky777RtpPage }))
);
const AdminCashMachineRtpPage = lazy(() =>
  import("./admin/AdminCashMachineRtpPage").then((m) => ({ default: m.AdminCashMachineRtpPage }))
);
const AdminCrystalCloverRtpPage = lazy(() =>
  import("./admin/AdminCrystalCloverRtpPage").then((m) => ({ default: m.AdminCrystalCloverRtpPage }))
);
const AdminFruity777RtpPage = lazy(() =>
  import("./admin/AdminFruity777RtpPage").then((m) => ({ default: m.AdminFruity777RtpPage }))
);
const AdminGemsDeluxeRtpPage = lazy(() =>
  import("./admin/AdminGemsDeluxeRtpPage").then((m) => ({ default: m.AdminGemsDeluxeRtpPage }))
);
const AdminMega10XPayRtpPage = lazy(() =>
  import("./admin/AdminMega10XPayRtpPage").then((m) => ({ default: m.AdminMega10XPayRtpPage }))
);
const AdminRubberDuckRtpPage = lazy(() =>
  import("./admin/AdminRubberDuckRtpPage").then((m) => ({ default: m.AdminRubberDuckRtpPage }))
);
const AdminVegasHitsRtpPage = lazy(() =>
  import("./admin/AdminVegasHitsRtpPage").then((m) => ({ default: m.AdminVegasHitsRtpPage }))
);
const AdminKenoRtpPage = lazy(() =>
  import("./admin/AdminKenoRtpPage").then((m) => ({ default: m.AdminKenoRtpPage }))
);
const AdminUltimateKenoRtpPage = lazy(() =>
  import("./admin/AdminUltimateKenoRtpPage").then((m) => ({ default: m.AdminUltimateKenoRtpPage }))
);
/** The old page for every Keno game → the first game's own page (keeping ?vendor=). */
function OldKenoRtpRedirect() {
  const { search } = useLocation();
  return <Navigate to={`../${KENO_RTP_PAGES[0].path}${search}`} replace />;
}
const AdminZeusVsHadesRtpPage = lazy(() =>
  import("./admin/AdminZeusVsHadesRtpPage").then((m) => ({ default: m.AdminZeusVsHadesRtpPage }))
);
const AdminTopDollarRtpPage = lazy(() =>
  import("./admin/AdminTopDollarRtpPage").then((m) => ({ default: m.AdminTopDollarRtpPage }))
);
const AdminLiveFeedPage = lazy(() =>
  import("./admin/AdminLiveFeedPage").then((m) => ({ default: m.AdminLiveFeedPage }))
);

// The home page ("/"). Ported from a separate project (GameFun) — it brings its own full-bleed
// header/chrome, so it's excluded from the global Navbar below, same as /games/*.
const Home2Page = lazy(() => import("./pages/homepages/Home2/Home2Page").then((m) => ({ default: m.Home2Page })));
// "/home2" — the Nile Play lobby is COMMENTED OUT (pages/homepages/NilePlay); /home2 shows Home2Page.
// const NilePlayHome = lazy(() =>
//   import("./pages/homepages/NilePlay/NilePlayHome").then((m) => ({ default: m.NilePlayHome }))
// );

// the staff logins: /admin (Super Admin), /distributors-hub (distributors, sub-distributors), /vendor (vendors)
const StaffLoginPage = lazy(() => import("./pages/StaffLoginPage").then((m) => ({ default: m.StaffLoginPage })));

function AdminFallback() {
  return <div className="p-8 text-center text-slate-500">Loading admin panel...</div>;
}

function AppShell() {
  const location = useLocation();
  const { user } = useAuth();
  // a distributor / sub-distributor / vendor
  const isVendor = hasOwnDashboard(user?.role);
  const segment = firstSegment(location.pathname);
  // the lobby pages a Vendor may also open (its sidebar's "Back to lobby"): home page and games
  const lobbyPage = location.pathname === "/" || location.pathname === "/home2" || segment === "games";
  // the staff login or a dashboard page (/<username start>-<id end>): no rotate / full-screen layers
  const inAdmin = isStaffPage(location.pathname);
  // A Vendor works in its own dashboard (admin/vendorPath.ts, e.g. /jhon-6dd9): logging in sends it
  // there (LoginModalContext); it can visit the lobby from the sidebar. An old
  // /vendor/... address keeps its page; any other page goes to the dashboard. (Another
  // vendor-looking address is fixed by RequireVendor.)
  if (isVendor && location.pathname !== "/login") {
    if (segment === "vendor") {
      const rest = location.pathname.split("/").slice(2).join("/");
      return <Navigate to={`${vendorBase(user)}${rest ? `/${rest}` : ""}`} replace />;
    }
    if (!lobbyPage && !looksLikeVendorSlug(segment)) return <Navigate to={vendorBase(user)} replace />;
  }
  // Players have no login page — theirs is on the home page (LoginModalContext). Old /login links and bookmarks
  // open it over the home page.
  if (location.pathname === "/login") return <LoginRedirect />;
  // "/" (HomePage) has its own complete chrome (Sidebar + TopBar, both already mobile-responsive
  // and already showing the same balance/account/logo Navbar would) — stacking Navbar on top of
  // that duplicated the balance pill and, since Navbar itself never wraps/shrinks, forced the
  // whole page wider than the viewport on narrow screens.
  const hideNavbar =
    location.pathname === "/" ||
    location.pathname.startsWith("/games/") ||
    location.pathname === "/home2" ||
    staffPortalAt(location.pathname) !== null ||
    // a staff dashboard (/<username start>-<id end>): AdminLayout has its own top bar
    looksLikeVendorSlug(segment);

  // The dashboard pages — the same for every staff account, each shown only what it may see.
  const dashboardPages = (
    <>
      <Route
        index
        element={
          <Suspense fallback={<AdminFallback />}>
            <AdminOverviewPage />
          </Suspense>
        }
      />
      <Route
        path="earnings"
        element={
          <Suspense fallback={<AdminFallback />}>
            <AdminEarningsPage />
          </Suspense>
        }
      />
      <Route
        path="users"
        element={
          <Suspense fallback={<AdminFallback />}>
            <AdminUsersPage />
          </Suspense>
        }
      />
      <Route
        path="vendors/add"
        element={
          <Suspense fallback={<AdminFallback />}>
            <AdminAddVendorPage />
          </Suspense>
        }
      />
      {/* the staff tree (Network menu) — who may open which is decided by AdminLayout and the server */}
      <Route
        path="network/tree"
        element={
          <Suspense fallback={<AdminFallback />}>
            <AdminTreePage />
          </Suspense>
        }
      />
      <Route
        path="network/distributors"
        element={
          <Suspense fallback={<AdminFallback />}>
            <AdminPartnersPage kind="distributors" />
          </Suspense>
        }
      />
      <Route
        path="network/sub-distributors"
        element={
          <Suspense fallback={<AdminFallback />}>
            <AdminPartnersPage kind="sub-distributors" />
          </Suspense>
        }
      />
      <Route
        path="announcements"
        element={
          <Suspense fallback={<AdminFallback />}>
            <AdminAnnouncementsPage />
          </Suspense>
        }
      />
      <Route
        path="profile"
        element={
          <Suspense fallback={<AdminFallback />}>
            <AdminProfilePage />
          </Suspense>
        }
      />
      <Route
        path="vendors/reward"
        element={
          <Suspense fallback={<AdminFallback />}>
            <AdminVendorRewardPage />
          </Suspense>
        }
      />
      <Route
        path="vendors/pools"
        element={
          <Suspense fallback={<AdminFallback />}>
            <AdminVendorPoolsPage />
          </Suspense>
        }
      />
      <Route
        path="vendors/report"
        element={
          <Suspense fallback={<AdminFallback />}>
            <AdminVendorReportPage />
          </Suspense>
        }
      />
      <Route
        path="users/:id"
        element={
          <Suspense fallback={<AdminFallback />}>
            <AdminPlayerDetailPage />
          </Suspense>
        }
      />
      <Route
        path="transactions"
        element={
          <Suspense fallback={<AdminFallback />}>
            <AdminTransactionsPage />
          </Suspense>
        }
      />
      <Route
        path="house-tester"
        element={
          <Suspense fallback={<AdminFallback />}>
            <AdminHouseTesterPage />
          </Suspense>
        }
      />
      <Route
        path="game-hold"
        element={
          <Suspense fallback={<AdminFallback />}>
            <AdminGameHoldPage />
          </Suspense>
        }
      />
      <Route
        path="hold-report"
        element={
          <Suspense fallback={<AdminFallback />}>
            <AdminHoldReportPage />
          </Suspense>
        }
      />
      <Route
        path="vendor-earnings"
        element={
          <Suspense fallback={<AdminFallback />}>
            <AdminVendorEarningsPage />
          </Suspense>
        }
      />
      <Route
        path="balance-report"
        element={
          <Suspense fallback={<AdminFallback />}>
            <AdminBalanceReportPage />
          </Suspense>
        }
      />
      <Route
        path="jackpot-records"
        element={
          <Suspense fallback={<AdminFallback />}>
            <AdminJackpotRecordsPage />
          </Suspense>
        }
      />
      <Route
        path="withdrawals"
        element={
          <Suspense fallback={<AdminFallback />}>
            <AdminWithdrawalsPage />
          </Suspense>
        }
      />
      <Route
        path="reward"
        element={
          <Suspense fallback={<AdminFallback />}>
            <AdminForceOutcomePage />
          </Suspense>
        }
      />
      {/* the page's old address (it was "Force Outcome") */}
      <Route path="force-outcome" element={<Navigate to="../reward" replace />} />
      <Route
        path="rtp"
        element={
          <Suspense fallback={<AdminFallback />}>
            <AdminRtpPage />
          </Suspense>
        }
      />
      <Route
        path="buffalo-rtp"
        element={
          <Suspense fallback={<AdminFallback />}>
            <VendorRtpScope gameId="buffalo-777">
              <RtpTableSwitcher gameId="buffalo-777">
                <AdminBuffaloRtpPage />
              </RtpTableSwitcher>
            </VendorRtpScope>
          </Suspense>
        }
      />
      <Route
        path="tiger-strike"
        element={
          <Suspense fallback={<AdminFallback />}>
            <VendorRtpScope gameId="tiger-strike" handlers={TIGER_STRIKE_VENDOR_SCOPE}>
              <AdminTigerStrikePage />
            </VendorRtpScope>
          </Suspense>
        }
      />
      <Route
        path="sizzling-rtp"
        element={
          <Suspense fallback={<AdminFallback />}>
            <VendorRtpScope gameId="sizzling-7s">
              <RtpTableSwitcher gameId="sizzling-7s">
                <AdminSizzlingRtpPage />
              </RtpTableSwitcher>
            </VendorRtpScope>
          </Suspense>
        }
      />
      <Route
        path="life-of-luxury-rtp"
        element={
          <Suspense fallback={<AdminFallback />}>
            <VendorRtpScope gameId="life-of-luxury">
              <RtpTableSwitcher gameId="life-of-luxury">
                <AdminLifeOfLuxuryRtpPage />
              </RtpTableSwitcher>
            </VendorRtpScope>
          </Suspense>
        }
      />
      <Route
        path="the-finer-thing-rtp"
        element={
          <Suspense fallback={<AdminFallback />}>
            <VendorRtpScope gameId="the-finer-thing">
              <RtpTableSwitcher gameId="the-finer-thing">
                <AdminTheFinerThingRtpPage />
              </RtpTableSwitcher>
            </VendorRtpScope>
          </Suspense>
        }
      />
      <Route
        path="general-rtp"
        element={
          <Suspense fallback={<AdminFallback />}>
            <AdminGeneralRtpPage />
          </Suspense>
        }
      />
      <Route
        path="crazy-7-rtp"
        element={
          <Suspense fallback={<AdminFallback />}>
            <VendorRtpScope gameId="crazy-7">
              <RtpTableSwitcher gameId="crazy-7">
                <AdminCrazy7RtpPage />
              </RtpTableSwitcher>
            </VendorRtpScope>
          </Suspense>
        }
      />
      <Route
        path="gold-bar-7s-rtp"
        element={
          <Suspense fallback={<AdminFallback />}>
            <VendorRtpScope gameId="gold-bar-7s">
              <RtpTableSwitcher gameId="gold-bar-7s">
                <AdminGoldBar7sRtpPage />
              </RtpTableSwitcher>
            </VendorRtpScope>
          </Suspense>
        }
      />
      <Route
        path="fortune-luck-rtp"
        element={
          <Suspense fallback={<AdminFallback />}>
            <VendorRtpScope gameId="fortune-luck">
              <RtpTableSwitcher gameId="fortune-luck">
                <AdminFortuneLuckRtpPage />
              </RtpTableSwitcher>
            </VendorRtpScope>
          </Suspense>
        }
      />
      <Route
        path="pancncks-gold-rtp"
        element={
          <Suspense fallback={<AdminFallback />}>
            <VendorRtpScope gameId="pancncks-gold">
              <RtpTableSwitcher gameId="pancncks-gold">
                <AdminPancncksGoldRtpPage />
              </RtpTableSwitcher>
            </VendorRtpScope>
          </Suspense>
        }
      />
      <Route
        path="president-47-rtp"
        element={
          <Suspense fallback={<AdminFallback />}>
            <VendorRtpScope gameId="president-45">
              <RtpTableSwitcher gameId="president-45">
                <AdminPresident47RtpPage />
              </RtpTableSwitcher>
            </VendorRtpScope>
          </Suspense>
        }
      />
      <Route
        path="shamrock-rtp"
        element={
          <Suspense fallback={<AdminFallback />}>
            <VendorRtpScope gameId="shamrock-spin">
              <RtpTableSwitcher gameId="shamrock-spin">
                <AdminShamrockRtpPage />
              </RtpTableSwitcher>
            </VendorRtpScope>
          </Suspense>
        }
      />
      <Route
        path="crazy777-rtp"
        element={
          <Suspense fallback={<AdminFallback />}>
            <VendorRtpScope gameId="crazy-777">
              <RtpTableSwitcher gameId="crazy-777">
                <AdminCrazy777RtpPage />
              </RtpTableSwitcher>
            </VendorRtpScope>
          </Suspense>
        }
      />
      <Route
        path="5x-rewind-rtp"
        element={
          <Suspense fallback={<AdminFallback />}>
            <VendorRtpScope gameId="5x-rewind">
              <RtpTableSwitcher gameId="5x-rewind">
                <AdminFiveXRtpPage />
              </RtpTableSwitcher>
            </VendorRtpScope>
          </Suspense>
        }
      />
      <Route
        path="gem-temple-rtp"
        element={
          <Suspense fallback={<AdminFallback />}>
            <VendorRtpScope gameId="gem-temple">
              <RtpTableSwitcher gameId="gem-temple">
                <AdminGemTempleRtpPage />
              </RtpTableSwitcher>
            </VendorRtpScope>
          </Suspense>
        }
      />
      <Route
        path="golden-dragon-rtp"
        element={
          <Suspense fallback={<AdminFallback />}>
            <VendorRtpScope gameId="golden-dragon">
              <RtpTableSwitcher gameId="golden-dragon">
                <AdminGoldenDragonRtpPage />
              </RtpTableSwitcher>
            </VendorRtpScope>
          </Suspense>
        }
      />
      <Route
        path="hot-7-rtp"
        element={
          <Suspense fallback={<AdminFallback />}>
            <VendorRtpScope gameId="hot-7">
              <RtpTableSwitcher gameId="hot-7">
                <AdminHot7RtpPage />
              </RtpTableSwitcher>
            </VendorRtpScope>
          </Suspense>
        }
      />
      <Route
        path="milky-moolah-rtp"
        element={
          <Suspense fallback={<AdminFallback />}>
            <VendorRtpScope gameId="milky-moolah">
              <RtpTableSwitcher gameId="milky-moolah">
                <AdminMilkyMoolahRtpPage />
              </RtpTableSwitcher>
            </VendorRtpScope>
          </Suspense>
        }
      />
      <Route
        path="luck-shamrock-rtp"
        element={
          <Suspense fallback={<AdminFallback />}>
            <VendorRtpScope gameId="luck-shamrock">
              <RtpTableSwitcher gameId="luck-shamrock">
                <AdminLuckShamrockRtpPage />
              </RtpTableSwitcher>
            </VendorRtpScope>
          </Suspense>
        }
      />
      <Route
        path="lucky-777-rtp"
        element={
          <Suspense fallback={<AdminFallback />}>
            <VendorRtpScope gameId="lucky-777">
              <RtpTableSwitcher gameId="lucky-777">
                <AdminLucky777RtpPage />
              </RtpTableSwitcher>
            </VendorRtpScope>
          </Suspense>
        }
      />
      <Route
        path="cash-machine-rtp"
        element={
          <Suspense fallback={<AdminFallback />}>
            <VendorRtpScope gameId="cash-machine">
              <RtpTableSwitcher gameId="cash-machine">
                <AdminCashMachineRtpPage />
              </RtpTableSwitcher>
            </VendorRtpScope>
          </Suspense>
        }
      />
      <Route
        path="crystal-clover-rtp"
        element={
          <Suspense fallback={<AdminFallback />}>
            <VendorRtpScope gameId="crystal-clover">
              <RtpTableSwitcher gameId="crystal-clover">
                <AdminCrystalCloverRtpPage />
              </RtpTableSwitcher>
            </VendorRtpScope>
          </Suspense>
        }
      />
      <Route
        path="fruity-777-rtp"
        element={
          <Suspense fallback={<AdminFallback />}>
            <VendorRtpScope gameId="fruity-777">
              <RtpTableSwitcher gameId="fruity-777">
                <AdminFruity777RtpPage />
              </RtpTableSwitcher>
            </VendorRtpScope>
          </Suspense>
        }
      />
      <Route
        path="gems-deluxe-rtp"
        element={
          <Suspense fallback={<AdminFallback />}>
            <VendorRtpScope gameId="gems-deluxe">
              <RtpTableSwitcher gameId="gems-deluxe">
                <AdminGemsDeluxeRtpPage />
              </RtpTableSwitcher>
            </VendorRtpScope>
          </Suspense>
        }
      />
      <Route
        path="mega-10x-pay-rtp"
        element={
          <Suspense fallback={<AdminFallback />}>
            <VendorRtpScope gameId="mega-10x-pay">
              <RtpTableSwitcher gameId="mega-10x-pay">
                <AdminMega10XPayRtpPage />
              </RtpTableSwitcher>
            </VendorRtpScope>
          </Suspense>
        }
      />
      <Route
        path="rubber-duck-rtp"
        element={
          <Suspense fallback={<AdminFallback />}>
            <VendorRtpScope gameId="rubber-duck">
              <RtpTableSwitcher gameId="rubber-duck">
                <AdminRubberDuckRtpPage />
              </RtpTableSwitcher>
            </VendorRtpScope>
          </Suspense>
        }
      />
      <Route
        path="vegas-hits-rtp"
        element={
          <Suspense fallback={<AdminFallback />}>
            <VendorRtpScope gameId="vegas-hits">
              <RtpTableSwitcher gameId="vegas-hits">
                <AdminVegasHitsRtpPage />
              </RtpTableSwitcher>
            </VendorRtpScope>
          </Suspense>
        }
      />
      <Route
        path="top-dollar-rtp"
        element={
          <Suspense fallback={<AdminFallback />}>
            <VendorRtpScope gameId="top-dollar">
              <RtpTableSwitcher gameId="top-dollar">
                <AdminTopDollarRtpPage />
              </RtpTableSwitcher>
            </VendorRtpScope>
          </Suspense>
        }
      />
      <Route
        path="zeus-vs-hades-rtp"
        element={
          <Suspense fallback={<AdminFallback />}>
            <VendorRtpScope gameId="zeus-vs-hades">
              <AdminZeusVsHadesRtpPage />
            </VendorRtpScope>
          </Suspense>
        }
      />
      {/* one page per Keno game — keyed, so going from one to another starts the page afresh */}
      {KENO_RTP_PAGES.map(({ id, path }) => (
        <Route
          key={id}
          path={path}
          element={
            <Suspense fallback={<AdminFallback />}>
              <AdminKenoRtpPage key={id} gameId={id} />
            </Suspense>
          }
        />
      ))}
      <Route
        path="ultimate-keno-rtp"
        element={
          <Suspense fallback={<AdminFallback />}>
            <VendorRtpScope gameId="ultimate-keno">
              <AdminUltimateKenoRtpPage />
            </VendorRtpScope>
          </Suspense>
        }
      />
      <Route path="keno-rtp" element={<OldKenoRtpRedirect />} />
      <Route
        path="jackpot"
        element={
          <Suspense fallback={<AdminFallback />}>
            <AdminJackpotPage />
          </Suspense>
        }
      />
      <Route
        path="games-on-off"
        element={
          <Suspense fallback={<AdminFallback />}>
            <AdminGamesOnOffPage />
          </Suspense>
        }
      />
      <Route
        path="lobby-games"
        element={
          <Suspense fallback={<AdminFallback />}>
            <AdminLobbyGamesPage />
          </Suspense>
        }
      />
      <Route
        path="live-feed"
        element={
          <Suspense fallback={<AdminFallback />}>
            <AdminLiveFeedPage />
          </Suspense>
        }
      />
    </>
  );

  return (
    <>
      {!hideNavbar && <Navbar />}
      {/* full screen on phones / tablets (tap anywhere on Android/iPad, Home Screen guide on iPhone) */}
      <FullscreenHelper />
      {/* home page + games: blocks right-click and the developer-tools shortcuts while the Super
          Admin's "Inspect lock" (Overview) is on */}
      <InspectLock />
      {/* iPhone / iPad (any browser) and Android Chrome, every page except admin: "Please rotate your
          phone" when upright (pure CSS — hides the instant the device is turned) and full screen in
          landscape (each platform its own way) */}
      {USES_ROTATE_SCREEN && !inAdmin && !isPortraitGamePath(location.pathname) && <RotatePhone touchPortraitOnly />}
      {IS_IOS && !inAdmin && <IOSFullscreen />}
      {IS_ANDROID_CHROME && !inAdmin && <AndroidChromeFullscreen />}
      <Routes>
          <Route path="/" element={<Home2Page />} />
          <Route
            path="/home2"
            element={
              <Suspense fallback={null}>
                {/* <NilePlayHome /> — Nile Play lobby, commented out */}
                <Home2Page />
              </Suspense>
            }
          />
          <Route
            path="/panel"
            element={
              <ProtectedRoute>
                <UserPanelPage />
              </ProtectedRoute>
            }
          />
          {/* Tiger Strike. Rendered directly rather than via GamePage (which resolves its game from a ":slug"
              route param this literal path doesn't have) — but protected like every other game,
              since every hit now spends the player's real balance. */}
          <Route
            path="/games/tiger-strike"
            element={
              <ProtectedRoute>
                <GameAccessGate slug="tiger-strike">
                  <Suspense fallback={<GameLoadingFallback title="Tiger Strike" />}>
                    <TigerStrikeGame />
                  </Suspense>
                  {/* same lost-graphics recovery as every GamePage game */}
                  <GraphicsRecovery />
                </GameAccessGate>
              </ProtectedRoute>
            }
          />
          <Route
            path="/games/:slug"
            element={
              <ProtectedRoute>
                <GameAccessGate>
                  <GamePage />
                </GameAccessGate>
              </ProtectedRoute>
            }
          />
          {/* the staff logins: one form, each address only for its own accounts — /admin (Super Admin),
              /distributors-hub (distributors, sub-distributors), /vendor (vendors) */}
          {(Object.keys(STAFF_LOGIN_PATHS) as StaffPortal[]).map((portal) => (
            <Route
              key={portal}
              path={STAFF_LOGIN_PATHS[portal]}
              element={
                <Suspense fallback={<div className="min-h-[100dvh] bg-[#0d1f30]" />}>
                  <StaffLoginPage portal={portal} />
                </Suspense>
              }
            />
          ))}
          {/* the Super Admin's old addresses (/admin/users …): on to the same page of their own dashboard */}
          <Route path="/admin/*" element={<RequireVendor />} />
          {/* every staff account's own dashboard, at /<first 4 of its username>-<last 4 of its id> (e.g.
              /jhon-6dd9): the same pages, only what it may see (AdminLayout). Fixed routes above
              always win. */}
          <Route
            path="/:vendorSlug"
            element={
              <RequireVendor>
                <Suspense fallback={<AdminFallback />}>
                  <AdminLayout />
                </Suspense>
              </RequireVendor>
            }
          >
            {dashboardPages}
          </Route>
      </Routes>
    </>
  );
}

export function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        {/* the login popup */}
        <LoginModalProvider>
          {/* Texas Android app: full screen + landscape lock, Back button, resume (never on the website). */}
          {IS_NATIVE && <NativeAppBridge />}
          {/* maintenance mode (Super Admin → Overview): players see the maintenance page instead */}
          <MaintenanceGate>
            <AppShell />
          </MaintenanceGate>
          {/* every account: logged out after its role's time without activity (30-second warning first) */}
          <IdleLogout />
          {/* desktop browsers, player pages: fullscreen (at the loading bar's 50%, then on any click / key) */}
          <DesktopFullscreen />
          {/* one login per account: logged in on another device / browser → logged out here */}
          <SessionGuard />
          {/* "Log out" pressed: the spinner until it's done */}
          <LogoutSpinner />
        </LoginModalProvider>
      </BrowserRouter>
    </AuthProvider>
  );
}
