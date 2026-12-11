import { desktopLoginPath } from "@/utils/desktopLogin";

// The existing service worker excludes /assets from its SPA navigation cache.
// Keep this document and its fresh assets while moving the SPA to its login route.
history.replaceState(history.state, "", desktopLoginPath + location.search + location.hash);
void import("./main");
