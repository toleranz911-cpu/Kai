import express from "express";
import path from "path";
import { createServer as createViteServer } from "vite";

const PORT = 3000;

async function startServer() {
  const app = express();

  app.use(express.json());

  // In-memory cache for precious metals
  let cachedPrices: {
    gold: number;
    silver: number;
    platinum: number;
    palladium: number;
    source: string;
    updatedAt: string;
    timestamp: number;
  } | null = null;

  const OZ_TO_GRAM = 31.1034768;

  // API endpoint for precious metals spot prices (Gold, Silver, Platinum, Palladium in EUR/g)
  app.get("/api/precious-metals", async (_req, res) => {
    const now = Date.now();
    // Return cache if younger than 60 seconds
    if (cachedPrices && now - cachedPrices.timestamp < 60000) {
      return res.json({
        gold: cachedPrices.gold,
        silver: cachedPrices.silver,
        platinum: cachedPrices.platinum,
        palladium: cachedPrices.palladium,
        status: "ok",
        source: cachedPrices.source,
        updatedAt: cachedPrices.updatedAt
      });
    }

    let gold = cachedPrices ? cachedPrices.gold : 120.98;
    let silver = cachedPrices ? cachedPrices.silver : 1.83;
    let platinum = cachedPrices ? cachedPrices.platinum : 50.14;
    let palladium = cachedPrices ? cachedPrices.palladium : 36.91;
    let isLive = false;

    try {
      const [goldRes, silverRes, platRes, palRes] = await Promise.all([
        fetch("https://api.gold-api.com/price/XAU/EUR", { signal: AbortSignal.timeout(3500) }).then(r => r.ok ? r.json() : null).catch(() => null),
        fetch("https://api.gold-api.com/price/XAG/EUR", { signal: AbortSignal.timeout(3500) }).then(r => r.ok ? r.json() : null).catch(() => null),
        fetch("https://api.gold-api.com/price/XPT/EUR", { signal: AbortSignal.timeout(3500) }).then(r => r.ok ? r.json() : null).catch(() => null),
        fetch("https://api.gold-api.com/price/XPD/EUR", { signal: AbortSignal.timeout(3500) }).then(r => r.ok ? r.json() : null).catch(() => null)
      ]);

      if (goldRes && typeof goldRes.price === "number" && goldRes.price > 0) {
        gold = Number((goldRes.price / OZ_TO_GRAM).toFixed(2));
        isLive = true;
      }
      if (silverRes && typeof silverRes.price === "number" && silverRes.price > 0) {
        silver = Number((silverRes.price / OZ_TO_GRAM).toFixed(2));
      }
      if (platRes && typeof platRes.price === "number" && platRes.price > 0) {
        platinum = Number((platRes.price / OZ_TO_GRAM).toFixed(2));
      }
      if (palRes && typeof palRes.price === "number" && palRes.price > 0) {
        palladium = Number((palRes.price / OZ_TO_GRAM).toFixed(2));
      }

      cachedPrices = {
        gold,
        silver,
        platinum,
        palladium,
        source: isLive ? "Gold API (XAU/EUR)" : "Referenzkurs",
        updatedAt: new Date().toISOString(),
        timestamp: now
      };

      res.json({
        gold,
        silver,
        platinum,
        palladium,
        status: isLive ? "live" : "fallback",
        source: cachedPrices.source,
        updatedAt: cachedPrices.updatedAt
      });
    } catch (err) {
      console.error("Fehler beim Abruf der Edelmetallkurse:", err);
      res.json({
        gold,
        silver,
        platinum,
        palladium,
        status: "fallback",
        source: "Referenzkurs",
        updatedAt: new Date().toISOString()
      });
    }
  });

  app.get("/api/health", (_req, res) => {
    res.json({ status: "ok", time: new Date().toISOString() });
  });

  app.get("/impressum", (_req, res) => {
    res.redirect(301, "/impressum.html");
  });

  app.get("/datenschutz", (_req, res) => {
    res.redirect(301, "/datenschutz.html");
  });

  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), "dist");
    app.use(express.static(distPath));
    app.get("/impressum.html", (_req, res) => {
      res.sendFile(path.join(distPath, "impressum.html"));
    });
    app.get("/datenschutz.html", (_req, res) => {
      res.sendFile(path.join(distPath, "datenschutz.html"));
    });
    app.get("*", (_req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

startServer();
