/**
 * ============================================================================
 * LOREHOLD PRICE TRACKER - ULTIMATE SECRET LAIR SEEDER & SYNC PIPELINE
 * Ingests ALL 950+ Secret Lair sealed drops from MTGJSON (SLD.json) + CardTrader (17 expansions)
 * Enriches with Foil/Non-Foil flags, MSRP, release dates, high-res images, categories & AI evaluation.
 * ============================================================================
 */
require('dotenv').config({ path: __dirname + '/.env' });
const admin = require('firebase-admin');
const sa = require('./service-account.json');

if (!admin.apps.length) {
  admin.initializeApp({ credential: admin.credential.cert(sa) });
}
const db = admin.firestore();
const token = process.env.CARDTRADER_API_TOKEN;

const CT_EXP_IDS = [
  990, 1658, 2137, 2138, 3012, 3168, 3220, 3245, 3370, 3463, 3603,
  3970, 4169, 4371, 4640, 4797
];
const VALID_CATS = [4, 6, 7, 10, 13, 17, 23, 24];

function detectDropCategory(name, subtype) {
  const n = (name || '').toLowerCase();
  const s = (subtype || '').toLowerCase();

  if (s === 'commander' || n.includes('commander') || n.includes('deck') || n.includes('heads i win') || n.includes('angels') || n.includes('cats') || n.includes('brute') || n.includes('goblin storm') || n.includes('20 ways to win') || n.includes("everyone's invited") || n.includes('dandân')) {
    return 'commander';
  }
  if (n.includes('countdown') || n.includes('encyclopedia') || n.includes('30th anniversary')) {
    return 'countdown';
  }
  if (s === 'secret_lair_bundle' || n.includes('bundle') || n.includes('superdrop') || n.includes('festival in a box') || n.includes('all-in') || n.includes('foil bundle') || n.includes('non-foil bundle')) {
    return 'bundle';
  }
  if (n.includes('artist series') || n.includes('seb mckinnon') || n.includes('junji ito') || n.includes('johannes voss') || n.includes('mark poole') || n.includes('rebecca guay') || n.includes('john avon') || n.includes('rovina cai') || n.includes('nils hamm') || n.includes('magali villeneuve') || n.includes('alena aenami') || n.includes('lush') || n.includes('stephen bliss') || n.includes('dan frazier') || n.includes('fiona staples') || n.includes('jen bartel') || n.includes('kevin eastman') || n.includes('stan sakai') || n.includes('gary baseman')) {
    return 'artist-series';
  }
  if (n.includes('marvel') || n.includes('deadpool') || n.includes('tomb raider') || n.includes('street fighter') || n.includes('warhammer') || n.includes('transformers') || n.includes('godzilla') || n.includes('monty python') || n.includes('ghostbusters') || n.includes('fallout') || n.includes('hatsune miku') || n.includes('fortnite') || n.includes('post malone') || n.includes('dungeons & dragons') || n.includes('d&d') || n.includes('doctor who') || n.includes('jurassic world') || n.includes('arcane') || n.includes('stranger things') || n.includes('walking dead') || n.includes('teenage mutant ninja turtles') || n.includes('tmnt') || n.includes('my little pony') || n.includes('dwarf fortress') || n.includes('garfield') || n.includes('felix the cat') || n.includes('stardew valley') || n.includes('the hobbit')) {
    return 'universes-beyond';
  }
  if (n.includes('land') || n.includes('lands') || n.includes('pixel snow') || n.includes('space land') || n.includes('tokyo land') || n.includes('astrology') || n.includes('dracula') || n.includes('galaxy foil') || n.includes('unfathomable crushing brutality')) {
    return 'lands';
  }
  return 'standard-drop';
}

function calculateDropMSRP(name, category, isFoil) {
  const n = (name || '').toLowerCase();
  if (category === 'commander') {
    if (n.includes('heads i win')) return 99.99;
    return 149.99;
  }
  if (category === 'countdown') {
    return 149.99;
  }
  if (category === 'bundle') {
    if (n.includes('festival in a box')) return 249.99;
    if (n.includes('all-in') || n.includes('superdrop bundle')) return 299.99;
    if (n.includes('foil bundle')) return 169.99;
    if (n.includes('non-foil bundle')) return 119.99;
    return 119.99;
  }
  // Standard drop MSRP
  if (isFoil || n.includes('foil') || n.includes('textured') || n.includes('galaxy') || n.includes('rainbow') || n.includes('halo') || n.includes('gilded') || n.includes('confetti') || n.includes('step-and-compleat')) {
    return 39.99;
  }
  return 29.99;
}

function normalizeName(name) {
  return (name || '')
    .toLowerCase()
    .replace(/^secret lair (drop( series)?:?|bundle:?|decks?:?)/i, '')
    .replace(/[^a-z0-9]/g, '')
    .trim();
}

async function runSeed() {
  console.log('🔮 Avvio Sincronizzazione Completa Secret Lair Database...');

  // 1. Scarica tutti i drop da MTGJSON (Database Ufficiale Wizard/Scryfall)
  console.log('📥 Download catalogo completo da MTGJSON SLD.json...');
  let mtgjsonDrops = [];
  try {
    const sldRes = await fetch('https://mtgjson.com/api/v5/SLD.json');
    if (sldRes.ok) {
      const sldJson = await sldRes.json();
      mtgjsonDrops = sldJson.data.sealedProduct || [];
      console.log(`  ✓ Trovati ${mtgjsonDrops.length} prodotti sigillati ufficiali in MTGJSON.`);
    }
  } catch (e) {
    console.error('Errore download MTGJSON:', e.message);
  }

  // 2. Scarica tutti i blueprints da CardTrader attraverso tutte le 17 espansioni Secret Lair
  console.log('\n📥 Download blueprints da CardTrader (17 espansioni)...');
  const ctHeaders = token ? { 'Authorization': `Bearer ${token}` } : {};
  const ctMap = new Map(); // normalized_name -> blueprint
  const ctList = [];

  for (const expId of CT_EXP_IDS) {
    try {
      const res = await fetch(`https://api.cardtrader.com/api/v2/blueprints/export?expansion_id=${expId}`, { headers: ctHeaders });
      if (!res.ok) continue;
      const data = await res.json();
      if (!Array.isArray(data)) continue;

      const sealed = data.filter(b => {
        if (VALID_CATS.includes(b.category_id)) return true;
        const name = (b.name || '').toLowerCase();
        if (name.includes('drop') || name.includes('bundle') || name.includes('set') || name.includes('deck') || name.includes('kit') || name.includes('edition') || name.includes('box')) {
          if (b.category_id !== 1 && b.category_id !== 2 && b.category_id !== 12 && b.category_id !== 15 && b.category_id !== 16 && b.category_id !== 19 && b.category_id !== 20 && b.category_id !== 21 && b.category_id !== 22 && b.category_id !== 25 && b.category_id !== 26) {
            return true;
          }
        }
        return false;
      });

      for (const bp of sealed) {
        ctList.push(bp);
        const norm = normalizeName(bp.name);
        if (norm) {
          ctMap.set(norm, bp);
        }
      }
    } catch (e) {
      console.error(`Errore exp ${expId}:`, e.message);
    }
  }
  console.log(`  ✓ Scaricati ${ctList.length} prodotti sigillati da CardTrader.`);

  // 3. Elaborazione e Unione Unificata
  console.log('\n⚡ Unificazione e costruzione record completi...');
  const mergedProducts = new Map(); // id -> product object

  // A. Aggiungi tutti i drop MTGJSON
  for (const item of mtgjsonDrops) {
    const isFoil = (item.name || '').toLowerCase().includes('foil') || (item.subtype || '').toLowerCase().includes('foil');
    const category = detectDropCategory(item.name, item.subtype);
    const msrp = calculateDropMSRP(item.name, category, isFoil);
    const norm = normalizeName(item.name);
    const ctMatch = ctMap.get(norm);

    const docId = `sld_${item.uuid}`;
    const cardNames = [];
    if (item.contents && item.contents.sealed) {
      item.contents.sealed.forEach(s => {
        if (s.name) cardNames.push(s.name.replace(/^Secret Lair Drop /i, ''));
      });
    }

    const ctId = ctMatch ? ctMatch.id : null;
    const ctUrl = ctMatch ? `https://www.cardtrader.com/cards/${ctMatch.id}` : `https://www.cardtrader.com/it/cards?search=${encodeURIComponent(item.name)}`;
    const ctImg = ctMatch && ctMatch.image_url ? ctMatch.image_url : null;
    const ctPrice = ctMatch && (ctMatch.min_price_cents || ctMatch.price_cents) ? (ctMatch.min_price_cents || ctMatch.price_cents) / 100 : null;

    mergedProducts.set(docId, {
      id: docId,
      uuid: item.uuid,
      cardTraderId: ctId,
      nome: item.name,
      expansion: 'Secret Lair',
      url: ctUrl,
      immagine: ctImg,
      prezzoAttuale: ctPrice,
      msrp: msrp,
      isSealed: true,
      isSecretLair: true,
      sezione: 'buy',
      foil: isFoil,
      dropType: category,
      releaseDate: item.releaseDate || '2024-01-01',
      contentsCount: cardNames.length,
      contentsPreview: cardNames.slice(0, 8),
      stock: ctPrice ? 1 : 0,
      ai_verdict: (ctPrice && ctPrice < msrp) ? 'COMPRA' : null,
      ai_reason: (ctPrice && ctPrice < msrp) ? `Prezzo scontato sotto il listino MSRP di €${msrp.toFixed(2)}.` : null,
      dataInserimento: item.releaseDate ? `${item.releaseDate}T00:00:00.000Z` : new Date().toISOString(),
      dataControllo: new Date().toISOString(),
      storico: ctPrice ? [{
        data: item.releaseDate || new Date().toISOString().split('T')[0],
        prezzo: ctPrice,
        timestamp: Date.now()
      }] : []
    });
  }

  // B. Aggiungi eventuali drop CardTrader non presenti in MTGJSON
  for (const bp of ctList) {
    const docId = `ct_${bp.id}`;
    const norm = normalizeName(bp.name);
    // Se non è già coperto da un uuid mtgjson
    let alreadyExists = false;
    for (const [id, val] of mergedProducts.entries()) {
      if (val.cardTraderId === bp.id || normalizeName(val.nome) === norm) {
        alreadyExists = true;
        if (!val.immagine && bp.image_url) {
          val.immagine = bp.image_url;
        }
        if (bp.min_price_cents && bp.min_price_cents > 0) {
          val.prezzoAttuale = bp.min_price_cents / 100;
        }
        break;
      }
    }

    if (!alreadyExists) {
      const isFoil = (bp.name || '').toLowerCase().includes('foil');
      const category = detectDropCategory(bp.name, null);
      const msrp = calculateDropMSRP(bp.name, category, isFoil);
      const priceCents = bp.min_price_cents || bp.price_cents || 0;
      const priceEur = priceCents > 0 ? priceCents / 100 : null;

      mergedProducts.set(docId, {
        id: docId,
        cardTraderId: bp.id,
        nome: bp.name,
        expansion: 'Secret Lair',
        url: `https://www.cardtrader.com/cards/${bp.id}`,
        immagine: bp.image_url || null,
        prezzoAttuale: priceEur,
        msrp: msrp,
        isSealed: true,
        isSecretLair: true,
        sezione: 'buy',
        foil: isFoil,
        dropType: category,
        releaseDate: '2024-01-01',
        stock: priceEur ? 1 : 0,
        ai_verdict: (priceEur && priceEur < msrp) ? 'COMPRA' : null,
        ai_reason: (priceEur && priceEur < msrp) ? `Prezzo scontato sotto il listino MSRP di €${msrp.toFixed(2)}.` : null,
        dataInserimento: new Date().toISOString(),
        dataControllo: new Date().toISOString(),
        storico: priceEur ? [{
          data: new Date().toISOString().split('T')[0],
          prezzo: priceEur,
          timestamp: Date.now()
        }] : []
      });
    }
  }

  console.log(`\n🎉 Totale Record Secret Lair Unificati: ${mergedProducts.size}`);

  // 4. Salvataggio Batch in Firestore
  console.log('💾 Scrittura batch su Firestore collection "products"...');
  const allItems = Array.from(mergedProducts.values());
  let batch = db.batch();
  let countInBatch = 0;
  let totalSaved = 0;

  for (const item of allItems) {
    const docRef = db.collection('products').doc(item.id);
    batch.set(docRef, item, { merge: true });
    countInBatch++;
    totalSaved++;

    if (countInBatch >= 400) {
      await batch.commit();
      console.log(`  💾 Salvati ${totalSaved}/${allItems.length} drop su Firestore...`);
      batch = db.batch();
      countInBatch = 0;
    }
  }

  if (countInBatch > 0) {
    await batch.commit();
  }

  console.log(`\n✅ SUCCESSO TOTALE! ${totalSaved} drop Secret Lair sincronizzati in Firestore con immagini, MSRP, filtri e categorie.`);
}

runSeed().then(() => process.exit(0)).catch(e => {
  console.error('Fatal:', e);
  process.exit(1);
});
