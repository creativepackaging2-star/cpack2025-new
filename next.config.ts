import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  turbopack: {
    root: "."
  },
  serverExternalPackages: [
    "@sparticuz/chromium",
    "puppeteer-core"
  ],
  outputFileTracingIncludes: {
    "/api/zoho/create-dispatch-package": ["./node_modules/@sparticuz/chromium/bin/**"],
    "/api/invoices/download": ["./node_modules/@sparticuz/chromium/bin/**"],
    "/api/send-dispatch-whatsapp": ["./node_modules/@sparticuz/chromium/bin/**"],
    "/api/send-invoice-email": ["./node_modules/@sparticuz/chromium/bin/**"],
  },
};

export default nextConfig;
