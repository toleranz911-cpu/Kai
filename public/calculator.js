// Precious Metals & Gold Sparplan Calculator Engine

// Interne Speicherung der Intervalle für prozentuale Lagerkosten und Mindestlagerkosten
const storageRateIntervals = {
  1: "yearly",
  2: "quarterly"
};

const minStorageIntervals = {
  1: "yearly",
  2: "yearly"
};

// Abwärtskompatible Referenz für bisherige Zugriffe
const storageIntervals = minStorageIntervals;

// Verrechnungsart der Lagerkosten pro Modell: "separate" (zusätzlich/am Ende) oder "gold" (Abzug vom Bestand)
const storageBillingModes = {
  1: "gold",
  2: "separate"
};

function setStorageBillingMode(slot, mode, skipRecalc = false) {
  const normalized = (mode === "gold") ? "gold" : "separate";
  storageBillingModes[slot] = normalized;
  const btnGold = document.getElementById(`s${slot}-storage-mode-gold`);
  const btnSep = document.getElementById(`s${slot}-storage-mode-separate`);
  const activeColorClass = (slot === 1) ? "gold" : "blue";
  if (btnGold) {
    btnGold.classList.toggle("active", normalized === "gold");
    btnGold.classList.toggle(activeColorClass, normalized === "gold");
    btnGold.setAttribute("aria-pressed", normalized === "gold" ? "true" : "false");
  }
  if (btnSep) {
    btnSep.classList.toggle("active", normalized === "separate");
    btnSep.classList.toggle(activeColorClass, normalized === "separate");
    btnSep.setAttribute("aria-pressed", normalized === "separate" ? "true" : "false");
  }
  if (!skipRecalc) {
    recalculateAll();
  }
}

function intervalToMonths(interval) {
  if (interval === "monthly") return 1;
  if (interval === "quarterly") return 3;
  return 12; // "yearly"
}

function getStorageConfig(slot) {
  const rateVal = Number(document.getElementById(`s${slot}-storage`)?.value || 0);
  const rateInt = storageRateIntervals[slot] || document.getElementById(`s${slot}-storage-interval`)?.value || "yearly";
  const minVal = Number(document.getElementById(`s${slot}-min-storage`)?.value || 0);
  const minInt = minStorageIntervals[slot] || document.getElementById(`s${slot}-min-storage-interval`)?.value || "yearly";
  const storageMode = storageBillingModes[slot] || "separate";
  return {
    storageRate: rateVal,
    storageRateInterval: rateInt,
    minStorageAmount: minVal,
    minStorageInterval: minInt,
    storageMode,
    interval: minInt,
    amount: minVal
  };
}

/**
 * Gemeinsame Funktion zur Berechnung der Lagerkosten für die Simulation.
 *
 * Grundregel:
 * Die Lagerkosten werden immer am Ende des jeweiligen vom Nutzer ausgewählten Abrechnungsintervalls
 * (monatlich, quartalsweise oder jährlich) berechnet.
 * Der relevante Depotwert ist dabei der Depotwert am Ende dieses Abrechnungsintervalls.
 *
 * Mindestlagerkosten:
 * Falls eine Mindestlagergebühr angegeben wurde, wird für den jeweiligen Abrechnungszeitraum
 * der höhere Betrag aus:
 * - prozentual berechneten Lagerkosten
 * - Mindestlagerkosten
 * verwendet.
 *
 * @param {number} m - Laufender Monat (1, 2, 3, ...)
 * @param {number} currentDepotVal - Depotwert am Ende des Monats m (in Euro)
 * @param {Object} config - Konfiguration der Lagerkosten
 * @returns {number} Anfallende Lagerkosten in Euro für Monat m
 */
function calculateStorageFee(m, currentDepotVal, config) {
  if (!config) return 0;

  const rateIntervalMonths = intervalToMonths(config.storageRateInterval || "yearly");
  const minIntervalMonths = intervalToMonths(config.minStorageInterval || "yearly");

  const isRateDue = (m % rateIntervalMonths === 0);
  const isMinDue = (m % minIntervalMonths === 0);

  if (!isRateDue && !isMinDue) {
    return 0;
  }

  const rate = Math.max(0, Number(config.storageRate || 0));
  const minAmount = Math.max(0, Number(config.minStorageAmount || 0));

  // Wenn beide Gebührenbestandteile in diesem Monat fällig sind (z. B. gleiches Intervall wie jährlich/jährlich)
  if (isRateDue && isMinDue) {
    const pctFee = currentDepotVal * (rate / 100);
    return Math.max(pctFee, minAmount);
  }

  // Falls unterschiedliche Intervalle gewählt wurden:
  if (isMinDue && !isRateDue) {
    return minAmount;
  }

  if (isRateDue && !isMinDue) {
    return currentDepotVal * (rate / 100);
  }

  return 0;
}

/**
 * Gemeinsame Funktion zur Verrechnung der Lagerkosten (vor dem Monatskauf).
 *
 * Modi:
 * - "separate": Lagerkosten werden gesammelt und am Ende der Laufzeit vom Auszahlbetrag abgezogen.
 *               Der Goldbestand bleibt während der Laufzeit unverändert.
 * - "gold":     Fällige Lagerkosten werden jeweils zur Fälligkeit unter Berücksichtigung des
 *               Verkaufsabschlags direkt vom vorhandenen Goldbestand abgezogen.
 *
 * @param {number} m - Laufender Monat (1, 2, 3, ...)
 * @param {number} monthlyRate - Verfügbare Sparrate dieses Monats (in Euro)
 * @param {number} currentWeight - Aktueller Goldbestand vor neuem Kauf (in Gramm)
 * @param {number} currentPrice - Aktueller Goldpreis pro Gramm (in Euro)
 * @param {Object} storageConfig - Konfiguration der Lagerkosten
 * @param {number} sellSpread - Verkaufsabschlag in Prozent
 * @param {number} openStorageFee - Offener Lagerkostenrestbetrag aus Vormonaten (falls Bestand < Gebühr)
 * @returns {Object} { storageFee, coveredFromRate, uncoveredFee, investAmount, newWeight, deductedGrams, deductedEuro, sellSpreadCost, openStorageFee }
 */
function applyStorageFeeToRate(m, monthlyRate, currentWeight, currentPrice, storageConfig, sellSpread = 0, openStorageFee = 0) {
  const currentDepotVal = currentWeight * currentPrice;
  const storageFee = calculateStorageFee(m, currentDepotVal, storageConfig);
  const mode = storageConfig?.storageMode || "separate";

  if (mode === "gold") {
    const totalDueEuro = (openStorageFee || 0) + (storageFee || 0);
    let newWeight = currentWeight;
    let deductedGrams = 0;
    let deductedEuro = 0;
    let sellSpreadCost = 0;
    let remainingOpenFee = totalDueEuro;

    if (totalDueEuro > 0 && currentWeight > 0 && currentPrice > 0) {
      const sellFactor = Math.max(0.01, 1 - (Number(sellSpread || 0) / 100));
      const effectiveSellPrice = currentPrice * sellFactor;
      const neededGrams = totalDueEuro / effectiveSellPrice;

      if (neededGrams <= currentWeight) {
        deductedGrams = neededGrams;
        deductedEuro = totalDueEuro;
        newWeight = currentWeight - deductedGrams;
        remainingOpenFee = 0;
      } else {
        deductedGrams = currentWeight;
        deductedEuro = deductedGrams * effectiveSellPrice;
        newWeight = 0;
        remainingOpenFee = Math.max(0, totalDueEuro - deductedEuro);
      }

      const spotValueDeducted = deductedGrams * currentPrice;
      sellSpreadCost = Math.max(0, spotValueDeducted - deductedEuro);
    }

    return {
      storageFee: storageFee || 0,
      coveredFromRate: 0,
      uncoveredFee: remainingOpenFee,
      investAmount: monthlyRate,
      newWeight,
      deductedGrams,
      deductedEuro,
      sellSpreadCost,
      openStorageFee: remainingOpenFee
    };
  }

  return {
    storageFee: storageFee || 0,
    coveredFromRate: 0,
    uncoveredFee: 0,
    investAmount: monthlyRate,
    newWeight: currentWeight,
    deductedGrams: 0,
    deductedEuro: 0,
    sellSpreadCost: 0,
    openStorageFee: 0
  };
}

function getDeductMonths(storageInt, minStorageInt) {
  if (storageInt === "monthly" || minStorageInt === "monthly") return 1;
  if (storageInt === "quarterly" || minStorageInt === "quarterly") return 3;
  return 12;
}

const DELIVERY_LIMITS_GRAMS = {
  multi_invest: { gold: 20 },
  heraeus: { gold: 1 },
  philoro: { gold: 1 },
  degussa: { gold: 1 },
  euwax_gold_2: { gold: 1 },
  xetra_gold: { gold: 1 },
  solit: { gold: 1 },
  auvesta: { gold: 1 },
  bullionvault: { gold: 12441 },
  pro_aurum: { gold: 10 }
};

function getProAurumLimit(productId, metal = "gold") {
  if (!productId) return 100;
  if (productId === "pa_g_100g") return 100;
  if (productId === "pa_g_31g") return 31.1;
  if (productId === "pa_g_1oz") return 31.1035;
  if (productId === "pa_g_20g") return 20;
  if (productId === "pa_g_10g") return 10;
  return 100;
}

function calculateMonthsToThreshold(providerId, thresholdGrams, f, setupCost, storageConfig, vatFactor, splitRatio = 0.8) {
  if (thresholdGrams === null || thresholdGrams === undefined) return null;
  
  let w = 0;
  let openSetup = setupCost;
  let openStorageFee = 0;
  
  const localAmount = Number(document.getElementById("param-amount")?.value || 50);
  const localOneTime = Number(document.getElementById("param-one-time")?.value || 0);
  const localGrowth = (typeof growth === "number" && !isNaN(growth)) ? growth : (parseGermanGrowthValue(document.getElementById("param-growth")?.value)?.value || 0);
  
  const i_monthly = Math.pow(1 + (localGrowth / 100), 1 / 12) - 1;
  const initialSpot_price = prices[selectedMetal] || FALLBACK_PRICES[selectedMetal];
  
  for (let m = 1; m <= 1200; m++) {
    let priceAtStart, priceAtEnd;
    if (interestInterval === "monthly") {
      priceAtStart = initialSpot_price * Math.pow(1 + i_monthly, m - 1);
      priceAtEnd = initialSpot_price * Math.pow(1 + i_monthly, m);
    } else {
      const completedYears = Math.floor((m - 1) / 12);
      const currentYearPrice = initialSpot_price * Math.pow(1 + (localGrowth / 100), completedYears);
      priceAtStart = currentYearPrice;
      priceAtEnd = currentYearPrice;
    }

    const dep = (m === 1) ? (localAmount + localOneTime) : localAmount;
    const sf = applyStorageFeeToRate(m, dep, w, priceAtEnd, storageConfig, f.sell || 0, openStorageFee);
    w = sf.newWeight;
    openStorageFee = sf.openStorageFee;

    let forGold = 0;
    if (openSetup > 0) {
      const pay = Math.min(openSetup, sf.investAmount * splitRatio);
      openSetup -= pay;
      forGold = sf.investAmount - pay;
    } else {
      forGold = sf.investAmount;
    }

    let boughtG = 0;
    if (forGold > 0) {
      const basePrice = (paymentMode === "anfang") ? priceAtStart : priceAtEnd;
      const effectiveBuyPrice = basePrice * (1 + (f.buy || 0) / 100) * vatFactor;
      if (effectiveBuyPrice > 0) {
        boughtG = forGold / effectiveBuyPrice;
      }
    }
    w += boughtG;
    
    if (w >= thresholdGrams) {
      return m;
    }
  }
  return -2;
}

function formatMonthsGerman(m) {
  if (m === null || m === undefined || isNaN(m)) return "Physische Auslieferung ausgeschlossen";
  if (m === -2) return "> 100 Jahre (Sparguthaben zu gering)";
  if (m < 0) return "Nicht erreichbar";
  
  const yrs = Math.floor(m / 12);
  const mos = m % 12;
  
  if (yrs === 0) {
    return `${mos} ${mos === 1 ? "Monat" : "Monate"}`;
  } else if (mos === 0) {
    return `${yrs} ${yrs === 1 ? "Jahr" : "Jahre"}`;
  } else {
    return `${yrs} ${yrs === 1 ? "Jahr" : "Jahre"} und ${mos} ${mos === 1 ? "Monat" : "Monate"}`;
  }
}

const PROVIDERS = [
  { id: "multi_invest", name: "Multi-Invest (Setup modell)", short: "Multi-Invest", anonName: "Strukturvertrieb-Tarif (Setup-Modell)", anonShort: "Strukturvertrieb-Tarif", setup: 1600, buy: 18.00, sell: 2.00, storage: 0.50, minStorage: 30.00, setupType: "fixed", investmentType: "physical" },
  { id: "heraeus", name: "Heraeus (Ophirum Sparplan)", short: "Heraeus", anonName: "Direkt-Partner (Hersteller-Sparplan)", anonShort: "Direkt-Partner", setup: 0.0, buy: 3.60, sell: 0.75, storage: 0.80, minStorage: 23.60, setupType: "fixed", investmentType: "physical" },
  { id: "philoro", name: "philoro Edelmetallsparplan", short: "philoro", anonName: "Großer Online-Edelmetallsparplan", anonShort: "Online-Anbieter", setup: 0.0, buy: 5.00, sell: 2.00, storage: 0.15, minStorage: 0.00, setupType: "fixed", investmentType: "physical" },
  { id: "euwax_gold_2", name: "Euwax Gold II (ETC Wertpapier)", short: "Euwax Gold II", anonName: "Börsen-ETC I (Euwax II)", anonShort: "Börsen-ETC I", setup: 0.0, buy: 0.15, sell: 0.10, storage: 0.00, minStorage: 0.00, setupType: "fixed", investmentType: "etc" },
  { id: "xetra_gold", name: "Xetra-Gold (ETC Wertpapier)", short: "Xetra-Gold", anonName: "Börsen-ETC II (Xetra)", anonShort: "Börsen-ETC II", setup: 0.0, buy: 0.15, sell: 0.10, storage: 0.36, minStorage: 0.00, setupType: "fixed", investmentType: "etc" },
  { id: "degussa", name: "Degussa Händlerdepot", short: "Degussa", anonName: "Traditioneller Filialhändler B", anonShort: "Filial-Händler B", setup: 0.0, buy: 4.04, sell: 4.21, storage: 0.50, minStorage: 0.00, setupType: "fixed", investmentType: "physical" },
  { id: "pro_aurum", name: "Pro Aurum Tresorgold", short: "Pro Aurum", anonName: "Führender Filial-Edelmetallhändler", anonShort: "Filial-Edelmetallhändler", setup: 0.0, buy: 6.21, sell: 1.25, storage: 0.75, minStorage: 23.60, setupType: "fixed", investmentType: "physical" },
  { id: "solit", name: "Solit Edelmetalllager", short: "Solit Group", anonName: "Unabhängiges Edelmetall-Lager", anonShort: "Direkt-Lageranbieter", setup: 0.0, buy: 3.0, sell: 2.0, storage: 0.90, minStorage: 0.00, setupType: "fixed", investmentType: "physical" },
  { id: "auvesta", name: "Auvesta Provisionspartner", short: "Auvesta", anonName: "Vertriebs-Tarif B mit Setup", anonShort: "Strukturvertrieb B", setup: 4.0, buy: 4.5, sell: 1.5, storage: 1.00, minStorage: 0.00, setupType: "percent", investmentType: "physical" },
  { id: "bullionvault", name: "BullionVault System", short: "BullionVault", anonName: "Online-Börsensystem (BullionVault)", anonShort: "Online-Börsensystem", setup: 0.0, buy: 0.50, sell: 0.50, storage: 0.48, minStorage: 0.00, setupType: "fixed", investmentType: "physical" }
];

const PRO_AURUM_PRODUCTS = {
  gold: [
    { id: "pa_g_100g", name: "100g Goldbarren (6,21% / -1,25%)", buy: 6.21, sell: 1.25 },
    { id: "pa_g_31g", name: "31,1g Goldbarren (7,53% / -1,25%)", buy: 7.53, sell: 1.25 },
    { id: "pa_g_1oz", name: "1 Unze Goldmünze (7,22% / -0,75%)", buy: 7.22, sell: 0.75 },
    { id: "pa_g_20g", name: "20g Goldbarren (8,87% / -0,75%)", buy: 8.87, sell: 0.75 },
    { id: "pa_g_10g", name: "10g Goldbarren (10,15% / -0,75%)", buy: 10.15, sell: 0.75 }
  ]
};

const DYNAMIC_FEES = {
  multi_invest: { gold: { buy: 18.00, sell: 2.00, storage: 0.50, minStorage: 30.00 } },
  heraeus: { gold: { buy: 3.60, sell: 0.75, storage: 0.80, minStorage: 23.60 } },
  philoro: { gold: { buy: 5.00, sell: 2.00, storage: 0.15, minStorage: 0.00 } },
  pro_aurum: { gold: { buy: 6.21, sell: 1.25, storage: 0.75, minStorage: 23.60 } },
  degussa: { gold: { buy: 4.04, sell: 4.21, storage: 0.50, minStorage: 0.00 } }
};

const FALLBACK_PRICES = { gold: 120.93, silver: 1.83, platinum: 50.14, palladium: 36.91 };

let prices = { ...FALLBACK_PRICES };
let isUnlocked = true;
let selectedMetal = "gold";
let showAdvanced = false;
let chartInstance = null;

let amount = 50;
let years = 20;
let lastYearsVal = 20;
let growth = 0;
let growthEditedFromZero = false;

let s1ID = "multi_invest";
let s2ID = "philoro";

let simResults = null;

let simDetailsData = { m1: [], m2: [] };
let activeSimModel = 1;
let isSimDetailsOpen = false;

let paymentMode = "ende";
let interestInterval = "yearly";
let taxAllowance = 1000;

function setPaymentMode(mode) {
  paymentMode = mode;
  document.getElementById("btn-mode-anfang")?.classList.toggle("active", mode === "anfang");
  document.getElementById("btn-mode-anfang")?.classList.toggle("gold", mode === "anfang");
  document.getElementById("btn-mode-ende")?.classList.toggle("active", mode === "ende");
  document.getElementById("btn-mode-ende")?.classList.toggle("gold", mode === "ende");
  recalculateAll();
}

function setInterestInterval(interval) {
  interestInterval = interval;
  recalculateAll();
}

const MONTH_NAMES_GERMAN = [
  "Januar", "Februar", "März", "April", "Mai", "Juni",
  "Juli", "August", "September", "Oktober", "November", "Dezember"
];

function getStartDate() {
  const now = new Date();
  const month = now.getMonth() + 1; // 1 - 12
  const year = now.getFullYear();
  return { month, year, monthName: MONTH_NAMES_GERMAN[month - 1] || "Januar" };
}

function updateStartDate() {
  const { month, year, monthName } = getStartDate();
  const lbl = document.getElementById("lbl-start-date");
  if (lbl) lbl.textContent = `${monthName} ${year}`;
  
  const yearsEl = document.getElementById("param-years");
  const yrs = yearsEl ? Number(yearsEl.value) : 20;
  let endTotalMonths = (year * 12 + (month - 1)) + (yrs * 12) - 1;
  let endYear = Math.floor(endTotalMonths / 12);
  let endMonth = (endTotalMonths % 12) + 1;
  let endMonthName = MONTH_NAMES_GERMAN[endMonth - 1] || "Dezember";

  const endLbl = document.getElementById("lbl-start-date-end");
  if (endLbl) {
    endLbl.textContent = `Laufzeit bis: ${endMonthName} ${endYear}`;
  }
}

function updateTaxAllowanceVisibility() {
  const isNotGold = (selectedMetal !== "gold");
  const taxGroup = document.getElementById("tax-allowance-group");
  if (taxGroup) {
    taxGroup.style.display = isNotGold ? "block" : "none";
  }
}

function calculateTaxForSlot(slotType, profit) {
  if (profit <= 0) return 0;
  if (slotType === "physical") return 0;
  const isGold = (selectedMetal === "gold");
  if (isGold) return 0;
  return Math.max(0, profit - taxAllowance) * 0.2638;
}

function updateSetupFieldsVisibility(slot) {
  const typeEl = document.getElementById(`s${slot}-setup-type`);
  if (!typeEl) return;
  const typeVal = typeEl.value;
  const percentGrp = document.getElementById(`s${slot}-setup-group`);
  const fixedGrp = document.getElementById(`s${slot}-setup-fixed-group`);
  const bracketGrp = document.getElementById(`s${slot}-setup-bracket-group`);
  if (bracketGrp) bracketGrp.style.display = "none";

  if (typeVal === "percent") {
    if (percentGrp) percentGrp.style.display = "flex";
    if (fixedGrp) fixedGrp.style.display = "none";
  } else {
    // default to "fixed"
    if (percentGrp) percentGrp.style.display = "none";
    if (fixedGrp) fixedGrp.style.display = "flex";
  }
}

function autoSuggestMultiInvestTarif(slot) {
  // Feste Tarifstaffel wurde entfernt
}

function updateMinStorageUnitLabel(slot, interval) {
  const unitEl = document.getElementById(`unit-s${slot}-min-storage`);
  if (unitEl) {
    if (interval === "monthly") {
      unitEl.textContent = "€ / Monat";
    } else if (interval === "quarterly") {
      unitEl.textContent = "€ / Quartal";
    } else {
      unitEl.textContent = "€ / Jahr";
    }
  }
}

function getMonthlyMinStorage(slot) {
  const sliderEl = document.getElementById(`s${slot}-min-storage`);
  if (!sliderEl) return 0;
  const val = Number(sliderEl.value);
  const intervalEl = document.getElementById(`s${slot}-min-storage-interval`);
  const interval = intervalEl ? intervalEl.value : (minStorageIntervals[slot] || "yearly");
  if (interval === "monthly") return val;
  if (interval === "quarterly") return val / 3;
  return val / 12;
}

function changeMinStorageInterval(slot) {
  const intervalEl = document.getElementById(`s${slot}-min-storage-interval`);
  const sliderEl = document.getElementById(`s${slot}-min-storage`);
  if (!intervalEl || !sliderEl) return;
  const newInterval = intervalEl.value;
  
  // Intervall speichern - WICHTIG: Keine automatische Umrechnung des Mindestbetrags!
  minStorageIntervals[slot] = newInterval;
  storageIntervals[slot] = newInterval;

  updateMinStorageUnitLabel(slot, newInterval);

  const currentVal = Number(sliderEl.value);
  const lbl = document.getElementById(`lbl-s${slot}-min-storage`);
  if (lbl) lbl.textContent = currentVal.toFixed(2).replace(".", ",") + " €";
  recalculateAll();
}

function getMonthlyStorageRate(slot) {
  const sliderEl = document.getElementById(`s${slot}-storage`);
  if (!sliderEl) return 0;
  const val = Number(sliderEl.value) / 100;
  const intervalEl = document.getElementById(`s${slot}-storage-interval`);
  const interval = intervalEl ? intervalEl.value : (storageRateIntervals[slot] || "yearly");
  if (interval === "monthly") return val;
  if (interval === "quarterly") return val / 3;
  return val / 12;
}

function changeStorageInterval(slot) {
  const intervalEl = document.getElementById(`s${slot}-storage-interval`);
  const sliderEl = document.getElementById(`s${slot}-storage`);
  if (!intervalEl || !sliderEl) return;
  const interval = intervalEl.value;
  
  // Intervall speichern - WICHTIG: Keine automatische Umrechnung des Prozentsatzes!
  storageRateIntervals[slot] = interval;

  const currentVal = Number(sliderEl.value);
  updateStorageLabel(slot, currentVal);
  recalculateAll();
}

function updateStorageLabel(slot, val) {
  const intervalEl = document.getElementById(`s${slot}-storage-interval`);
  const interval = intervalEl ? intervalEl.value : "yearly";
  let formatted = interval === "yearly" ? val.toFixed(2).replace(".", ",") + "%" : val.toFixed(3).replace(".", ",") + "%";
  const lbl = document.getElementById(`lbl-s${slot}-storage`);
  if (lbl) lbl.textContent = formatted;
}

function updateProAurumProductsDropdowns() {
  const products = PRO_AURUM_PRODUCTS[selectedMetal] || [];
  [1, 2].forEach(slot => {
    const el = document.getElementById(`s${slot}-pro-aurum-product`);
    if (!el) return;
    const currentVal = el.value;
    el.innerHTML = "";
    products.forEach(p => {
      const opt = document.createElement("option");
      opt.value = p.id;
      opt.textContent = p.name;
      el.appendChild(opt);
    });
    if (products.some(p => p.id === currentVal)) {
      el.value = currentVal;
    } else if (products.length > 0) {
      el.value = products[0].id;
    }
  });
}

function applyProAurumProductPreset(slot) {
  const products = PRO_AURUM_PRODUCTS[selectedMetal] || [];
  const el = document.getElementById(`s${slot}-pro-aurum-product`);
  if (!el) return;
  const p = products.find(x => x.id === el.value);
  if (!p) return;

  const buyEl = document.getElementById(`s${slot}-buy`);
  if (buyEl) buyEl.value = p.buy;
  const lblBuy = document.getElementById(`lbl-s${slot}-buy`);
  if (lblBuy) lblBuy.textContent = p.buy.toFixed(1) + "%";

  const sellEl = document.getElementById(`s${slot}-sell`);
  if (sellEl) sellEl.value = p.sell;
  const lblSell = document.getElementById(`lbl-s${slot}-sell`);
  if (lblSell) lblSell.textContent = p.sell.toFixed(1) + "%";

  const storageEl = document.getElementById(`s${slot}-storage`);
  if (storageEl) {
    const sIntervalEl = document.getElementById(`s${slot}-storage-interval`);
    if (sIntervalEl) sIntervalEl.value = "yearly";
    storageRateIntervals[slot] = "yearly";
    storageEl.value = 0.75;
    updateStorageLabel(slot, 0.75);
  }

  const minStorageEl = document.getElementById(`s${slot}-min-storage`);
  if (minStorageEl) {
    const intervalEl = document.getElementById(`s${slot}-min-storage-interval`);
    if (intervalEl) intervalEl.value = "quarterly";
    minStorageIntervals[slot] = "quarterly";
    storageIntervals[slot] = "quarterly";
    updateMinStorageUnitLabel(slot, "quarterly");
    minStorageEl.value = 5.9;
    const lblMin = document.getElementById(`lbl-s${slot}-min-storage`);
    if (lblMin) lblMin.textContent = "5,90 €";
  }

  recalculateAll();
}

function initDropdowns() {
  updateSetupFieldsVisibility(1);
  updateSetupFieldsVisibility(2);
  updateTaxAllowanceVisibility();

  const s1RateInt = document.getElementById("s1-storage-interval")?.value || "yearly";
  const s2RateInt = document.getElementById("s2-storage-interval")?.value || "yearly";
  storageRateIntervals[1] = s1RateInt;
  storageRateIntervals[2] = s2RateInt;

  const s1MinInt = document.getElementById("s1-min-storage-interval")?.value || "yearly";
  const s2MinInt = document.getElementById("s2-min-storage-interval")?.value || "yearly";
  minStorageIntervals[1] = s1MinInt;
  minStorageIntervals[2] = s2MinInt;
  storageIntervals[1] = s1MinInt;
  storageIntervals[2] = s2MinInt;
  updateMinStorageUnitLabel(1, s1MinInt);
  updateMinStorageUnitLabel(2, s2MinInt);

  setStorageBillingMode(1, storageBillingModes[1] || "separate", true);
  setStorageBillingMode(2, storageBillingModes[2] || "separate", true);

  recalculateAll();
}

function toggleCollapsible() {
  showAdvanced = !showAdvanced;
  const arrow = document.getElementById("col-arrow");
  const cont = document.getElementById("col-content");
  if (cont) cont.style.display = showAdvanced ? "block" : "none";
  if (arrow) arrow.textContent = showAdvanced ? "▲" : "▼";
}

function toggleMobileTable(id) {
  const content = document.getElementById(id + "-content");
  const text = document.getElementById(id + "-text");
  const arrow = document.getElementById(id + "-arrow");
  if (!content) return;
  const isShow = content.classList.contains("show");
  if (isShow) {
    content.classList.remove("show");
    if (text) text.textContent = "Details einblenden";
    if (arrow) arrow.textContent = "▼";
  } else {
    content.classList.add("show");
    if (text) text.textContent = "Details ausblenden";
    if (arrow) arrow.textContent = "▲";
  }
}

function applyDynamicProviderSettings(slot, providerId) {
  const p = PROVIDERS.find(x => x.id === providerId);
  if (!p) return;

  let buyFee = p.buy;
  let sellFee = p.sell;
  let storageFee = p.storage;
  let minStorageVal = p.minStorage !== undefined ? p.minStorage : 0;

  if (DYNAMIC_FEES[providerId]) {
    const feesObj = DYNAMIC_FEES[providerId][selectedMetal] || DYNAMIC_FEES[providerId]["gold"];
    if (feesObj.buy !== undefined) buyFee = feesObj.buy;
    if (feesObj.sell !== undefined) sellFee = feesObj.sell;
    if (feesObj.storage !== undefined) storageFee = feesObj.storage;
    if (feesObj.minStorage !== undefined) minStorageVal = feesObj.minStorage;
  }

  const buyEl = document.getElementById(`s${slot}-buy`);
  if (buyEl) buyEl.value = buyFee;
  const lblBuy = document.getElementById(`lbl-s${slot}-buy`);
  if (lblBuy) lblBuy.textContent = buyFee.toFixed(2) + "%";

  const sellEl = document.getElementById(`s${slot}-sell`);
  if (sellEl) sellEl.value = sellFee;
  const lblSell = document.getElementById(`lbl-s${slot}-sell`);
  if (lblSell) lblSell.textContent = sellFee.toFixed(2) + "%";

  const storageEl = document.getElementById(`s${slot}-storage`);
  if (storageEl) {
    const sIntervalEl = document.getElementById(`s${slot}-storage-interval`);
    if (sIntervalEl) sIntervalEl.value = "yearly";
    storageRateIntervals[slot] = "yearly";
    storageEl.value = storageFee;
    updateStorageLabel(slot, storageFee);
  }

  const minStorageEl = document.getElementById(`s${slot}-min-storage`);
  if (minStorageEl) {
    const intervalEl = document.getElementById(`s${slot}-min-storage-interval`);
    if (intervalEl) intervalEl.value = "yearly";
    minStorageIntervals[slot] = "yearly";
    storageIntervals[slot] = "yearly";
    updateMinStorageUnitLabel(slot, "yearly");
    const val = Math.round(minStorageVal * 10) / 10;
    minStorageEl.value = val;
    const lblMin = document.getElementById(`lbl-s${slot}-min-storage`);
    if (lblMin) lblMin.textContent = val.toFixed(2).replace(".", ",") + " €";
  }

  const pBuy = document.getElementById(`s${slot}-price-buy`);
  if (pBuy) pBuy.value = "";
  const pSell = document.getElementById(`s${slot}-price-sell`);
  if (pSell) pSell.value = "";
  const pHint = document.getElementById(`s${slot}-price-calc-hint`);
  if (pHint) pHint.textContent = "Ermittelt autom. Aufgeld (%) und Abschlag (%) und überträgt diese in die Felder oben.";
}

function setupSliders() {
  const events = [
    { id: "param-amount", out: "lbl-amount", suffix: " €" },
    { id: "param-one-time", out: "lbl-one-time", suffix: " €" },
    { id: "param-years", out: "lbl-years", suffix: " Jahre" },
    { id: "param-growth", out: "lbl-growth", prefix: "+", suffix: "% p.a." }
  ];

  events.forEach(item => {
    const field = document.getElementById(item.id);
    if (!field) return;
    const handler = (e) => {
      const rawVal = String(e.target.value).trim();
      const outEl = document.getElementById(item.out);
      if (item.id === "param-growth") {
        const gCheck = parseGermanGrowthValue(rawVal);
        if (outEl) {
          if (!gCheck.valid || gCheck.empty) {
            outEl.textContent = "";
          } else {
            const prefix = gCheck.value > 0 ? "+" : "";
            outEl.textContent = prefix + gCheck.value.toFixed(1).replace(".", ",") + item.suffix;
          }
        }
      } else {
        let val = Number(rawVal);
        let displayVal = val.toFixed(0).replace(".", ",");
        if (outEl) {
          outEl.textContent = (item.prefix || "") + displayVal + item.suffix;
        }
      }
      
      autoSuggestMultiInvestTarif(1);
      autoSuggestMultiInvestTarif(2);

      if (item.id === "param-years") {
        updateStartDate();
      }

      recalculateAll();
    };
    field.addEventListener("input", handler);
    field.addEventListener("change", handler);
  });

  const cfgSliders = [
    "s1-setup", "s1-buy", "s1-sell", "s1-storage",
    "s2-setup", "s2-buy", "s2-sell", "s2-storage"
  ];

  cfgSliders.forEach(id => {
    const field = document.getElementById(id);
    if (!field) return;
    const handler = (e) => {
      let val = Number(e.target.value);
      if (id.includes("storage")) {
        const slot = id.startsWith("s1") ? 1 : 2;
        updateStorageLabel(slot, val);
      } else {
        let decimals = (id.includes("buy") || id.includes("sell")) ? 2 : 1;
        const lbl = document.getElementById(`lbl-${id}`);
        if (lbl) lbl.textContent = val.toFixed(decimals) + "%";
      }
      recalculateAll();
    };
    field.addEventListener("input", handler);
    field.addEventListener("change", handler);
  });

  ["s1-setup-fixed", "s2-setup-fixed"].forEach(id => {
    const field = document.getElementById(id);
    if (!field) return;
    const handler = (e) => {
      const lbl = document.getElementById(`lbl-${id}`);
      if (lbl) lbl.textContent = Number(e.target.value).toLocaleString("de-DE") + " €";
      recalculateAll();
    };
    field.addEventListener("input", handler);
    field.addEventListener("change", handler);
  });

  ["s1-min-storage", "s2-min-storage"].forEach(id => {
    const field = document.getElementById(id);
    if (!field) return;
    const handler = (e) => {
      const lbl = document.getElementById(`lbl-${id}`);
      if (lbl) lbl.textContent = Number(e.target.value).toFixed(2).replace(".", ",") + " €";
      recalculateAll();
    };
    field.addEventListener("input", handler);
    field.addEventListener("change", handler);
  });

  setupSplitInputs(1);
  setupSplitInputs(2);

  setupPriceSpreadInputs(1);
  setupPriceSpreadInputs(2);

  document.getElementById("btn-refresh")?.addEventListener("click", loadLivePrices);
  document.getElementById("btn-pdf")?.addEventListener("click", exportReportPDF);
}

function getSplitRatio(slot) {
  const feeEl = document.getElementById(`s${slot}-split-fee`);
  if (!feeEl) return 0.8;
  const val = parseFloat(feeEl.value);
  if (isNaN(val)) return 0.8;
  return Math.max(0, Math.min(100, val)) / 100;
}

function setupSplitInputs(slot) {
  const feeEl = document.getElementById(`s${slot}-split-fee`);
  const goldEl = document.getElementById(`s${slot}-split-gold`);
  if (!feeEl || !goldEl) return;

  const updateFromFee = () => {
    let fee = parseFloat(feeEl.value);
    if (isNaN(fee)) return;
    if (fee > 100) fee = 100;
    if (fee < 0) fee = 0;
    feeEl.value = fee;
    const gold = Math.round((100 - fee) * 100) / 100;
    goldEl.value = gold;
    recalculateAll();
  };

  const updateFromGold = () => {
    let gold = parseFloat(goldEl.value);
    if (isNaN(gold)) return;
    if (gold > 100) gold = 100;
    if (gold < 0) gold = 0;
    goldEl.value = gold;
    const fee = Math.round((100 - gold) * 100) / 100;
    feeEl.value = fee;
    recalculateAll();
  };

  const onBlur = () => {
    let fee = parseFloat(feeEl.value);
    let gold = parseFloat(goldEl.value);
    if (isNaN(fee) && isNaN(gold)) {
      fee = 80;
      gold = 20;
    } else if (isNaN(fee)) {
      gold = Math.max(0, Math.min(100, gold));
      fee = Math.round((100 - gold) * 100) / 100;
    } else if (isNaN(gold)) {
      fee = Math.max(0, Math.min(100, fee));
      gold = Math.round((100 - fee) * 100) / 100;
    } else {
      fee = Math.max(0, Math.min(100, fee));
      gold = Math.round((100 - fee) * 100) / 100;
    }
    feeEl.value = fee;
    goldEl.value = gold;
    recalculateAll();
  };

  feeEl.addEventListener("input", updateFromFee);
  feeEl.addEventListener("change", updateFromFee);
  feeEl.addEventListener("blur", onBlur);

  goldEl.addEventListener("input", updateFromGold);
  goldEl.addEventListener("change", updateFromGold);
  goldEl.addEventListener("blur", onBlur);
}

function parsePriceInput(val) {
  if (typeof val === "number") return val;
  if (!val) return NaN;
  const cleaned = String(val).trim().replace(",", ".");
  return parseFloat(cleaned);
}

function calculateSpreadsFromPrices(slot) {
  const buyPriceEl = document.getElementById(`s${slot}-price-buy`);
  const sellPriceEl = document.getElementById(`s${slot}-price-sell`);
  const lbmaEl = document.getElementById(`s${slot}-price-lbma`);
  const buySpreadInput = document.getElementById(`s${slot}-buy`);
  const sellSpreadInput = document.getElementById(`s${slot}-sell`);
  const hintEl = document.getElementById(`s${slot}-price-calc-hint`);

  let lbmaPrice = parsePriceInput(lbmaEl?.value);
  if (isNaN(lbmaPrice) || lbmaPrice <= 0) {
    const currentSpot = prices[selectedMetal] || FALLBACK_PRICES[selectedMetal] || 120.93;
    lbmaPrice = currentSpot;
    if (lbmaEl) lbmaEl.value = lbmaPrice.toFixed(2);
  }

  const buyPrice = parsePriceInput(buyPriceEl?.value);
  const sellPrice = parsePriceInput(sellPriceEl?.value);

  let updatedBuy = false;
  let updatedSell = false;
  let calcBuyVal = null;
  let calcSellVal = null;

  // 1. Aufgeld / Einkaufs-Spread (%): (Verkaufspreis / Referenzkurs - 1) * 100
  if (!isNaN(buyPrice) && buyPrice > 0 && lbmaPrice > 0) {
    calcBuyVal = ((buyPrice / lbmaPrice) - 1) * 100;
    if (calcBuyVal < 0) calcBuyVal = 0;
    if (buySpreadInput) {
      buySpreadInput.value = calcBuyVal.toFixed(2);
      const lbl = document.getElementById(`lbl-s${slot}-buy`);
      if (lbl) lbl.textContent = calcBuyVal.toFixed(2) + "%";
      updatedBuy = true;
    }
  }

  // 2. Abschlag / Verkaufs-Spread (%): (1 - Ankaufspreis / Referenzkurs) * 100
  if (!isNaN(sellPrice) && sellPrice > 0 && lbmaPrice > 0) {
    calcSellVal = (1 - (sellPrice / lbmaPrice)) * 100;
    if (calcSellVal < 0) calcSellVal = 0;
    if (sellSpreadInput) {
      sellSpreadInput.value = calcSellVal.toFixed(2);
      const lbl = document.getElementById(`lbl-s${slot}-sell`);
      if (lbl) lbl.textContent = calcSellVal.toFixed(2) + "%";
      updatedSell = true;
    }
  }

  if (hintEl) {
    if (updatedBuy && updatedSell) {
      hintEl.innerHTML = `<span style="color: #34d399; font-weight: 600;">✓ Berechnet: Aufgeld: ${calcBuyVal.toFixed(2).replace(".", ",")}% | Abschlag: ${calcSellVal.toFixed(2).replace(".", ",")}%</span>`;
    } else if (updatedBuy) {
      hintEl.innerHTML = `<span style="color: #34d399; font-weight: 600;">✓ Berechnet: Aufgeld: ${calcBuyVal.toFixed(2).replace(".", ",")}%</span> <span style="color: var(--text-muted);">(Abschlag unverändert)</span>`;
    } else if (updatedSell) {
      hintEl.innerHTML = `<span style="color: #34d399; font-weight: 600;">✓ Berechnet: Abschlag: ${calcSellVal.toFixed(2).replace(".", ",")}%</span> <span style="color: var(--text-muted);">(Aufgeld unverändert)</span>`;
    } else {
      hintEl.textContent = "Ermittelt autom. Aufgeld (%) und Abschlag (%) und überträgt diese in die Felder oben.";
    }
  }

  if (updatedBuy || updatedSell) {
    recalculateAll();
  }
}

function setupPriceSpreadInputs(slot) {
  const buyEl = document.getElementById(`s${slot}-price-buy`);
  const sellEl = document.getElementById(`s${slot}-price-sell`);
  const lbmaEl = document.getElementById(`s${slot}-price-lbma`);

  const handler = () => calculateSpreadsFromPrices(slot);

  [buyEl, sellEl].forEach(el => {
    if (!el) return;
    el.addEventListener("input", handler);
    el.addEventListener("change", handler);
  });

  if (lbmaEl) {
    lbmaEl.addEventListener("input", (e) => {
      e.target.dataset.custom = "true";
      handler();
    });
    lbmaEl.addEventListener("change", (e) => {
      e.target.dataset.custom = "true";
      handler();
    });
  }
}

function applyPreset(slot, value) {
  const p = PROVIDERS.find(x => x.id === value);
  if (!p) return;

  if (slot === 1) s1ID = value;
  else if (slot === 2) s2ID = value;

  const typeEl = document.getElementById(`s${slot}-setup-type`);
  const setupType = (p.setupType === "percent") ? "percent" : "fixed";
  if (typeEl) typeEl.value = setupType;

  if (setupType === "percent") {
    const setupEl = document.getElementById(`s${slot}-setup`);
    if (setupEl) setupEl.value = p.setup || 0;
    const lblSetup = document.getElementById(`lbl-s${slot}-setup`);
    if (lblSetup) lblSetup.textContent = (p.setup || 0).toFixed(1) + "%";
  } else {
    const fixedSetupEl = document.getElementById(`s${slot}-setup-fixed`);
    if (fixedSetupEl) fixedSetupEl.value = p.setup || 0;
  }

  const paContainer = document.getElementById(`s${slot}-pro-aurum-product-container`);
  if (paContainer) paContainer.style.display = (value === "pro_aurum") ? "block" : "none";

  if (value === "pro_aurum") {
    applyProAurumProductPreset(slot);
  } else {
    applyDynamicProviderSettings(slot, value);
  }

  const invTypeEl = document.getElementById(`s${slot}-investment-type`);
  if (invTypeEl) invTypeEl.value = p.investmentType || "physical";

  updateTaxAllowanceVisibility();
  updateSetupFieldsVisibility(slot);
  autoSuggestMultiInvestTarif(slot);
  recalculateAll();
}

function parseGermanGrowthValue(raw) {
  if (raw === null || raw === undefined) return { valid: false, empty: true, value: null };
  const trimmed = String(raw).trim();
  if (trimmed === "") return { valid: false, empty: true, value: null };

  const clean = trimmed.replace("%", "").trim();
  if (clean === "") return { valid: false, empty: true, value: null };

  // Erlaubt beispielsweise: 3, 5, 6,5, 6.5, 8, -2, -2,5, +4,2
  const regex = /^[+-]?(\d+([.,]\d+)?|[.,]\d+)$/;
  if (!regex.test(clean)) {
    return { valid: false, empty: false, value: null };
  }

  const normalized = clean.replace(",", ".");
  const num = parseFloat(normalized);
  if (isNaN(num) || !isFinite(num)) {
    return { valid: false, empty: false, value: null };
  }

  // Mathematische Gültigkeit für die Zins- und Wachstumsberechnung:
  // 1 + (growth / 100) muss > 0 sein, damit Math.pow(1 + g, 1/12) reell und positiv ist.
  // Ein Wert <= -100 bedeutet einen Totalverlust von 100% oder mehr (negativer Goldpreis).
  if (num <= -100 || num > 1000) {
    return { valid: false, empty: false, value: null };
  }

  return { valid: true, empty: false, value: num };
}

function clearSimulationDisplay() {
  simResults = null;
  simDetailsData = { m1: [], m2: [] };
  renderDetailsTable('sim');
  const dynSummaryEl = document.getElementById("dynamic-simulation-summary");
  if (dynSummaryEl) {
    dynSummaryEl.textContent = "Bitte gib eine angenommene jährliche Goldpreisentwicklung ein, um die Berechnung zu starten.";
  }

  document.getElementById("sum-s1-val") && (document.getElementById("sum-s1-val").textContent = "– €");
  document.getElementById("sum-s2-val") && (document.getElementById("sum-s2-val").textContent = "– €");
  document.getElementById("sum-s1-profit") && (document.getElementById("sum-s1-profit").innerHTML = `Gewinn: <span class="text-slate-400">–</span>`);
  document.getElementById("sum-s2-profit") && (document.getElementById("sum-s2-profit").innerHTML = `Gewinn: <span class="text-slate-400">–</span>`);
  document.getElementById("sum-s1-weight") && (document.getElementById("sum-s1-weight").textContent = "– g");
  document.getElementById("sum-s2-weight") && (document.getElementById("sum-s2-weight").textContent = "– g");
  document.getElementById("sum-s1-irr") && (document.getElementById("sum-s1-irr").textContent = "–");
  document.getElementById("sum-s2-irr") && (document.getElementById("sum-s2-irr").textContent = "–");
  document.getElementById("sum-s1-required-growth") && (document.getElementById("sum-s1-required-growth").textContent = "–%");
  document.getElementById("sum-s2-required-growth") && (document.getElementById("sum-s2-required-growth").textContent = "–%");

  const tableIds = [
    "td-irr-s1", "td-irr-s2", "td-fees-s1", "td-fees-s2", "td-setup-s1", "td-setup-s2",
    "td-buy-s1", "td-buy-s2", "td-storage-s1", "td-storage-s2", "td-sell-s1", "td-sell-s2",
    "td-final-s1", "td-final-s2", "td-simple-s1", "td-simple-s2",
    "td-required-growth-s1", "td-required-growth-s2", "td-delivery-limit-s1", "td-delivery-limit-s2",
    "td-delivery-time-s1", "td-delivery-time-s2"
  ];
  tableIds.forEach(id => {
    const el = document.getElementById(id);
    if (el) el.textContent = "–";
  });

  if (chartInstance) {
    chartInstance.destroy();
    chartInstance = null;
  }
}

function recalculateAll() {
  if (!isUnlocked) return;
  amount = Number(document.getElementById("param-amount")?.value || 50);
  const oneTime = Number(document.getElementById("param-one-time")?.value || 0);
  years = Number(document.getElementById("param-years")?.value || 20);

  if (years !== lastYearsVal) {
    lastYearsVal = years;
  }

  const interestSelect = document.getElementById("param-interest-interval");
  if (interestSelect) interestInterval = interestSelect.value;

  const useZoll = document.getElementById("use-zoll")?.checked ?? true;
  const totalPaid = (amount * 12 * years) + oneTime;
  const valPaidEl = document.getElementById("val-total-paid");
  if (valPaidEl) valPaidEl.textContent = totalPaid.toLocaleString("de-DE") + " €";

  // Validierung: Angenommene jährliche Goldpreisentwicklung (deutsche Zahleneingabe wie 6,5 oder -2)
  const growthField = document.getElementById("param-growth");
  const growthErrEl = document.getElementById("param-growth-error");
  const rawGrowth = growthField ? String(growthField.value) : "";
  const growthValidation = parseGermanGrowthValue(rawGrowth);

  if (rawGrowth.trim() !== "0" && rawGrowth.trim() !== "") {
    growthEditedFromZero = true;
  }

  if (!growthValidation.valid) {
    if (growthErrEl) {
      if (growthValidation.empty) {
        growthErrEl.textContent = "Bitte gib eine angenommene jährliche Goldpreisentwicklung ein.";
      } else {
        growthErrEl.textContent = "Bitte gib einen gültigen numerischen Wert ein (z. B. 6,5 oder -2).";
      }
      growthErrEl.style.display = "block";
    }
    if (growthField) {
      growthField.style.borderColor = "#e11d48";
      growthField.style.backgroundColor = "rgba(225, 29, 72, 0.04)";
    }
    const lblGrowth = document.getElementById("lbl-growth");
    if (lblGrowth) lblGrowth.textContent = "";

    clearSimulationDisplay();
    return;
  }

  // Gültige numerische Eingabe: Hinweis nur ausblenden, sobald die standardmäßige 0 geändert wurde
  if (growthErrEl) {
    if (!growthEditedFromZero && rawGrowth.trim() === "0") {
      growthErrEl.textContent = "Bitte gib eine angenommene jährliche Goldpreisentwicklung ein.";
      growthErrEl.style.display = "block";
    } else {
      growthErrEl.style.display = "none";
    }
  }
  if (growthField) {
    growthField.style.borderColor = "";
    growthField.style.backgroundColor = "";
  }
  growth = growthValidation.value;

  const metalLabel = getMetalLabelGerman(selectedMetal);
  const { month: startMonth, monthName: startMonthName, year: startYear } = getStartDate();
  const endTotalMonths = (startYear * 12 + (startMonth - 1)) + (years * 12) - 1;
  const endYear = Math.floor(endTotalMonths / 12);
  const endMonth = (endTotalMonths % 12) + 1;
  const endMonthName = MONTH_NAMES_GERMAN[endMonth - 1] || "Dezember";

  const dynSummaryEl = document.getElementById("dynamic-simulation-summary");
  if (dynSummaryEl) {
    dynSummaryEl.textContent = `Anlage: ${metalLabel} 999,9 | Start: ${startMonthName} ${startYear} (bis ${endMonthName} ${endYear}) | Gesamteinzahlung: ${totalPaid.toLocaleString("de-DE")} € | Dauer: ${years} Jahre | Angenommene jährliche Goldpreisentwicklung: ${growth.toString().replace(".", ",")} % p.a.`;
  }

  document.getElementById("cfg-title-s1") && (document.getElementById("cfg-title-s1").textContent = "MODELL 1");
  document.getElementById("cfg-title-s2") && (document.getElementById("cfg-title-s2").textContent = "MODELL 2");

  const getSetupCost = (slot) => {
    const t = document.getElementById(`s${slot}-setup-type`)?.value || "fixed";
    if (t === "percent") return totalPaid * (Number(document.getElementById(`s${slot}-setup`)?.value || 0) / 100);
    if (t === "fixed") return Number(document.getElementById(`s${slot}-setup-fixed`)?.value || 0);
    return 0;
  };

  const f1 = { setupCost: getSetupCost(1), buy: Number(document.getElementById("s1-buy")?.value || 0), sell: Number(document.getElementById("s1-sell")?.value || 0), monthlyStorageRate: getMonthlyStorageRate(1), monthlyMinStorage: getMonthlyMinStorage(1) };
  const f2 = { setupCost: getSetupCost(2), buy: Number(document.getElementById("s2-buy")?.value || 0), sell: Number(document.getElementById("s2-sell")?.value || 0), monthlyStorageRate: getMonthlyStorageRate(2), monthlyMinStorage: getMonthlyMinStorage(2) };

  const s1Type = document.getElementById("s1-investment-type")?.value || "physical";
  const s2Type = document.getElementById("s2-investment-type")?.value || "physical";

  const initialSpot_price = prices[selectedMetal] || FALLBACK_PRICES[selectedMetal];
  const isWhite = selectedMetal !== "gold";
  const s1_vatFactor = (isWhite && !useZoll && s1Type === "physical") ? 1.19 : 1.0;
  const s2_vatFactor = (isWhite && !useZoll && s2Type === "physical") ? 1.19 : 1.0;

  const timeline = [];
  simDetailsData = { m1: [], m2: [] };
  let w1 = 0, w2 = 0;
  let sumSpreadBuy1 = 0, sumStorage1 = 0, openSetup1 = f1.setupCost, openStorage1 = 0, sumSpreadSellStorage1 = 0;
  let sumSpreadBuy2 = 0, sumStorage2 = 0, openSetup2 = f2.setupCost, openStorage2 = 0, sumSpreadSellStorage2 = 0;

  const totalMonths = years * 12;
  const storageConfig1 = getStorageConfig(1);
  const storageConfig2 = getStorageConfig(2);

  const i_monthly = Math.pow(1 + (growth / 100), 1 / 12) - 1;
  const splitRatio1 = getSplitRatio(1);
  const splitRatio2 = getSplitRatio(2);

  const calcInvest = (dep, openSetup, buy, splitRatio) => {
    let forGold = 0;
    let newSetup = openSetup;
    if (openSetup > 0) {
      const pay = Math.min(openSetup, dep * splitRatio);
      newSetup -= pay;
      forGold = dep - pay;
    } else {
      forGold = dep;
    }
    const buyCost = (buy > 0) ? (forGold * (buy / 100) / (1 + buy / 100)) : 0;
    return { forGold, newSetup, buyCost };
  };

  for (let m = 1; m <= totalMonths; m++) {
    const yr = m / 12;
    let priceAtStart, priceAtEnd;
    if (interestInterval === "monthly") {
      priceAtStart = initialSpot_price * Math.pow(1 + i_monthly, m - 1);
      priceAtEnd = initialSpot_price * Math.pow(1 + i_monthly, m);
    } else {
      const completedYears = Math.floor((m - 1) / 12);
      const currentYearPrice = initialSpot_price * Math.pow(1 + (growth / 100), completedYears);
      priceAtStart = currentYearPrice;
      priceAtEnd = currentYearPrice;
    }

    const dep = (m === 1) ? (amount + oneTime) : amount;

    // Modell 1: Lagerkosten vor dem Monatskauf berücksichtigen
    const sf1 = applyStorageFeeToRate(m, dep, w1, priceAtEnd, storageConfig1, f1.sell, openStorage1);
    sumStorage1 += sf1.storageFee;
    sumSpreadSellStorage1 += sf1.sellSpreadCost;
    openStorage1 = sf1.openStorageFee;
    w1 = sf1.newWeight;

    const r1 = calcInvest(sf1.investAmount, openSetup1, f1.buy, splitRatio1);
    openSetup1 = r1.newSetup;
    sumSpreadBuy1 += r1.buyCost;

    const basePrice1 = (paymentMode === "anfang") ? priceAtStart : priceAtEnd;
    const effectiveBuyPrice1 = basePrice1 * (1 + f1.buy / 100) * s1_vatFactor;
    const boughtG1 = (r1.forGold > 0 && effectiveBuyPrice1 > 0)
      ? (r1.forGold / effectiveBuyPrice1)
      : 0;
    w1 += boughtG1;

    // Modell 2: Lagerkosten vor dem Monatskauf berücksichtigen
    const sf2 = applyStorageFeeToRate(m, dep, w2, priceAtEnd, storageConfig2, f2.sell, openStorage2);
    sumStorage2 += sf2.storageFee;
    sumSpreadSellStorage2 += sf2.sellSpreadCost;
    openStorage2 = sf2.openStorageFee;
    w2 = sf2.newWeight;

    const r2 = calcInvest(sf2.investAmount, openSetup2, f2.buy, splitRatio2);
    openSetup2 = r2.newSetup;
    sumSpreadBuy2 += r2.buyCost;

    const basePrice2 = (paymentMode === "anfang") ? priceAtStart : priceAtEnd;
    const effectiveBuyPrice2 = basePrice2 * (1 + f2.buy / 100) * s2_vatFactor;
    const boughtG2 = (r2.forGold > 0 && effectiveBuyPrice2 > 0)
      ? (r2.forGold / effectiveBuyPrice2)
      : 0;
    w2 += boughtG2;

    const startInfoMonth = getStartDate();
    const totalMonthIdx = (startInfoMonth.year * 12 + (startInfoMonth.month - 1)) + (m - 1);
    const mCalYear = Math.floor(totalMonthIdx / 12);
    const mCalMonth = (totalMonthIdx % 12) + 1;
    const dateStr = `${mCalMonth < 10 ? "0" + mCalMonth : mCalMonth}/${mCalYear}`;

    const endStorageDeduction1 = (storageConfig1.storageMode === "gold") ? openStorage1 : sumStorage1;
    const endStorageDeduction2 = (storageConfig2.storageMode === "gold") ? openStorage2 : sumStorage2;

    const spotVal1 = w1 * basePrice1;
    const totalVal1 = (m === totalMonths) ? (spotVal1 * (1 - f1.sell / 100) - endStorageDeduction1) : (spotVal1 * (1 - f1.sell / 100));
    const spotVal2 = w2 * basePrice2;
    const totalVal2 = (m === totalMonths) ? (spotVal2 * (1 - f2.sell / 100) - endStorageDeduction2) : (spotVal2 * (1 - f2.sell / 100));

    simDetailsData.m1.push({
      m,
      dateStr,
      rate: dep,
      paidTotal: amount * m + oneTime,
      setupPaid: sf1.investAmount - r1.forGold,
      storageFee: sf1.storageFee,
      storageDeductedG: sf1.deductedGrams,
      forGold: r1.forGold,
      basePrice: basePrice1,
      buySpread: f1.buy,
      sellSpread: f1.sell,
      effectiveBuyPrice: effectiveBuyPrice1,
      boughtG: boughtG1,
      totalWeight: w1,
      spotVal: spotVal1,
      totalVal: totalVal1,
      openSetup: openSetup1
    });

    simDetailsData.m2.push({
      m,
      dateStr,
      rate: dep,
      paidTotal: amount * m + oneTime,
      setupPaid: sf2.investAmount - r2.forGold,
      storageFee: sf2.storageFee,
      storageDeductedG: sf2.deductedGrams,
      forGold: r2.forGold,
      basePrice: basePrice2,
      buySpread: f2.buy,
      sellSpread: f2.sell,
      effectiveBuyPrice: effectiveBuyPrice2,
      boughtG: boughtG2,
      totalWeight: w2,
      spotVal: spotVal2,
      totalVal: totalVal2,
      openSetup: openSetup2
    });

    if (m % 12 === 0 || m === 1 || m === totalMonths) {
      const startInfo = getStartDate();
      const calYear = startInfo.year + Math.floor((m - 1) / 12);
      timeline.push({
        year: yr.toFixed(1),
        calYear: calYear,
        paid: amount * m + oneTime,
        s1Val: Math.round(w1 * priceAtEnd * (1 - f1.sell / 100)),
        s2Val: Math.round(w2 * priceAtEnd * (1 - f2.sell / 100))
      });
    }
  }

  let priceAtEnd;
  if (interestInterval === "monthly") {
    priceAtEnd = initialSpot_price * Math.pow(1 + i_monthly, totalMonths);
  } else {
    const finalCompletedYears = Math.floor((totalMonths - 1) / 12);
    priceAtEnd = initialSpot_price * Math.pow(1 + (growth / 100), finalCompletedYears);
  }

  const calcFinal = (w, f, sType, storageFees = 0) => {
    const rawSpot = w * priceAtEnd;
    const sellFee = rawSpot * (f.sell / 100);
    const preTaxVal = rawSpot - sellFee;
    const profitPre = preTaxVal - totalPaid;
    const tax = calculateTaxForSlot(sType, profitPre);
    const valBeforeStorage = preTaxVal - tax;
    const fontVal = valBeforeStorage - storageFees;
    const profit = fontVal - totalPaid;
    const pct = totalPaid > 0 ? (profit / totalPaid) * 100 : 0;
    return { rawSpot, sellFee, tax, fontVal, profit, pct, valBeforeStorage };
  };

  const finalStorageDeduction1 = (storageConfig1.storageMode === "gold") ? openStorage1 : sumStorage1;
  const finalStorageDeduction2 = (storageConfig2.storageMode === "gold") ? openStorage2 : sumStorage2;

  const c1 = calcFinal(w1, f1, s1Type, finalStorageDeduction1);
  const c2 = calcFinal(w2, f2, s2Type, finalStorageDeduction2);

  if (timeline.length > 0) {
    timeline[timeline.length - 1].s1Val = Math.round(c1.fontVal);
    timeline[timeline.length - 1].s2Val = Math.round(c2.fontVal);
  }

  const irr1 = calculateAnnuityIRR(amount, c1.fontVal, totalMonths, oneTime);
  const irr2 = calculateAnnuityIRR(amount, c2.fontVal, totalMonths, oneTime);

  const calcReqGrowth = (buy, sell, vat) => {
    const denom = 1 - sell / 100;
    return denom <= 0 ? 0 : (((vat * (1 + buy / 100)) / denom) - 1) * 100;
  };

  const reqGrowth1 = calcReqGrowth(f1.buy, f1.sell, s1_vatFactor);
  const reqGrowth2 = calcReqGrowth(f2.buy, f2.sell, s2_vatFactor);

  const s1_vatCost = (isWhite && !useZoll && s1Type === "physical") ? (totalPaid * (1 - 1 / s1_vatFactor)) : 0;
  const s2_vatCost = (isWhite && !useZoll && s2Type === "physical") ? (totalPaid * (1 - 1 / s2_vatFactor)) : 0;

  const limit1 = 20;
  const limit2 = 20;

  const monthsToDelivery1 = calculateMonthsToThreshold("Modell 1", limit1, f1, f1.setupCost, storageConfig1, s1_vatFactor, splitRatio1);
  const monthsToDelivery2 = calculateMonthsToThreshold("Modell 2", limit2, f2, f2.setupCost, storageConfig2, s2_vatFactor, splitRatio2);

  const totalSellCost1 = c1.sellFee + sumSpreadSellStorage1;
  const totalSellCost2 = c2.sellFee + sumSpreadSellStorage2;

  simResults = {
    totalPaid,
    metalName: getMetalLabelGerman(selectedMetal),
    spotPrice: initialSpot_price,
    s1: { id: "s1", name: "Modell 1", fontVal: c1.fontVal, valBeforeStorage: c1.valBeforeStorage, weight: w1, spotVal: c1.rawSpot, profit: c1.profit, pct: c1.pct, irr: irr1, setupCost: f1.setupCost, buyCost: sumSpreadBuy1, storageCost: sumStorage1, storageMode: storageConfig1.storageMode, sellCost: totalSellCost1, tax: c1.tax, vatCost: s1_vatCost, vatFactor: s1_vatFactor, totalFees: f1.setupCost + sumSpreadBuy1 + sumStorage1 + totalSellCost1, reqGrowth: reqGrowth1, deliveryLimit: limit1, deliveryMonths: monthsToDelivery1 },
    s2: { id: "s2", name: "Modell 2", fontVal: c2.fontVal, valBeforeStorage: c2.valBeforeStorage, weight: w2, spotVal: c2.rawSpot, profit: c2.profit, pct: c2.pct, irr: irr2, setupCost: f2.setupCost, buyCost: sumSpreadBuy2, storageCost: sumStorage2, storageMode: storageConfig2.storageMode, sellCost: totalSellCost2, tax: c2.tax, vatCost: s2_vatCost, vatFactor: s2_vatFactor, totalFees: f2.setupCost + sumSpreadBuy2 + sumStorage2 + totalSellCost2, reqGrowth: reqGrowth2, deliveryLimit: limit2, deliveryMonths: monthsToDelivery2 },
    timeline
  };

  renderSummaryDOM();
  renderChart(timeline);
}

function calculateAnnuityIRR(rAmount, rFinalValue, rMonths, rOneTime = 0) {
  if (rAmount <= 0 || rMonths <= 0) return 0;
  if (rFinalValue <= 0) return -100;
  
  let low = -0.999 / 12;
  let high = 5.0 / 12;
  
  function getAnnuityFutureValue(r) {
    if (Math.abs(r) < 1e-10) return rAmount * rMonths + rOneTime;
    return (rAmount * (Math.pow(1 + r, rMonths) - 1) / r) + (rOneTime * Math.pow(1 + r, rMonths));
  }

  const exactNeutral = rAmount * rMonths + rOneTime;
  if (Math.abs(exactNeutral - rFinalValue) < 1e-2) return 0;

  for (let i = 0; i < 150; i++) {
    const mid = (low + high) / 2;
    const fv = getAnnuityFutureValue(mid);
    if (rFinalValue > fv) low = mid;
    else high = mid;
  }

  const monthlyRate = (low + high) / 2;
  return (Math.pow(1 + monthlyRate, 12) - 1) * 100;
}

function renderSummaryDOM() {
  if (!simResults) return;
  const { s1, s2 } = simResults;

  document.getElementById("hdr-tbl-s1") && (document.getElementById("hdr-tbl-s1").textContent = "Modell 1");
  document.getElementById("hdr-tbl-s2") && (document.getElementById("hdr-tbl-s2").textContent = "Modell 2");

  document.getElementById("sum-s1-val") && (document.getElementById("sum-s1-val").textContent = formatEuro(s1.fontVal));
  document.getElementById("sum-s2-val") && (document.getElementById("sum-s2-val").textContent = formatEuro(s2.fontVal));

  document.getElementById("sum-s1-profit") && (document.getElementById("sum-s1-profit").innerHTML = `Gewinn: <span class="${s1.profit >= 0 ? 'text-emerald' : 'text-rose'}">${formatEuroSigned(s1.profit)} (${s1.pct.toFixed(1)}%)</span>`);
  document.getElementById("sum-s2-profit") && (document.getElementById("sum-s2-profit").innerHTML = `Gewinn: <span class="${s2.profit >= 0 ? 'text-emerald' : 'text-rose'}">${formatEuroSigned(s2.profit)} (${s2.pct.toFixed(1)}%)</span>`);

  document.getElementById("sum-s1-weight") && (document.getElementById("sum-s1-weight").textContent = s1.weight.toFixed(3).replace(".", ",") + " g");
  document.getElementById("sum-s2-weight") && (document.getElementById("sum-s2-weight").textContent = s2.weight.toFixed(3).replace(".", ",") + " g");

  document.getElementById("sum-s1-irr") && (document.getElementById("sum-s1-irr").textContent = formatPercent(s1.irr));
  document.getElementById("sum-s2-irr") && (document.getElementById("sum-s2-irr").textContent = formatPercent(s2.irr));

  document.getElementById("sum-s1-required-growth") && (document.getElementById("sum-s1-required-growth").textContent = s1.reqGrowth.toFixed(2).replace(".", ",") + "%");
  document.getElementById("sum-s2-required-growth") && (document.getElementById("sum-s2-required-growth").textContent = s2.reqGrowth.toFixed(2).replace(".", ",") + "%");

  // Table
  document.getElementById("td-irr-s1") && (document.getElementById("td-irr-s1").textContent = formatPercent(s1.irr));
  document.getElementById("td-irr-s2") && (document.getElementById("td-irr-s2").textContent = formatPercent(s2.irr));

  document.getElementById("td-fees-s1") && (document.getElementById("td-fees-s1").textContent = "-" + formatEuro(s1.totalFees));
  document.getElementById("td-fees-s2") && (document.getElementById("td-fees-s2").textContent = "-" + formatEuro(s2.totalFees));

  document.getElementById("td-setup-s1") && (document.getElementById("td-setup-s1").textContent = formatEuro(s1.setupCost));
  document.getElementById("td-setup-s2") && (document.getElementById("td-setup-s2").textContent = formatEuro(s2.setupCost));

  document.getElementById("td-buy-s1") && (document.getElementById("td-buy-s1").textContent = formatEuro(s1.buyCost));
  document.getElementById("td-buy-s2") && (document.getElementById("td-buy-s2").textContent = formatEuro(s2.buyCost));

  document.getElementById("td-storage-s1") && (document.getElementById("td-storage-s1").textContent = formatEuro(s1.storageCost));
  document.getElementById("td-storage-s2") && (document.getElementById("td-storage-s2").textContent = formatEuro(s2.storageCost));

  document.getElementById("td-sell-s1") && (document.getElementById("td-sell-s1").textContent = formatEuro(s1.sellCost));
  document.getElementById("td-sell-s2") && (document.getElementById("td-sell-s2").textContent = formatEuro(s2.sellCost));

  document.getElementById("td-final-s1") && (document.getElementById("td-final-s1").textContent = formatEuro(s1.fontVal));
  document.getElementById("td-final-s2") && (document.getElementById("td-final-s2").textContent = formatEuro(s2.fontVal));

  document.getElementById("td-simple-s1") && (document.getElementById("td-simple-s1").innerHTML = `<span class="${s1.profit >= 0 ? 'text-emerald' : 'text-rose'}">${formatEuroSigned(s1.profit)} (${s1.pct.toFixed(1)}%)</span>`);
  document.getElementById("td-simple-s2") && (document.getElementById("td-simple-s2").innerHTML = `<span class="${s2.profit >= 0 ? 'text-emerald' : 'text-rose'}">${formatEuroSigned(s2.profit)} (${s2.pct.toFixed(1)}%)</span>`);

  document.getElementById("td-required-growth-s1") && (document.getElementById("td-required-growth-s1").textContent = s1.reqGrowth.toFixed(2).replace(".", ",") + "%");
  document.getElementById("td-required-growth-s2") && (document.getElementById("td-required-growth-s2").textContent = s2.reqGrowth.toFixed(2).replace(".", ",") + "%");

  document.getElementById("td-delivery-limit-s1") && (document.getElementById("td-delivery-limit-s1").textContent = s1.deliveryLimit !== null ? (s1.deliveryLimit.toLocaleString("de-DE") + " g") : "Nicht möglich");
  document.getElementById("td-delivery-limit-s2") && (document.getElementById("td-delivery-limit-s2").textContent = s2.deliveryLimit !== null ? (s2.deliveryLimit.toLocaleString("de-DE") + " g") : "Nicht möglich");

  document.getElementById("td-delivery-time-s1") && (document.getElementById("td-delivery-time-s1").textContent = formatMonthsGerman(s1.deliveryMonths));
  document.getElementById("td-delivery-time-s2") && (document.getElementById("td-delivery-time-s2").textContent = formatMonthsGerman(s2.deliveryMonths));

  renderDetailsTable('sim');
}

function renderChart(timeline) {
  const canvas = document.getElementById("timelineChartCanvas");
  if (!canvas || typeof Chart === "undefined") return;
  const ctx = canvas.getContext("2d");
  if (chartInstance) chartInstance.destroy();

  const labels = timeline.map(h => "Jahr " + parseFloat(h.year).toFixed(1) + (h.calYear ? " (" + h.calYear + ")" : ""));
  const s1Data = timeline.map(h => h.s1Val);
  const s2Data = timeline.map(h => h.s2Val);
  const deposit = timeline.map(h => h.paid);

  chartInstance = new Chart(ctx, {
    type: "line",
    data: {
      labels,
      datasets: [
        { label: "Modell 1", data: s1Data, borderColor: "#d4a32e", backgroundColor: "rgba(212, 163, 46, 0.12)", fill: true, tension: 0.15, borderWidth: 2, pointRadius: 1 },
        { label: "Modell 2", data: s2Data, borderColor: "#7aa2dc", backgroundColor: "rgba(122, 162, 220, 0.12)", fill: true, tension: 0.15, borderWidth: 2, pointRadius: 1 },
        { label: "Gezahlte Raten", data: deposit, borderColor: "#8da2c0", borderDash: [4,4], fill: false, tension: 0, borderWidth: 1.5, pointRadius: 0 }
      ]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: {
          position: "top",
          labels: {
            boxWidth: 10,
            color: "#cbd5e1",
            font: { family: 'system-ui, -apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif', size: 10, weight: 600 }
          }
        },
        tooltip: {
          mode: "index",
          intersect: false,
          backgroundColor: "#091322",
          titleColor: "#f8fafc",
          bodyColor: "#cbd5e1",
          borderColor: "#233a60",
          borderWidth: 1,
          callbacks: {
            label: (con) => " " + con.dataset.label + ": " + Math.round(con.raw).toLocaleString("de-DE") + " €"
          }
        }
      },
      scales: {
        x: {
          grid: { color: "rgba(35, 58, 96, 0.3)" },
          ticks: { font: { family: 'system-ui, -apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif', size: 9 }, color: "#8da2c0" }
        },
        y: {
          grid: { color: "rgba(35, 58, 96, 0.3)" },
          ticks: { font: { family: 'system-ui, -apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif', size: 9 }, color: "#8da2c0", callback: (val) => val.toLocaleString("de-DE") + " €" }
        }
      }
    }
  });
}


async function loadLivePrices() {
  const spinner = document.getElementById("spinner");
  if (spinner) spinner.style.animation = "pulse 0.5s infinite";

  try {
    const res = await fetch("/api/precious-metals");
    if (res.ok) {
      const data = await res.json();
      if (data.gold && !isNaN(data.gold) && Number(data.gold) > 0) prices.gold = Number(data.gold);
      if (data.silver && !isNaN(data.silver) && Number(data.silver) > 0) prices.silver = Number(data.silver);
      if (data.platinum && !isNaN(data.platinum) && Number(data.platinum) > 0) prices.platinum = Number(data.platinum);
      if (data.palladium && !isNaN(data.palladium) && Number(data.palladium) > 0) prices.palladium = Number(data.palladium);

      const tEl = document.getElementById("ticker-time");
      if (tEl) {
        const timeStr = new Date().toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" });
        tEl.textContent = `Live-Goldkurs: Gold API (XAU/EUR) · Aktualisiert um ${timeStr} Uhr`;
      }
    }
  } catch (err) {
    console.warn("Live-Kurs-Abruf fehlgeschlagen:", err);
  } finally {
    if (spinner) spinner.style.animation = "none";
    renderTickerDOM();
    recalculateAll();
  }
}

function renderTickerDOM() {
  const valGold = document.getElementById("val-gold");
  if (valGold) valGold.textContent = prices.gold.toLocaleString("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " €";

  [1, 2].forEach(slot => {
    const lbmaEl = document.getElementById(`s${slot}-price-lbma`);
    if (lbmaEl && !lbmaEl.dataset.custom) {
      lbmaEl.value = (prices.gold || FALLBACK_PRICES.gold).toFixed(2);
      if (typeof calculateSpreadsFromPrices === "function") {
        calculateSpreadsFromPrices(slot);
      }
    }
  });
}

function formatEuro(v) { return Math.round(v).toLocaleString("de-DE") + " €"; }
function formatEuroSigned(v) { return (v >= 0 ? "+" : "") + Math.round(v).toLocaleString("de-DE") + " €"; }
function formatPercent(v) { return (v >= 0 ? "+" : "") + v.toFixed(2).replace(".", ",") + "% p.a."; }
function getShortName(id) { return PROVIDERS.find(x => x.id === id)?.short || id; }
function getFullName(id) { return PROVIDERS.find(x => x.id === id)?.name || id; }
function getMetalLabelGerman(code) { return { gold: "Gold", silver: "Silber", platinum: "Platin", palladium: "Palladium" }[code] || "Gold"; }
function toggleAnonymization() { initDropdowns(); recalculateAll(); }

function exportReportPDF() {
  if (!simResults) return;
  const jsPDF = window.jspdf ? window.jspdf.jsPDF : window.jsPDF;
  if (!jsPDF) { alert("jsPDF wird geladen, bitte in einem Moment erneut versuchen."); return; }

  const doc = new jsPDF("p", "pt", "a4");
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const marginX = 36;
  const contentWidth = pageWidth - marginX * 2;

  const { month: startMonth, year: startYear, monthName: startMonthName } = getStartDate();
  const endTotalMonths = (startYear * 12 + (startMonth - 1)) + (years * 12) - 1;
  const endYear = Math.floor(endTotalMonths / 12);
  const endMonth = (endTotalMonths % 12) + 1;
  const endMonthName = MONTH_NAMES_GERMAN[endMonth - 1] || "Dezember";

  const oneTimeVal = Number(document.getElementById("param-one-time")?.value || 0);
  const totalPaidStr = simResults.totalPaid.toLocaleString("de-DE") + " €";
  const growthStr = growth.toFixed(1).replace(".", ",") + " % p.a.";
  const paymentModeLabel = (paymentMode === "anfang") ? "Monatsanfang (früher Kauf)" : "Monatsende (späterer Kauf)";
  const interestIntervalLabel = (interestInterval === "monthly") ? "Monatlich anteiliger Wertzuwachs" : "Jährlicher Wertzuwachs";
  const spotPriceStr = formatPriceVal(simResults.spotPrice);
  const createdStr = new Date().toLocaleDateString("de-DE");

  // Header-Banner
  doc.setFillColor(15, 23, 42);
  doc.rect(0, 0, pageWidth, 64, "F");

  // 1. Überschrift
  doc.setTextColor(255, 255, 255);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(17);
  doc.text("Gold-Sparplan Rechner mit Kosten", marginX, 28);

  // 2. Überschrift: Beispielberechnung
  doc.setTextColor(234, 179, 8);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(12);
  doc.text("Beispielberechnung", marginX, 48);

  // Erstellungsdatum rechts im Header
  doc.setTextColor(203, 213, 225);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.5);
  doc.text(`Stand: ${createdStr}`, pageWidth - marginX, 48, { align: "right" });

  let y = 88;

  // Abschnitt 1: Allgemeine Konditionen (Grunddaten)
  doc.setTextColor(15, 23, 42);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(10.5);
  doc.text("1. Allgemeine Konditionen", marginX, y);
  y += 10;

  const generalBody = [
    ["Anlage / Edelmetall", `${simResults.metalName} 999,9`, "Aktueller Referenzkurs", spotPriceStr],
    ["Monatliche Sparrate", `${amount.toLocaleString("de-DE")} € / Monat`, "Einmalige Sonderzahlung", `${oneTimeVal.toLocaleString("de-DE")} €`],
    ["Laufzeit des Sparplans", `${years} ${years === 1 ? "Jahr" : "Jahre"} (${years * 12} Monate)`, "Zeitraum", `${startMonthName} ${startYear} bis ${endMonthName} ${endYear}`],
    ["Eingezahltes Geld gesamt", totalPaidStr, "Angenommene Wertsteigerung", growthStr],
    ["Zeitpunkt Einzahlung", paymentModeLabel, "Wertzuwachs-Berechnung", interestIntervalLabel]
  ];

  if (typeof doc.autoTable === "function") {
    doc.autoTable({
      startY: y,
      body: generalBody,
      theme: "grid",
      styles: { fontSize: 7.5, cellPadding: 2.8, font: "helvetica", textColor: [30, 41, 59], lineColor: [226, 232, 240], lineWidth: 0.5 },
      columnStyles: {
        0: { fontStyle: "bold", fillColor: [248, 250, 252], cellWidth: 112 },
        1: { cellWidth: (contentWidth - 224) / 2 },
        2: { fontStyle: "bold", fillColor: [248, 250, 252], cellWidth: 112 },
        3: { cellWidth: (contentWidth - 224) / 2 }
      },
      margin: { left: marginX, right: marginX }
    });
    y = doc.lastAutoTable.finalY + 22;
  } else {
    y += 100;
  }

  // Abschnitt 2: Gebühren-Parameter im Vergleich
  doc.setTextColor(15, 23, 42);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(10.5);
  doc.text("2. Gebühren-Parameter im Vergleich", marginX, y);
  y += 10;

  const intervalLabelDe = (iv) => {
    if (iv === "monthly") return "monatlich";
    if (iv === "quarterly") return "quartalsweise";
    return "jährlich";
  };

  const formatRatePct = (val) => {
    const n = Number(val || 0);
    const trimmed = n.toFixed(4).replace(/0+$/, "");
    const parts = trimmed.split(".");
    const dec = (parts[1] || "").padEnd(2, "0");
    return `${parts[0]},${dec} %`;
  };

  const getModelFeeSummary = (slot) => {
    const setupType = document.getElementById(`s${slot}-setup-type`)?.value || "fixed";
    const setupFixed = Number(document.getElementById(`s${slot}-setup-fixed`)?.value || 0);
    const setupPct = Number(document.getElementById(`s${slot}-setup`)?.value || 0);
    const setupEuro = simResults[`s${slot}`].setupCost || 0;

    const setupText = (setupType === "percent")
      ? `Prozentual: ${setupPct.toFixed(1).replace(".", ",")} % (${formatEuro(setupEuro)})`
      : `Fester Betrag: ${setupFixed.toLocaleString("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`;

    const splitFee = Number(document.getElementById(`s${slot}-split-fee`)?.value ?? 80);
    const splitGold = Number(document.getElementById(`s${slot}-split-gold`)?.value ?? 20);
    const splitText = (setupEuro > 0)
      ? `${splitFee.toLocaleString("de-DE")} % Gebühr / ${splitGold.toLocaleString("de-DE")} % Goldkauf`
      : `${splitFee.toLocaleString("de-DE")} % / ${splitGold.toLocaleString("de-DE")} % (bei 0 € inaktiv)`;

    const buyPct = Number(document.getElementById(`s${slot}-buy`)?.value || 0);
    const sellPct = Number(document.getElementById(`s${slot}-sell`)?.value || 0);

    const cfg = getStorageConfig(slot);
    const storageText = `${formatRatePct(cfg.storageRate)} (${intervalLabelDe(cfg.storageRateInterval)})`;
    const minStorageText = `${Number(cfg.minStorageAmount || 0).toLocaleString("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} € (${intervalLabelDe(cfg.minStorageInterval)})`;
    const billingModeText = (cfg.storageMode === "gold")
      ? "Vom Goldbestand abziehen"
      : "Zusätzlich abrechnen (am Ende)";

    return {
      setupText,
      splitText,
      buyText: `${buyPct.toFixed(2).replace(".", ",")} %`,
      sellText: `${sellPct.toFixed(2).replace(".", ",")} %`,
      storageText,
      minStorageText,
      billingModeText
    };
  };

  const p1 = getModelFeeSummary(1);
  const p2 = getModelFeeSummary(2);

  const feeParamsBody = [
    ["Einmalige Abschlussgebühr", p1.setupText, p2.setupText],
    ["Ratenaufteilung (Gebühr / Goldkauf)", p1.splitText, p2.splitText],
    ["Einkaufsaufschlag (Aufgeld)", p1.buyText, p2.buyText],
    ["Verkaufsabschlag", p1.sellText, p2.sellText],
    ["Lagerkosten (Intervall)", p1.storageText, p2.storageText],
    ["Mindestlagerkosten (Intervall)", p1.minStorageText, p2.minStorageText],
    ["Verrechnung der Lagerkosten", p1.billingModeText, p2.billingModeText]
  ];

  if (typeof doc.autoTable === "function") {
    doc.autoTable({
      startY: y,
      head: [["Gebühren-Parameter", "Modell 1", "Modell 2"]],
      body: feeParamsBody,
      theme: "grid",
      styles: { fontSize: 7.5, cellPadding: 2.8, font: "helvetica", textColor: [30, 41, 59], lineColor: [226, 232, 240], lineWidth: 0.5 },
      headStyles: { fillColor: [30, 41, 59], textColor: [255, 255, 255], fontStyle: "bold" },
      columnStyles: {
        0: { fontStyle: "bold", cellWidth: 168 },
        1: { cellWidth: (contentWidth - 168) / 2 },
        2: { cellWidth: (contentWidth - 168) / 2 }
      },
      margin: { left: marginX, right: marginX }
    });
    y = doc.lastAutoTable.finalY + 22;
  } else {
    y += 140;
  }

  // Abschnitt 3: Ergebnisse in der bisherigen Form (Übersichtskarten + Vergleichstabelle)
  if (y > pageHeight - 280) {
    doc.addPage();
    y = 40;
  }

  doc.setTextColor(15, 23, 42);
  doc.setFontSize(11.5);
  doc.setFont("helvetica", "bold");
  doc.text("Ergebnis-Übersicht der 2 Modelle", marginX, y);
  y += 14;

  const cols = [simResults.s1, simResults.s2];
  const colGap = 20;
  const colWidth = (contentWidth - colGap) / 2;
  const cardHeight = 92;

  cols.forEach((s, idx) => {
    const x = marginX + idx * (colWidth + colGap);
    doc.setFillColor(248, 250, 252);
    doc.roundedRect(x, y, colWidth, cardHeight, 4, 4, "F");
    doc.setDrawColor(226, 232, 240);
    doc.roundedRect(x, y, colWidth, cardHeight, 4, 4, "S");

    doc.setTextColor(15, 23, 42);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(10);
    doc.text(s.name, x + 12, y + 17);

    doc.setFontSize(14);
    doc.setTextColor(217, 119, 6);
    doc.text(Math.round(s.fontVal).toLocaleString("de-DE") + " €", x + 12, y + 36);

    doc.setFontSize(8.5);
    doc.setTextColor(51, 65, 85);
    doc.setFont("helvetica", "normal");
    const sign = s.profit >= 0 ? "+" : "";
    doc.text(`Gewinn: ${sign}${Math.round(s.profit).toLocaleString("de-DE")} €`, x + 12, y + 53);
    doc.text(`Rendite: ${s.pct.toFixed(1)}% (${s.irr.toFixed(2)}% p.a.)`, x + 12, y + 66);
    doc.text(`Goldmenge: ${s.weight.toFixed(3)} g`, x + 12, y + 79);
  });

  y += cardHeight + 12;

  const tableBody = [
    ["Jährliche Rendite (IRR)", simResults.s1.irr.toFixed(2) + "% p.a.", simResults.s2.irr.toFixed(2) + "% p.a."],
    ["Gesamte Kosten", formatEuro(simResults.s1.totalFees), formatEuro(simResults.s2.totalFees)],
    ["- Einrichtungsgebühr", formatEuro(simResults.s1.setupCost), formatEuro(simResults.s2.setupCost)],
    ["- Einkaufs-Spread", formatEuro(simResults.s1.buyCost), formatEuro(simResults.s2.buyCost)],
    ["- Lagergebühren", formatEuro(simResults.s1.storageCost), formatEuro(simResults.s2.storageCost)],
    ["- Verkaufs-Spread", formatEuro(simResults.s1.sellCost), formatEuro(simResults.s2.sellCost)],
    ["Erforderlicher Goldpreisanstieg", simResults.s1.reqGrowth.toFixed(2) + "%", simResults.s2.reqGrowth.toFixed(2) + "%"],
    ["Auszahlbetrag", formatEuro(simResults.s1.fontVal), formatEuro(simResults.s2.fontVal)],
    ["Beispielhaftes Ziel für physische Auslieferung", simResults.s1.deliveryLimit ? (simResults.s1.deliveryLimit + " g") : "Nicht möglich", simResults.s2.deliveryLimit ? (simResults.s2.deliveryLimit + " g") : "Nicht möglich"],
    ["Spardauer für beispielhaftes Ziel", formatMonthsGerman(simResults.s1.deliveryMonths), formatMonthsGerman(simResults.s2.deliveryMonths)]
  ];

  if (typeof doc.autoTable === "function") {
    doc.autoTable({
      startY: y,
      head: [["Vergleichs-Kategorie", simResults.s1.name, simResults.s2.name]],
      body: tableBody,
      theme: "grid",
      styles: { fontSize: 7.8, cellPadding: 3, font: "helvetica", textColor: [30, 41, 59], lineColor: [226, 232, 240], lineWidth: 0.5 },
      headStyles: { fillColor: [15, 23, 42], textColor: [255, 255, 255], fontStyle: "bold" },
      columnStyles: {
        0: { cellWidth: 195 },
        1: { cellWidth: (contentWidth - 195) / 2 },
        2: { cellWidth: (contentWidth - 195) / 2 }
      },
      margin: { left: marginX, right: marginX }
    });
  }

  // Dezenter Hinweis am Seitenende
  const totalPages = doc.internal.getNumberOfPages();
  doc.setPage(totalPages);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(7.5);
  doc.setTextColor(100, 116, 139);
  doc.text("Hinweis: Unverbindliche Beispielrechnung auf Basis der eingegebenen Konditionen. Keine Anlage-, Steuer- oder Rechtsberatung.", marginX, pageHeight - 20);

  const dateStr = new Date().toISOString().slice(0, 10);
  doc.save(`Gold_Sparplan_Vergleich_${dateStr}.pdf`);
}

function formatEURVal(val) {
  if (typeof val !== "number" || isNaN(val)) return "0,00 €";
  return val.toLocaleString("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " €";
}
function formatGramsVal(val) {
  if (typeof val !== "number" || isNaN(val)) return "0,0000 g";
  return val.toLocaleString("de-DE", { minimumFractionDigits: 4, maximumFractionDigits: 4 }) + " g";
}
function formatPriceVal(val) {
  if (typeof val !== "number" || isNaN(val)) return "0,00 €/g";
  return val.toLocaleString("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " €/g";
}
function formatPctVal(val) {
  if (typeof val !== "number" || isNaN(val)) return "0,00 %";
  return val.toLocaleString("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " %";
}

function toggleDetailsSection(type) {
  if (type === 'sim') {
    isSimDetailsOpen = !isSimDetailsOpen;
    const content = document.getElementById("sim-details-content");
    const arrow = document.getElementById("sim-details-arrow");
    if (content) content.style.display = isSimDetailsOpen ? "block" : "none";
    if (arrow) arrow.textContent = isSimDetailsOpen ? "▲" : "▼";
    if (isSimDetailsOpen) renderDetailsTable('sim');
  }
}

function switchDetailsModel(type, modelNum) {
  if (type === 'sim') {
    activeSimModel = modelNum;
    const btn1 = document.getElementById("btn-tab-sim-m1");
    const btn2 = document.getElementById("btn-tab-sim-m2");
    if (btn1 && btn2) {
      btn1.style.background = (modelNum === 1) ? "var(--navy-interactive)" : "transparent";
      btn1.style.color = (modelNum === 1) ? "var(--gold-400)" : "var(--text-muted)";
      btn1.style.fontWeight = (modelNum === 1) ? "700" : "600";
      btn2.style.background = (modelNum === 2) ? "var(--navy-interactive)" : "transparent";
      btn2.style.color = (modelNum === 2) ? "#93c5fd" : "var(--text-muted)";
      btn2.style.fontWeight = (modelNum === 2) ? "700" : "600";
    }
    renderDetailsTable('sim');
  }
}

function renderDetailsTable(type) {
  if (type === 'sim') {
    const tbody = document.getElementById("sim-details-tbody");
    if (!tbody) return;
    const list = (activeSimModel === 1) ? simDetailsData.m1 : simDetailsData.m2;
    if (!list || list.length === 0) {
      tbody.innerHTML = '<tr><td colspan="12" style="text-align: center; padding: 20px; color: var(--text-muted);">Keine Daten vorhanden. Bitte angenommene Wertentwicklung eingeben.</td></tr>';
      return;
    }
    let html = "";
    for (let i = 0; i < list.length; i++) {
      const r = list[i];
      const isFeeActive = (r.setupPaid > 0);
      const isStorageDue = (r.storageFee > 0);
      const bgStyle = (i % 2 === 1) ? "background: rgba(15, 28, 50, 0.4);" : "background: transparent;";
      html += `<tr style="${bgStyle} border-bottom: 1px solid var(--navy-card-border);">
        <td style="text-align: center; padding: 6px 5px; font-weight: 600; color: var(--text-white);">${r.m}<br><span style="font-size: 9px; color: var(--text-muted);">${r.dateStr}</span></td>
        <td style="text-align: right; padding: 6px 5px; font-family: var(--font-mono); color: var(--text-sub);">${formatEURVal(r.rate)}</td>
        <td style="text-align: right; padding: 6px 5px; font-family: var(--font-mono); color: ${isFeeActive ? 'var(--rose-600)' : 'var(--text-dim)'};">${formatEURVal(r.setupPaid)}</td>
        <td style="text-align: right; padding: 6px 5px; font-family: var(--font-mono); color: ${isStorageDue ? 'var(--rose-600)' : 'var(--text-dim)'}; font-weight: ${isStorageDue ? 'bold' : 'normal'};">
          ${formatEURVal(r.storageFee)}
          ${r.storageDeductedG > 0 ? `<br><span style="font-size: 8.5px; font-weight: normal; color: var(--text-muted);" title="Vom Goldbestand abgezogen (inkl. Verkaufsabschlag)">-${formatGramsVal(r.storageDeductedG)}</span>` : ''}
        </td>
        <td style="text-align: right; padding: 6px 5px; font-family: var(--font-mono); font-weight: 600; background: rgba(16, 185, 129, 0.08); color: #34d399;">${formatEURVal(r.forGold)}</td>
        <td style="text-align: right; padding: 6px 5px; font-family: var(--font-mono); color: var(--text-sub);">${formatPriceVal(r.basePrice)}</td>
        <td style="text-align: right; padding: 6px 5px; font-family: var(--font-mono); color: var(--text-sub);">${formatPctVal(r.buySpread)}</td>
        <td style="text-align: right; padding: 6px 5px; font-family: var(--font-mono); font-weight: 700; color: var(--text-white);">${formatPriceVal(r.effectiveBuyPrice)}</td>
        <td style="text-align: right; padding: 6px 5px; font-family: var(--font-mono); font-weight: 700; background: rgba(212, 163, 46, 0.08); color: var(--gold-400);">${formatGramsVal(r.boughtG)}</td>
        <td style="text-align: right; padding: 6px 5px; font-family: var(--font-mono); font-weight: 700; color: var(--text-white);">${formatGramsVal(r.totalWeight)}</td>
        <td style="text-align: right; padding: 6px 5px; font-family: var(--font-mono); font-weight: 700; background: rgba(74, 111, 165, 0.12); color: #93c5fd;">
          ${formatEURVal(r.totalVal)}
          ${r.sellSpread > 0 ? `<br><span style="font-size: 8.5px; font-weight: normal; color: var(--text-muted);" title="Kurswert vor Verkaufsabschlag (${formatPctVal(r.sellSpread)}): ${formatEURVal(r.spotVal)}">Vor Abschlag: ${formatEURVal(r.spotVal)}</span>` : ''}
        </td>
        <td style="text-align: right; padding: 6px 5px; font-family: var(--font-mono); color: var(--text-muted);">${formatEURVal(r.openSetup)}</td>
      </tr>`;
    }
    tbody.innerHTML = html;
  }
}

function exportDetailsCSV(type = 'sim') {
  const modelNum = activeSimModel;
  const list = (modelNum === 1 ? simDetailsData.m1 : simDetailsData.m2);
  if (!list || list.length === 0) {
    return;
  }

  const headers = [
    "Monat", "Datum", "Sparrate (EUR)", "Gebuehrentilgung (EUR)", "Lagerkosten (EUR)", "Abgezogene Goldmenge fuer Lagerkosten (g)",
    "Fuer Goldkauf (EUR)", "Gold-Referenzkurs (EUR/g)", "Einkaufs-Aufgeld (%)",
    "Effektiver Einkaufskurs (EUR/g)", "Gekaufte Goldmenge (g)", "Gesamtbestand Gold (g)", "Wert nach Verkaufsabschlag (EUR)", "Kurswert vor Abschlag (EUR)", "Verbleibende Abschlussgebuehr (EUR)"
  ];

  const csvRows = [headers.join(";")];
  list.forEach(r => {
    const row = [
      r.m,
      r.dateStr,
      r.rate.toFixed(2).replace(".", ","),
      r.setupPaid.toFixed(2).replace(".", ","),
      r.storageFee.toFixed(2).replace(".", ","),
      (r.storageDeductedG || 0).toFixed(4).replace(".", ","),
      r.forGold.toFixed(2).replace(".", ","),
      r.basePrice.toFixed(2).replace(".", ","),
      r.buySpread.toFixed(2).replace(".", ","),
      r.effectiveBuyPrice.toFixed(2).replace(".", ","),
      r.boughtG.toFixed(4).replace(".", ","),
      r.totalWeight.toFixed(4).replace(".", ","),
      r.totalVal.toFixed(2).replace(".", ","),
      r.spotVal.toFixed(2).replace(".", ","),
      r.openSetup.toFixed(2).replace(".", ",")
    ];
    csvRows.push(row.join(";"));
  });

  const csvContent = "\uFEFF" + csvRows.join("\r\n");
  const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `Berechnungsdetails_Simulation_Modell${modelNum}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

// Global exposure for HTML event handlers
window.setPaymentMode = setPaymentMode;
window.setInterestInterval = setInterestInterval;
window.updateStartDate = updateStartDate;
window.recalculateAll = recalculateAll;
window.toggleCollapsible = toggleCollapsible;
window.toggleMobileTable = toggleMobileTable;
window.toggleDetailsSection = toggleDetailsSection;
window.switchDetailsModel = switchDetailsModel;
window.exportDetailsCSV = exportDetailsCSV;
window.updateSetupFieldsVisibility = updateSetupFieldsVisibility;
window.changeStorageInterval = changeStorageInterval;
window.changeMinStorageInterval = changeMinStorageInterval;
window.setStorageBillingMode = setStorageBillingMode;
window.storageBillingModes = storageBillingModes;
window.storageRateIntervals = storageRateIntervals;
window.minStorageIntervals = minStorageIntervals;
window.storageIntervals = storageIntervals;
window.calculateStorageFee = calculateStorageFee;
window.applyStorageFeeToRate = applyStorageFeeToRate;
window.intervalToMonths = intervalToMonths;
window.getStorageConfig = getStorageConfig;
window.applyPreset = applyPreset;
window.applyProAurumProductPreset = applyProAurumProductPreset;
window.toggleAnonymization = toggleAnonymization;
window.exportReportPDF = exportReportPDF;
window.calculateSpreadsFromPrices = calculateSpreadsFromPrices;

window.addEventListener("DOMContentLoaded", () => {
  initDropdowns();
  setupSliders();
  updateStartDate();
  loadLivePrices();
  recalculateAll();
});
