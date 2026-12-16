import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  // `@saas/sdk` is a workspace-source package: its `package.json` exports
  // point at `./src/index.ts` and the file uses TS NodeNext-style `./*.js`
  // import specifiers that resolve to the sibling `.ts` source. Next's
  // webpack pipeline does not perform that pairing for source-mode workspace
  // deps, so register an extension alias and run the package through SWC.
  transpilePackages: ["@saas/sdk"],
  webpack(config) {
    config.resolve = config.resolve || {};
    config.resolve.extensionAlias = {
      ...(config.resolve.extensionAlias || {}),
      ".js": [".ts", ".tsx", ".js"],
    };
    return config;
  },
  // `output: "standalone"` is required by the @opennextjs/cloudflare adapter,
  // which reads `.next/standalone/**` to bundle the server function before
  // emitting Pages-compatible assets into `.open-next/assets/**`.
  output: "standalone",
  // Trace from the monorepo root so the standalone build pulls in workspace
  // dependencies (e.g. @saas/contracts) instead of trying to resolve them
  // from the per-app node_modules.
  outputFileTracingRoot: path.join(__dirname, "../.."),
  typescript: {
    ignoreBuildErrors: false,
  },
  eslint: {
    // Lint runs separately via `pnpm lint`. Skip during `next build` to keep
    // the build deterministic across Node/ESLint flat-config quirks.
    ignoreDuringBuilds: true,
  },
  // Security headers on every page, including a CSP that limits where the app
  // may load from and connect to.
  async headers() {
    const GOOGLE_SCRIPTS = [
      "https://accounts.google.com/gsi/client",
      "https://www.google.com/recaptcha/",
      "https://www.gstatic.com/recaptcha/",
      "https://apis.google.com",
    ].join(" ");
    const GOOGLE_FRAMES = [
      "https://accounts.google.com/gsi/",
      "https://www.google.com/recaptcha/",
      "https://recaptcha.google.com/recaptcha/",
      "https://*.firebaseapp.com",
    ].join(" ");
    return [
      {
        source: "/:path*",
        headers: [
          { key: "Strict-Transport-Security", value: "max-age=31536000; includeSubDomains" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "X-Frame-Options", value: "DENY" },
          {
            key: "Content-Security-Policy",
            value: [
              "default-src 'self'",
              // Next and next-themes inline their bootstrap scripts. Firebase SMS codes
              // (MB-14, phone-sign-in) need Google's reCAPTCHA before Firebase sends one.
              `script-src 'self' 'unsafe-inline'${process.env.NODE_ENV === "development" ? " 'unsafe-eval'" : ""} ${GOOGLE_SCRIPTS}`,
              // Google's in-page sign-in (button, One Tap sheet) styles itself from here.
              "style-src 'self' 'unsafe-inline' https://accounts.google.com/gsi/style",
              // Receipts, QR codes and photos are data:/blob: URLs; profile photos may be https.
              "img-src 'self' data: blob: https:",
              "font-src 'self' data:",
              // The API lives on its own host per environment.
              "connect-src 'self' https: wss:",
              "media-src 'self' blob:",
              "worker-src 'self'",
              "manifest-src 'self'",
              // Google's sign-in button and One Tap sheet render in its own iframe; so do
              // reCAPTCHA and Firebase Auth's helper page (on the project's firebaseapp.com).
              `frame-src ${GOOGLE_FRAMES}`,
              "frame-ancestors 'none'",
              "form-action 'self'",
              "base-uri 'self'",
              "object-src 'none'",
              "upgrade-insecure-requests",
            ].join("; "),
          },
          { key: "Permissions-Policy", value: "camera=(self), microphone=(), geolocation=(), payment=()" },
        ],
      },
    ];
  },
  env: {
    NEXT_PUBLIC_DEPLOY_ENV: process.env.NEXT_PUBLIC_DEPLOY_ENV ?? "",
    // M0 / Solo profile (OpenSplit ships single-user). Build with
    // NEXT_PUBLIC_SOLO_MODE=false to restore the full multi-tenant baseline.
    // See specs/profiles/solo-m0.md.
    NEXT_PUBLIC_SOLO_MODE: process.env.NEXT_PUBLIC_SOLO_MODE ?? "true",
  },
};

export default nextConfig;
