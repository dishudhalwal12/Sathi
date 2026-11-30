/**
 * Runtime data source switch. Phase 1 boots against the in-browser mock so the
 * patient flow works with no backend; set `NEXT_PUBLIC_USE_MOCKS=false` (or
 * append `?mock=0` for one page load) to hit the real FastAPI service.
 */
export function isMockMode(): boolean {
  if (typeof window !== "undefined") {
    const override = new URLSearchParams(window.location.search).get("mock");
    if (override === "1") return true;
    if (override === "0") return false;
  }
  return process.env.NEXT_PUBLIC_USE_MOCKS !== "false";
}
