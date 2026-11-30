export default async function handler(req: any, res: any) {
  // Cache-Control für Vercel Edge Caching: 60 Sekunden frisch, bis zu 300 Sekunden stale
  res.setHeader("Cache-Control", "s-maxage=60, stale-while-revalidate=300");

  const OZ_TO_GRAM = 31.1034768;

  let gold = 120.98;
  let silver = 1.83;
  let platinum = 50.14;
  let palladium = 36.91;
  let isLive = false;

  try {
    // Parallele Abfrage der 4 Edelmetalle mit jeweils 3500ms Timeout
    // Keine Weiterleitung von Besucher-Headern oder IP-Adressen an Gold API
    const [goldRes, silverRes, platRes, palRes] = await Promise.all([
      fetch("https://api.gold-api.com/price/XAU/EUR", {
        signal: AbortSignal.timeout(3500)
      })
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null),
      fetch("https://api.gold-api.com/price/XAG/EUR", {
        signal: AbortSignal.timeout(3500)
      })
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null),
      fetch("https://api.gold-api.com/price/XPT/EUR", {
        signal: AbortSignal.timeout(3500)
      })
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null),
      fetch("https://api.gold-api.com/price/XPD/EUR", {
        signal: AbortSignal.timeout(3500)
      })
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null)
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

    res.status(200).json({
      gold,
      silver,
      platinum,
      palladium,
      status: isLive ? "live" : "fallback",
      source: isLive ? "Gold API (XAU/EUR)" : "Referenzkurs",
      updatedAt: new Date().toISOString()
    });
  } catch (err) {
    console.error("Fehler beim Abruf der Edelmetallkurse:", err);
    res.status(200).json({
      gold,
      silver,
      platinum,
      palladium,
      status: "fallback",
      source: "Referenzkurs",
      updatedAt: new Date().toISOString()
    });
  }
}
