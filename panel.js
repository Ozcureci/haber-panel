"use strict";
const API = "https://api.github.com/repos/Ozcureci/manisa-haber";
const SAHIP = "ozcureci", BOT = "github-actions[bot]";
const KATEGORI = ["Gündem", "Spor", "Ekonomi", "Sağlık", "Siyaset", "Kültür", "Magazin", "Teknoloji", "Sürdürülebilirlik"];
const $ = i => document.getElementById(i);
const ana = $("ana");
let tarama = null, anahtar = "", haberler = [], acik = null, zaman = 0, sira = 0;
const resimler = new Map();

const depo = {
  al(k) { try { return localStorage.getItem(k) || ""; } catch { return ""; } },
  yaz(k, v) { try { v ? localStorage.setItem(k, v) : localStorage.removeItem(k); } catch { /* gizli sekme */ } },
};

// Butun metinler textContent ile yazilir, HTML olarak yorumlanmaz.
function el(etiket, ozellik = {}, ...icerik) {
  const e = document.createElement(etiket);
  for (const [k, v] of Object.entries(ozellik)) {
    if (k.startsWith("on")) e.addEventListener(k.slice(2), v);
    else if (k in e) e[k] = v;
    else e.setAttribute(k, v);
  }
  e.append(...icerik.filter(x => x != null && x !== false));
  return e;
}

class Hata extends Error { constructor(m, kod) { super(m); this.kod = kod; } }

async function istek(yol, { yontem = "GET", veri, ham } = {}) {
  let y;
  try {
    y = await fetch(API + yol, {
      method: yontem, cache: "no-store", body: veri && JSON.stringify(veri),
      headers: { Authorization: "Bearer " + anahtar, Accept: ham ? "application/vnd.github.raw+json" : "application/vnd.github+json" },
    });
  } catch { throw new Hata("İnternet bağlantısı yok ya da GitHub'a ulaşılamıyor.", 0); }
  if (y.status === 401) throw new Hata("Anahtar geçersiz ya da süresi dolmuş.", 401);
  if (y.status === 403 || y.status === 429) throw new Hata("GitHub izin vermedi. Anahtarın yetkisi eksik ya da çok sık istek gönderildi.", y.status);
  if (!y.ok) throw new Hata(`GitHub hata verdi (${y.status}).`, y.status);
  if (ham === "json") return y.json();
  return ham ? y.blob() : y.status === 204 ? null : y.json();
}

const sade = s => (s || "").toLocaleLowerCase("tr").replace(/ı/g, "i").normalize("NFKD").replace(/[^a-z0-9]/g, "");
const KOMUT = ["fotoara", "fotosec", "gorsel", "yayinla", "yayinlamanset", "site", "instagram", "sil", "duzelt", "yeniden", "vazgec"];

function coz(govde) {
  const [ust, ...kalan] = (govde || "").replace(/\r\n/g, "\n").split("\n---\n");
  const b = { metin: kalan.join("\n---\n").trim() };
  for (const s of ust.split("\n")) {
    const i = s.indexOf(":");
    if (i > 0) b[sade(s.slice(0, i))] = s.slice(i + 1).trim();
  }
  return b;
}

const temiz = m => m.replace(/<!--[\s\S]*?-->/g, "").replace(/!\[[^\]]*\]\([^)]*\)/g, "").replace(/\*\*/g, "")
  .replace(/Yayınlamak için buraya[\s\S]*$/, "").replace(/\n{3,}/g, "\n\n").trim();

function hazirla(is, yorumlar) {
  const h = { no: is.number, baslik: is.title, govde: is.body || "", tarih: is.created_at, kayit: null, mesaj: "", surer: true };
  let icerik = h.govde;
  for (const y of yorumlar) {
    const bot = y.user.login === BOT, m = y.body || "";
    if (bot) {
      const d = m.match(/<!-- durum:(\{.*?\}) -->/), e = m.match(/onayını bekliyor\*\* \(no: (\d+)\)/);
      if (d) try { h.kayit = JSON.parse(d[1]); } catch { /* bozuk kayit */ }
      else if (e && !h.kayit) h.kayit = { site: +e[1], eski: true };
      h.mesaj = temiz(m); h.surer = false; h.son = y.id;
      if (h.bekleyen && !m.includes("❌")) { icerik = h.bekleyen; h.surum = y.id; }
      h.bekleyen = null;
    } else if (y.user.login.toLowerCase() === SAHIP) {
      const [ilk, ...k] = m.trim().split("\n");
      if (KOMUT.includes(sade(ilk))) { h.surer = true; h.bekleyen = sade(ilk) === "duzelt" ? k.join("\n") : null; }
    }
  }
  h.bilgi = { ...coz(h.govde), ...coz(icerik) };
  const k = h.kayit || {};
  h.hata = h.mesaj.includes("❌");
  h.durum = h.surer ? "surer" : k.silindi ? "silindi" : !h.kayit ? "hata"
    : k.siteyayin && (k.instayayin || !k.buffer) ? "yayinda" : k.siteyayin || k.instayayin ? "yarim" : "bekliyor";
  return h;
}

const DURUM = {
  surer: ["surer", "Hazırlanıyor"], bekliyor: ["bekliyor", "Onayını bekliyor"], yayinda: ["yayinda", "Yayında"],
  yarim: ["bekliyor", "Yarısı yayında"], hata: ["hata", "Hazırlanamadı"], silindi: ["surer", "Silindi"],
};
function durumYazisi(h) {
  if (h.durum === "yarim") return h.kayit.siteyayin ? "Sitede yayında, Instagram bekliyor" : "Instagram'da, site bekliyor";
  if (h.durum === "surer" && h.kayit) return "İşlem sürüyor";
  return DURUM[h.durum][1];
}

async function hepsiniAl() {
  const [isler, yorumlar] = await Promise.all([
    istek("/issues?state=all&per_page=30&sort=created&direction=desc"),
    istek("/issues/comments?per_page=100&sort=created&direction=desc"),
  ]);
  const grup = new Map();
  for (const y of yorumlar.reverse()) {
    const no = +y.issue_url.split("/").pop();
    (grup.get(no) || grup.set(no, []).get(no)).push(y);
  }
  haberler = await Promise.all(isler.filter(i => !i.pull_request).map(async i => {
    let y = grup.get(i.number) || [];
    if (y.length < i.comments) y = await istek(`/issues/${i.number}/comments?per_page=100`);
    return hazirla(i, y);
  }));
}
async function biriniAl(no) {
  const [i, y] = await Promise.all([istek("/issues/" + no), istek(`/issues/${no}/comments?per_page=100`)]);
  const h = hazirla(i, y), k = haberler.findIndex(x => x.no === no);
  if (k < 0) haberler.unshift(h); else haberler[k] = h;
  return h;
}

async function onizleme(img, h) {
  const k = h.no + ":" + (h.surum || h.son || 0);
  try {
    if (!resimler.has(k)) resimler.set(k, istek(`/contents/gorsel/${h.no}.jpg`, { ham: true }).then(b => URL.createObjectURL(new Blob([b], { type: "image/jpeg" }))));
    img.src = await resimler.get(k);
  } catch (e) {
    resimler.delete(k);
    if (!img.className) return img.replaceWith(el("span", { className: "bosfoto" }));
    const bekler = h.durum === "bekliyor" || h.durum === "yarim" && !h.kayit.instayayin;
    img.replaceWith(e.kod !== 404 ? kotu("Görsel yüklenemedi. " + e.message) : !bekler ? "" : !h.kayit.buffer && !h.kayit.eski ? el("div", { className: "mesaj" }, "Instagram görseli için fotoğraf gerekiyor.",
      el("div", { className: "dugmeler" }, el("button", { className: "ikinci", onclick: () => git("foto/" + h.no) }, "Fotoğraf seç"))) : el("div", { className: "mesaj" }, "Bu haberin Instagram görseli henüz hazırlanmamış.",
      el("div", { className: "dugmeler" }, el("button", { className: "ikinci", onclick: () => komut(h, "görsel") }, "Görseli hazırla"))));
  }
}

const saat = t => new Date(t).toLocaleString("tr-TR", { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" });

function ekran(baslik, { geri = true, yeni = false } = {}) {
  clearTimeout(zaman); sira++;
  $("baslik").textContent = baslik; $("geri").hidden = !geri; $("yeni").hidden = !yeni;
  ana.replaceChildren(); scrollTo(0, 0);
  return sira;
}
const bekleme = m => el("div", { className: "mesaj bekle" }, m);
const kotu = m => el("div", { className: "mesaj kotu", role: "alert" }, m);

// ---- Giris ----
function giris(mesaj) {
  ekran("Haber Paneli", { geri: false });
  const a = el("input", { type: "password", autocomplete: "off", id: "anahtar", placeholder: "github_pat_…" });
  const d = el("button", { className: "ana", onclick: gir }, "Giriş yap");
  const uyari = el("div");
  if (mesaj) uyari.append(kotu(mesaj));
  async function gir() {
    anahtar = a.value.trim();
    if (!anahtar) return a.focus();
    d.disabled = true; uyari.replaceChildren();
    try { await istek("/issues?per_page=1"); depo.yaz("anahtar", anahtar); yolla(); }
    catch (e) {
      uyari.replaceChildren(kotu(e.kod === 404 ? "Bu anahtar manisa-haber projesini göremiyor. Oluştururken projeyi ve izinleri seçtiğinden emin ol." : e.message));
      d.disabled = false;
    }
  }
  a.addEventListener("keydown", e => e.key === "Enter" && gir());
  ana.append(el("p", {}, "GitHub'da oluşturduğun anahtarı yapıştır. Yalnızca bu telefonda saklanır, bir daha sorulmaz."), uyari,
    el("label", { htmlFor: "anahtar" }, "Anahtar"), a, el("div", { className: "dugmeler" }, d));
}

function sekme(hangi) {
  const b = (ad, yol, s) => el("button", { className: s ? "secili" : "", "aria-current": s ? "page" : "false", onclick: () => git(yol) }, ad);
  return el("nav", { className: "sekme", "aria-label": "Bölümler" }, b("Haberlerim", "", hangi === 0), b("Tarama", "tarama", hangi === 1));
}

// ---- Tarama ----
const TUR = ["Hepsi", "Manisa", "Spor", "Türkiye"];
let tur = "Hepsi";
const gizli = () => { try { return JSON.parse(depo.al("gizli") || "[]"); } catch { return []; } };
const guvenli = u => { try { return new URL(u).protocol === "https:" ? u : null; } catch { return null; } };
async function taramaAc() {
  acik = null;
  const s = ekran("Tarama", { geri: false, yeni: true });
  tarama ? taramaCiz() : ana.append(sekme(1), bekleme("Haberler yükleniyor"));
  await taramaAl(s);
}
async function taramaAl(s) {
  try { tarama = await istek("/contents/tarama/liste.json", { ham: "json" }); if (s === sira) taramaCiz(); }
  catch (e) {
    if (s !== sira) return;
    if (e.kod === 401) return cik(e.message);
    ana.replaceChildren(sekme(1), e.kod === 404 ? el("p", {}, "Henüz tarama yapılmamış.") : kotu(e.message), el("div", { className: "dugmeler" }, el("button", { className: "ana", onclick: simdiTara }, "Şimdi tara")));
  }
  if (s === sira) zaman = setTimeout(() => taramaAl(s), 120000);
}
async function simdiTara() {
  const s = ++sira, eski = tarama?.zaman, bas = Date.now();
  clearTimeout(zaman);
  ana.replaceChildren(sekme(1), bekleme("Kaynaklar taranıyor, genelde yarım dakika sürer."));
  try {
    const kutu = (await istek("/issues?state=all&per_page=1&direction=asc"))[0];
    if (!kutu) throw new Hata("Önce bir haber ekle, sonra buradan tarayabilirsin.");
    await istek(`/issues/${kutu.number}/comments`, { yontem: "POST", veri: { body: "tara-simdi" } });
  } catch (e) { if (s === sira) { taramaCiz(); ana.prepend(kotu("Tarama başlatılamadı. " + e.message)); } return; }
  const bak = async () => {
    if (s !== sira) return;
    try { const y = await istek("/contents/tarama/liste.json", { ham: "json" }); if (s !== sira) return; if (y.zaman !== eski || Date.now() - bas > 90000 && new Date(y.zaman) > bas - 60000) { tarama = y; taramaCiz(); zaman = setTimeout(() => taramaAl(s), 120000); return; } }
    catch { /* birazdan yeniden dene */ }
    if (Date.now() - bas > 240000) { taramaCiz(); ana.prepend(kotu("Tarama uzun sürdü. Birazdan tekrar bak.")); return; }
    zaman = setTimeout(bak, 5000);
  };
  zaman = setTimeout(bak, 12000);
}
function taramaCiz() {
  if (!tarama) { ana.replaceChildren(sekme(1), el("div", { className: "dugmeler" }, el("button", { className: "ana", onclick: simdiTara }, "Şimdi tara"))); return; }
  const g = new Set(gizli()), hepsi = (tarama.haberler || []).filter(h => h.kaynak?.length && !g.has(h.kaynak[0].url));
  const l = hepsi.filter(h => tur === "Hepsi" || h.tur === tur);
  const gun = new Date(tarama.zaman), bugun = gun.toDateString() === new Date().toDateString();
  ana.replaceChildren(sekme(1),
    el("div", { className: "ust" }, el("p", { className: "not" }, `Son tarama: ${bugun ? gun.toLocaleTimeString("tr-TR", { hour: "2-digit", minute: "2-digit" }) : saat(tarama.zaman)}`), el("button", { className: "ikinci dar", onclick: simdiTara }, "Şimdi tara")),
    el("div", { className: "suz", role: "group", "aria-label": "Süz" }, ...TUR.map(t => el("button", { className: t === tur ? "secili" : "", "aria-pressed": String(t === tur), onclick: () => { tur = t; taramaCiz(); } }, `${t} ${t === "Hepsi" ? hepsi.length : hepsi.filter(h => h.tur === t).length}`))),
    tarama.kendihata && el("div", { className: "mesaj" }, "Kendi siten okunamadı. Sitede olan haberler de listede çıkabilir.") || "",
    tarama.hatali?.length ? el("p", { className: "not" }, "Şu an ulaşılamayan kaynaklar: " + tarama.hatali.join(", ")) : "",
    ...(l.length ? l.map(h => el("button", { className: "kart satir", onclick: () => { secili = h; git("oneri"); } },
      el("span", { className: "saat" }, new Date(h.zaman).toLocaleTimeString("tr-TR", { hour: "2-digit", minute: "2-digit" })),
      el("span", {}, el("h3", {}, h.baslik), el("p", {}, h.kaynak.length > 1 ? `${h.kaynak.length} kaynakta var` : h.kaynak[0].ad))))
      : [el("p", {}, "Bu bölümde yeni haber yok.")]));
}
let secili = null;
async function hazirlat(h, d) {
  d.disabled = true; d.textContent = "Gönderiliyor";
  try {
    const i = await istek("/issues", { yontem: "POST", veri: { title: h.baslik.slice(0, 200), body: [`Hazırla: ${h.tur}`, ...h.kaynak.map(k => k.url).filter(guvenli).slice(0, 8)].join("\n") } });
    gizle(h); secili = null; git("haber/" + i.number, true);
  } catch (e) { d.disabled = false; d.textContent = "Yeniden dene"; ana.prepend(kotu("Gönderilemedi. " + e.message)); }
}
const gizle = h => depo.yaz("gizli", JSON.stringify([h.kaynak[0].url, ...gizli()].slice(0, 300)));
function oneriAc() {
  const h = secili;
  if (!h) return git("tarama", true);
  ekran("Haber önerisi"); acik = null;
  ana.append(el("article", { className: "metin" }, el("h2", {}, h.baslik), el("p", { className: "ozet" }, `${h.tur}, ilk yayın ${saat(h.zaman)}`),
    el("h3", {}, h.kaynak.length > 1 ? `${h.kaynak.length} kaynakta var` : "Tek kaynakta var"),
    ...h.kaynak.filter(k => guvenli(k.url)).map(k => el("p", {}, el("a", { href: k.url, target: "_blank", rel: "noopener noreferrer" }, k.ad), el("br"), k.baslik))),
    el("div", { className: "dugmeler" },
      el("button", { className: "ana", onclick: e => hazirlat(h, e.currentTarget) }, "Haberi hazırla"),
      el("button", { className: "ikinci", onclick: () => git("yeni") }, "Kendim yazacağım"),
      el("button", { className: "tehlike", onclick: () => { gizle(h); git("tarama", true); } }, "Bu öneriyi gizle")),
    el("p", { className: "not" }, "Metin, fotoğraf ve Instagram görseli hazırlanır. Hiçbir şey yayınlanmaz, önce sen okuyup onaylarsın."));
}

// ---- Liste ----
async function liste(sessiz) {
  acik = null;
  const s = sessiz ? sira : ekran("Haberler", { geri: false, yeni: true });
  if (!sessiz) haberler.length ? listeCiz() : ana.append(sekme(0), bekleme("Haberler yükleniyor"));
  try { await hepsiniAl(); if (s === sira) listeCiz(); }
  catch (e) { if (s !== sira) return; if (e.kod === 401) return cik(e.message); if (!sessiz) ana.replaceChildren(sekme(0), kotu(e.message), el("button", { className: "ikinci", onclick: () => liste() }, "Yeniden dene")); }
  if (s === sira) zaman = setTimeout(() => liste(true), haberler.some(h => h.durum === "surer") ? 6000 : 45000);
}
function listeCiz() {
  const kart = h => {
    const img = el("img", { alt: "" });
    onizleme(img, h);
    return el("button", { className: "kart", onclick: () => git("haber/" + h.no) }, img,
      el("span", {}, el("h3", {}, h.baslik), el("span", { className: "durum " + DURUM[h.durum][0] }, durumYazisi(h)),
        el("p", {}, `${h.bilgi.kategori || "Kategori yok"}, ${saat(h.tarih)}`)));
  };
  const b = haberler.filter(h => ["surer", "bekliyor", "yarim", "hata"].includes(h.durum)), y = haberler.filter(h => h.durum === "yayinda");
  ana.replaceChildren(sekme(0),
    el("h2", { className: "bolum" }, "Onay bekleyenler"),
    ...(b.length ? b.map(kart) : [el("p", { className: "not" }, "Bekleyen haber yok. Yeni haber düğmesinden ekleyebilirsin.")]),
    ...(y.length ? [el("h2", { className: "bolum" }, "Yayınlananlar"), ...y.map(kart)] : []),
    el("button", { className: "tehlike", onclick: () => sor("Bu telefondan çıkılsın mı?", "Anahtar bu telefondan silinir. Tekrar girmek için yeniden yapıştırman gerekir.", "Çıkış yap", () => cik()) }, "Çıkış yap"));
}

// ---- Tek haber ----
function metinCiz(b, baslik) {
  const k = el("article", { className: "metin" }, el("h2", {}, baslik), b.ozet && el("p", { className: "ozet" }, b.ozet));
  for (const p of (b.metin || "").split(/\n\s*\n/)) if (p.trim()) k.append(/^\s*#/.test(p) ? el("h3", {}, p.replace(/^[\s#]+/, "")) : el("p", {}, p.trim()));
  return k;
}
function baglantili(m) {
  return m.split(/(https?:\/\/[^\s)]+)/).map((p, i) => {
    if (i % 2 === 0) return p;
    const ad = p.includes("instagram.com") ? "Instagram'da aç" : p.includes("manisaidealhaber.com") ? "Sitede aç" : p.includes("pixabay.com") ? "fotoğrafın kaynağı" : new URL(p).hostname.replace(/^www\./, "");
    return el("a", { href: p, target: "_blank", rel: "noopener noreferrer" }, ad);
  });
}
async function haberAc(no) {
  acik = no;
  const s = ekran("Haber"), h = haberler.find(x => x.no === no);
  h ? haberCiz(h) : ana.append(bekleme("Haber yükleniyor"));
  izle(no, s);
}
async function izle(no, s) {
  try { const eski = haberler.find(x => x.no === no), h = await biriniAl(no); if (s !== sira) return;
    if (!eski || eski.son !== h.son || eski.durum !== h.durum || !ana.querySelector(".metin")) haberCiz(h);
    if (h.durum === "surer") zaman = setTimeout(() => izle(no, s), 4000);
  } catch (e) {
    if (s !== sira) return;
    if (e.kod === 401) return cik(e.message);
    if (e.kod === 0 || e.kod === 403) zaman = setTimeout(() => izle(no, s), 15000);
    if (!ana.querySelector(".kotu")) ana.prepend(kotu(e.message));
  }
}
function haberCiz(h) {
  const k = h.kayit || {}, d = [];
  const p = [];
  if (h.durum === "surer") p.push(bekleme(h.kayit ? "İşlem sürüyor, genelde yarım dakikada biter." : h.bilgi.hazirla ? "Haber yazılıyor, sonra görseli hazırlanacak. Genelde 1-2 dakika sürer. Bu sayfadan çıkabilirsin." : "Site kaydı ve Instagram görseli hazırlanıyor, genelde yarım dakika sürer."));
  else if (h.mesaj) p.push(el("div", { className: "mesaj" + (h.hata ? " kotu" : "") }, ...baglantili(h.mesaj)));
  if (h.kayit && !k.silindi) { const i = el("img", { className: "onizleme", alt: "Instagram görseli önizlemesi" }); p.push(i); onizleme(i, h); }
  if (h.durum === "bekliyor") {
    d.push(el("button", { className: "ana", onclick: () => yayinSor(h) }, "Yayınla"),
      el("div", { className: "ikili" },
        el("button", { className: "ikinci", onclick: () => sor("Yalnızca sitede yayınlansın mı?", "Instagram taslağı bekler, sonra paylaşabilirsin.", "Sitede yayınla", () => komut(h, "site")) }, "Sadece site"),
        el("button", { className: "ikinci", onclick: () => sor("Yalnızca Instagram'da paylaşılsın mı?", "Post hemen paylaşılır. Haber sitede yayına girmez.", "Instagram'da paylaş", () => komut(h, "instagram")) }, "Sadece Instagram")),
      el("div", { className: "ikili" },
        el("button", { className: "ikinci", onclick: () => git("foto/" + h.no) }, "Fotoğraf seç"),
        el("button", { className: "ikinci", onclick: () => git("duzelt/" + h.no) }, "Düzelt")),
      el("button", { className: "tehlike", onclick: () => sor("Haber silinsin mi?", "Siteden ve Instagram taslaklarından kalıcı olarak silinir.", "Sil", () => komut(h, "sil")) }, "Sil"));
  } else if (h.durum === "yarim") {
    d.push(k.siteyayin
      ? el("button", { className: "ana", onclick: () => sor("Instagram'da paylaşılsın mı?", "Post hemen paylaşılır.", "Instagram'da paylaş", () => komut(h, "instagram")) }, "Instagram'da paylaş")
      : el("button", { className: "ana", onclick: () => sor("Sitede yayınlansın mı?", "Haber hemen yayına girer.", "Sitede yayınla", () => komut(h, "site")) }, "Sitede yayınla"));
  } else if (h.durum === "hata") d.push(el("button", { className: h.bilgi.hazirla ? "ana" : "ikinci", onclick: () => komut(h, "yeniden") }, "Yeniden dene"), !h.bilgi.hazirla && el("button", { className: "ana", onclick: () => form({ ...h.bilgi, baslik: h.baslik }) }, "Düzeltip yeniden gönder"),
    el("button", { className: "tehlike", onclick: () => komut(h, "vazgeç") }, "Listeden kaldır"));
  ana.replaceChildren(...p, el("div", { className: "dugmeler" }, ...d.filter(Boolean)), metinCiz(h.bilgi, h.baslik));
}
// ---- Arsivden fotograf secme ----
async function fotoAc(no) {
  acik = null;
  const s = ekran("Fotoğraf seç"), h = haberler.find(x => x.no === no) || await biriniAl(no).catch(() => null);
  if (s !== sira) return;
  if (!h || h.durum !== "bekliyor") return git("haber/" + no, true);
  const ara = el("input", { id: "fara", placeholder: "Örnek: hastane, zeytin", maxLength: 80, enterKeyHint: "search" }), izgara = el("div"), d = el("button", { className: "ikinci dar", onclick: bul }, "Ara");
  ara.addEventListener("keydown", e => e.key === "Enter" && bul());
  ana.append(el("label", { htmlFor: "fara" }, "Arşivde ara"), el("div", { className: "arama" }, ara, d), izgara,
    el("div", { className: "dugmeler" }, el("button", { className: "ikinci", onclick: () => git("duzelt/" + no) }, "Kendi fotoğrafımı ekle")));
  await ciz();
  async function ciz() {
    izgara.replaceChildren(bekleme("Fotoğraflar yükleniyor"));
    try {
      const y = await istek(`/contents/gorsel/${no}-foto.json`, { ham: "json" });
      if (s !== sira) return;
      ara.value = y.ara;
      izgara.replaceChildren(el("p", { className: "not" }, "Birine dokun, görsel onunla yeniden hazırlanır."), el("div", { className: "izgara" }, ...y.liste.map((f, i) => el("button", {
        "aria-label": `${i + 1}. fotoğraf, ${f.kisi}`, onclick: () => { addEventListener("hashchange", () => komut(h, "foto seç\n" + f.id), { once: true }); git("haber/" + no); },
      }, el("img", { alt: "", src: URL.createObjectURL(new Blob([Uint8Array.from(atob(f.resim), c => c.charCodeAt(0))], { type: "image/jpeg" })) })))));
    } catch (e) { if (s === sira) izgara.replaceChildren(e.kod === 404 ? el("p", { className: "not" }, "Konuyu bir iki kelimeyle yaz, arşivden fotoğraflar gelsin.") : kotu(e.message)); }
  }
  async function bul() {
    const k = ara.value.replace(/\s+/g, " ").trim();
    if (!k || d.disabled) return ara.focus();
    d.disabled = true; ara.blur(); izgara.replaceChildren(bekleme("Aranıyor, yaklaşık yarım dakika sürer."));
    try {
      await istek(`/issues/${no}/comments`, { yontem: "POST", veri: { body: "foto ara\n" + k } });
      for (let i = 0; i < 45; i++) {
        await new Promise(r => setTimeout(r, 4000));
        if (s !== sira) return;
        const y = await biriniAl(no).catch(() => null);
        if (s !== sira) return;
        if (y && y.durum !== "surer") { if (y.hata) izgara.replaceChildren(kotu(y.mesaj)); else await ciz(); ara.value = k; d.disabled = false; return; }
      }
      throw new Hata("Arama uzun sürdü. Birazdan yeniden dene.");
    } catch (e) { if (s === sira) { izgara.replaceChildren(kotu(e.message)); d.disabled = false; } }
  }
}
function yayinSor(h) {
  const m = el("input", { type: "checkbox" }), insta = h.kayit.buffer || h.kayit.eski;
  sor("Haber yayınlansın mı?", insta ? "Sitede yayına girer ve Instagram'da hemen paylaşılır." : "Sitede yayına girer. Instagram taslağı olmadığı için orada paylaşılmaz.",
    "Yayınla", () => komut(h, m.checked ? "yayınla manşet" : "yayınla"), el("label", { className: "kutu" }, m, "Sitede manşete de koy"));
}
async function komut(h, metin) {
  h.surer = true; h.durum = "surer"; haberCiz(h);
  const s = ++sira; clearTimeout(zaman);
  try { await istek(`/issues/${h.no}/comments`, { yontem: "POST", veri: { body: metin } }); zaman = setTimeout(() => izle(h.no, s), 5000); }
  catch (e) { await biriniAl(h.no).then(haberCiz, () => {}); ana.prepend(kotu("Komut gönderilemedi. " + e.message)); }
}

// ---- Yeni haber ve duzeltme ----
let fotoVeri = null;
async function fotoKucult(dosya) {
  const b = await createImageBitmap(dosya, { imageOrientation: "from-image" });
  const o = Math.min(1, Math.max(1280 / b.width, 760 / b.height)), c = document.createElement("canvas");
  c.width = Math.round(b.width * o); c.height = Math.round(b.height * o);
  const x = c.getContext("2d"); x.imageSmoothingQuality = "high"; x.drawImage(b, 0, 0, c.width, c.height);
  return c.toDataURL("image/jpeg", 0.82).split(",")[1];
}
// Fotograf, projeye yazma izni gerekmesin diye yorum parcalari halinde gonderilir; program okuyunca siler.
async function fotoGonder(veri) {
  const kutu = haberler.length ? Math.min(...haberler.map(h => h.no)) : (await istek("/issues?state=all&per_page=1&direction=asc"))[0]?.number;
  if (!kutu) throw new Hata("İlk haberi fotoğrafsız gönder, sonraki haberlerde fotoğraf ekleyebilirsin.");
  const ids = [];
  for (let i = 0; i < veri.length; i += 60000) ids.push((await istek(`/issues/${kutu}/comments`, { yontem: "POST", veri: { body: "foto-parca\n" + veri.slice(i, i + 60000) } })).id);
  return "parca:" + ids.join(",");
}
function form(b = {}, no) {
  ekran(no ? "Haberi düzelt" : "Yeni haber"); acik = null; fotoVeri = null;
  const alan = (id, ad, e, not) => { e.id = id; return el("div", {}, el("label", { htmlFor: id }, ad), e, not && el("p", { className: "not" }, not)); };
  const baslik = el("input", { value: b.baslik || "", maxLength: 120 }), ozet = el("textarea", { value: b.ozet || "", className: "kisa" }),
    metin = el("textarea", { value: b.metin || "" }), etiket = el("input", { value: b.etiketler || "" }), sehir = el("input", { value: b.sehir ?? (b.baslik ? "" : "Manisa") }),
    ara = el("input", { value: no ? "" : b.fotoara || "", placeholder: "Örnek: glass balcony" }), dosya = el("input", { type: "file", accept: "image/*" }),
    kategori = el("select", {}, ...KATEGORI.map(k => el("option", { value: k, selected: sade(k) === sade(b.kategori || "Gündem") }, k))),
    goster = el("div"), uyari = el("div"), d = el("button", { className: "ana", onclick: gonder }, no ? "Değişikliği kaydet" : "Hazırla");
  dosya.addEventListener("change", async () => {
    goster.replaceChildren(); fotoVeri = null;
    if (!dosya.files[0]) return;
    try { fotoVeri = await fotoKucult(dosya.files[0]); goster.append(el("img", { className: "secilen", alt: "Seçtiğin fotoğraf", src: URL.createObjectURL(dosya.files[0]) })); }
    catch { goster.append(kotu("Bu fotoğraf açılamadı. JPEG veya PNG dene.")); }
  });
  async function gonder() {
    uyari.replaceChildren();
    const tek = e => e.value.replace(/\s+/g, " ").trim();
    if (!tek(baslik) || !metin.value.trim()) { uyari.append(kotu("Başlık ve metin boş olamaz.")); return uyari.scrollIntoView({ block: "center" }); }
    d.disabled = true; d.textContent = fotoVeri ? "Fotoğraf gönderiliyor" : "Gönderiliyor";
    try {
      const foto = fotoVeri && await fotoGonder(fotoVeri);
      const govde = [no && `Başlık: ${tek(baslik)}`, `Kategori: ${kategori.value}`, `Özet: ${tek(ozet)}`, `Etiketler: ${tek(etiket)}`, tek(sehir) && `Şehir: ${tek(sehir)}`,
        foto ? `Foto: ${foto}` : tek(ara) && `Foto ara: ${tek(ara)}`, "---", metin.value.replace(/\n---(?=\n)/g, "\n").trim()].filter(Boolean).join("\n");
      if (no) await istek(`/issues/${no}/comments`, { yontem: "POST", veri: { body: "düzelt\n" + govde } });
      const i = no || (await istek("/issues", { yontem: "POST", veri: { title: tek(baslik), body: govde } })).number;
      haberler = haberler.filter(h => h.no !== i); secili = null; git("haber/" + i, true);
    } catch (e) { uyari.replaceChildren(kotu("Gönderilemedi. " + e.message)); d.disabled = false; d.textContent = "Yeniden dene"; }
  }
  ana.append(alan("f1", "Başlık", baslik, "60 karakteri geçmezse Instagram görselinde rahat okunur."), alan("f2", "Özet", ozet, "Instagram görselinde de çıkar. 160 karakteri geçme."),
    alan("f3", "Kategori", kategori), alan("f4", "Haber metni", metin, "Ara başlık için satırın başına ## koy."),
    alan("f5", no ? "Fotoğrafı değiştir" : "Fotoğraf", dosya, no ? "Seçmezsen eski fotoğraf kalır." : "Kişi, ziyaret ve maç haberlerinde kendi fotoğrafını ekle."), goster,
    alan("f6", "Fotoğrafı arşivden bul", ara, "Kendi fotoğrafın yoksa 2-3 İngilizce kelime yaz."), alan("f7", "Etiketler", etiket, "Virgülle ayır."), alan("f8", "Şehir", sehir, "Ülke geneli haberde boş bırak."),
    uyari, el("div", { className: "dugmeler" }, d), el("p", { className: "not" }, "Hiçbir şey yayınlanmaz. Önce önizlemeyi görür, sonra onaylarsın."));
}

// ---- Onay penceresi ----
function sor(baslik, metin, dugme, islem, ek) {
  const onceki = document.activeElement;
  const kapat = () => { $("perde").hidden = true; removeEventListener("keydown", esc); onceki?.focus?.(); };
  const esc = e => e.key === "Escape" && kapat();
  const vazgec = el("button", { className: "ikinci", onclick: kapat }, "Vazgeç");
  $("sor").setAttribute("aria-label", baslik);
  $("sor").replaceChildren(el("h2", {}, baslik), el("p", {}, metin), ek || "",
    el("div", { className: "dugmeler" }, el("button", { className: "ana", onclick: () => { kapat(); islem(); } }, dugme), vazgec));
  $("perde").onclick = e => { if (e.target === $("perde")) kapat(); };
  addEventListener("keydown", esc); $("perde").hidden = false; vazgec.focus();
}

function cik(mesaj) { anahtar = ""; haberler = []; depo.yaz("anahtar", ""); giris(mesaj); }
function git(yol, degistir) { degistir ? location.replace("#" + yol) : location.hash = yol; }

// #yeni?title=...&body=... : Claude'un hazirladigi haber. # sonrasi sunucuya gitmez.
function yolla() {
  $("perde").hidden = true;
  if (!anahtar) return giris();
  const [yol, sorgu] = location.hash.slice(1).split("?"), [ad, no] = yol.split("/");
  if (ad === "tarama") return taramaAc();
  if (ad === "oneri") return oneriAc();
  if (ad === "haber" && +no) return haberAc(+no);
  if (ad === "foto" && +no) return fotoAc(+no);
  if (ad === "yeni") { const p = new URLSearchParams(sorgu || ""); return form(p.get("body") ? { ...coz(p.get("body")), baslik: p.get("title") || "" } : {}); }
  if (ad === "duzelt" && +no) { const h = haberler.find(x => x.no === +no); return h ? form({ ...h.bilgi, baslik: h.baslik }, h.no) : git("haber/" + no, true); }
  liste();
}
$("yeni").onclick = () => git("yeni");
$("geri").onclick = () => git(/^#(foto|duzelt)\//.test(location.hash) ? "haber/" + location.hash.split("/")[1] : location.hash === "#oneri" ? "tarama" : location.hash === "#yeni" && secili ? "oneri" : "");
addEventListener("hashchange", yolla);
document.addEventListener("visibilitychange", () => { if (!document.hidden && anahtar && !location.hash.slice(1)) liste(true); });
anahtar = depo.al("anahtar");
yolla();
