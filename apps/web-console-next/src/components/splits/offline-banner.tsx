"use client";

import * as React from "react";
import { AnimatePresence, motion } from "framer-motion";
import { WifiOff } from "lucide-react";

/** Says so when the device is offline: saves wait for the connection. */
export function OfflineBanner() {
  const [offline, setOffline] = React.useState(false);
  React.useEffect(() => {
    const update = () => setOffline(!navigator.onLine);
    update();
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    return () => {
      window.removeEventListener("online", update);
      window.removeEventListener("offline", update);
    };
  }, []);
  return (
    <AnimatePresence>
      {offline && (
        <motion.div
          initial={{ y: -40, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          exit={{ y: -40, opacity: 0 }}
          role="status"
          className="fixed inset-x-0 top-[max(8px,env(safe-area-inset-top))] z-[120] mx-auto flex w-fit items-center gap-2 rounded-full bg-[var(--sw-fg)] px-4 py-2 text-[14px] font-bold text-[var(--sw-bg)] shadow-lg"
        >
          <WifiOff className="h-4 w-4" /> You&rsquo;re offline — changes won&rsquo;t save until you&rsquo;re back
        </motion.div>
      )}
    </AnimatePresence>
  );
}
