import type { Metadata, Viewport } from "next";
import "../styles/globals.css";
import { Providers } from "./providers";
import { headers } from "next/headers";
import { APP_BACKGROUND, APP_THEME_SCRIPT } from "@/lib/app-theme";
import { STARTUP_IMAGES } from "@/lib/startup-images";
import { consoleTitle, rememberRequestHost, resolveAppConfig, type AppConfig } from "@/lib/app-config";

// The product's identity for this request, from the Worker's `vars` (OpenNext
// copies them into process.env per request), falling back to the compiled-in
// defaults (saas-console-artifact CA1); the deploy environment falls back to
// the one the host names (CA2). Server only: the client receives it through
// <Providers config>.
async function requestConfig(): Promise<AppConfig> {
  const host = (await headers()).get("host");
  rememberRequestHost(host);
  return resolveAppConfig(process.env, undefined, host);
}

export async function generateMetadata(): Promise<Metadata> {
  const config = await requestConfig();
  return {
    title: consoleTitle(config),
    description: config.productDescription,
    manifest: "/manifest.webmanifest",
    icons: {
      icon: [{ url: "/icons/icon-192.png", sizes: "192x192", type: "image/png" }],
      apple: [{ url: "/icons/apple-touch-icon.png", sizes: "180x180" }],
    },
    appleWebApp: {
      capable: true,
      title: config.productName,
      statusBarStyle: "black-translucent",
      startupImage: STARTUP_IMAGES,
    },
    // Next writes only the new `mobile-web-app-capable`; iOS reads the launch images above when this one is there too.
    other: { "apple-mobile-web-app-capable": "yes" },
  };
}

// `viewport-fit=cover` enables `env(safe-area-inset-*)` on notched devices;
// theme-color tints the mobile browser chrome to match light/dark surfaces.
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  // App feel: no zoom on field focus, double tap or pinch. iOS Safari ignores
  // userScalable, so useNoPinchZoom blocks its gesture events too.
  maximumScale: 1,
  userScalable: false,
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: APP_BACKGROUND.light },
    { media: "(prefers-color-scheme: dark)", color: APP_BACKGROUND.gray },
  ],
};

// The whole console is session-authenticated and renders nothing of value
// statically — the root Providers tree (SessionProvider, theme, CommandPalette)
// is fully client-only and trips Next.js 15's static export with
// `TypeError: Cannot read properties of undefined (reading 'url')` inside
// useMemo on every route including /_not-found. Opt the entire app out of
// static prerender at the root; per-route fixes don't help because the
// failing code paths live in the layout's Providers.
export const dynamic = "force-dynamic";

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const config = await requestConfig();
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        {/* The person's light or dark choice, before the body exists and anything can be painted. */}
        <script dangerouslySetInnerHTML={{ __html: APP_THEME_SCRIPT }} />
      </head>
      <body className="min-h-screen bg-background text-foreground antialiased">
        {/*
          esbuild's `keepNames` helper (`__name`) is referenced by the
          next-themes inline theme script in the @opennextjs/cloudflare build,
          but it isn't defined in the browser — so without this shim every page
          throws `ReferenceError: __name is not defined` and crashes before
          hydration. Define a no-op (returning the target) ahead of that script.
        */}
        <script
          dangerouslySetInnerHTML={{
            __html: "globalThis.__name=globalThis.__name||function(t){return t};",
          }}
        />
        <Providers config={config}>{children}</Providers>
      </body>
    </html>
  );
}
