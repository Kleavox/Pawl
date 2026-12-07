import { reactApp } from "@pawl/vite-config";
import { prerenderPages } from "@pawl/vite-config/prerender";

const rootOrigin = process.env.VITE_ROOT_ORIGIN ?? "https://example.com";

export default reactApp({
  plugins: [
    prerenderPages({
      entry: "src/prerender.tsx",
      pages: { "index.html": "pass" },
    }),
  ],
  define: {
    __PASS__: JSON.stringify({ siteName: "Pawl", rootOrigin }),
  },
});
