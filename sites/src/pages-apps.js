
// Dedicated app download page (2026-12-13, Liam): one place for every
// client. Versions/URLs are read live from each app's own version.json
// (server-side, 10-min cache, stale fallback) so the page can never
// drift from what auto-update serves. Platforms without a build yet
// (macOS/Linux/iOS) are honest "coming soon" cards — no fake links.
import { page, esc, rv } from './chrome.js';
import { readFileSync } from 'node:fs'; /* loopcont24 */
import { join, dirname } from 'node:path'; /* loopcont24 */
import { fileURLToPath } from 'node:url'; /* loopcont24 */

const STR = {
 zh:{t:'下载应用',lede:'全部客户端都在这里，版本与应用内检查更新一致。',dl:'下载',copy:'复制链接',copyLite:'复制轻量版链接',copied:'已复制',copyFailed:'复制失败',noVer:'暂时拿不到版本',retry:'重试',soon:'即将推出',soonD:'做好了会出现在这里。',scan:'扫码打开本页',android:'Android',desktop:'桌面',more:'更多平台',ver:'版本',lite:'轻量版',gecko:'Gecko 内核版',web:'网页版',note:'Android 包为 arm64，覆盖安装保留数据；Windows 解压后运行，登录状态保留。' /* loopcont24: zh/en note was missing the arm64/login facts other languages carry */},
 en:{t:'Download apps',lede:'Every client in one place, versions matching in-app update checks.',dl:'Download',copy:'Copy link',copyLite:'Copy Lite link',copied:'Copied',copyFailed:'Copy failed',noVer:'Version unavailable for now',retry:'Retry',soon:'Coming soon',soonD:'It will appear here when ready.',scan:'Scan to open this page',android:'Android',desktop:'Desktop',more:'More platforms',ver:'Version',lite:'Lite',gecko:'Gecko engine',web:'Web',note:'Android is arm64; installing over keeps your data. Windows: unzip and run; your login is kept.'},
 tw:{t:'下載應用',lede:'全部用戶端都在這裡。版本與下載地址即時讀取各應用的更新檔案，與應用內檢查更新一致。',dl:'下載',copy:'複製連結',copied:'已複製',copyFailed:'複製失敗',copyLite:'複製輕量版連結',noVer:'暫時拿不到版本',retry:'重試',soon:'即將推出',soonD:'還沒有可下載的安裝包，做好了會出現在這裡。',scan:'掃碼打開本頁',android:'Android',desktop:'桌面',more:'更多平台',ver:'版本',lite:'輕量版',gecko:'Gecko 內核版',web:'網頁版',note:'Android 包為 arm64，覆蓋安裝保留資料。Windows 包解壓後運行，登入狀態保留。'},
 ja:{t:'アプリをダウンロード',lede:'すべてのクライアントをここに。バージョンとリンクは各アプリの更新ファイルからリアルタイムに読み取ります。',dl:'ダウンロード',copy:'リンクをコピー',copied:'コピーしました',copyFailed:'コピーに失敗',copyLite:'軽量版リンクをコピー',noVer:'バージョンを取得できません',retry:'再試行',soon:'近日公開',soonD:'まだインストール可能なビルドはありません。準備できたらここに表示されます。',scan:'スキャンしてこのページを開く',android:'Android',desktop:'デスクトップ',more:'その他のプラットフォーム',ver:'バージョン',lite:'軽量版',gecko:'Gecko エンジン版',web:'ウェブ版',note:'Android は arm64。上書きインストールでデータは保持されます。Windows は解凍して実行、ログインは保持されます。'},
 ko:{t:'앱 다운로드',lede:'모든 클라이언트를 한곳에. 버전과 링크는 각 앱 업데이트 파일에서 실시간으로 읽습니다.',dl:'다운로드',copy:'링크 복사',copied:'복사됨',copyFailed:'복사 실패',copyLite:'라이트 링크 복사',noVer:'버전을 가져올 수 없음',retry:'다시 시도',soon:'출시 예정',soonD:'아직 설치 가능한 빌드가 없습니다. 준비되면 여기에 표시됩니다.',scan:'스캔하여 이 페이지 열기',android:'Android',desktop:'데스크톱',more:'기타 플랫폼',ver:'버전',lite:'라이트',gecko:'Gecko 엔진',web:'웹',note:'Android는 arm64이며 덮어쓰기 설치 시 데이터가 유지됩니다. Windows는 압축 해제 후 실행, 로그인이 유지됩니다.'},
 es:{t:'Descargar aplicaciones',lede:'Todos los clientes en un solo lugar. Las versiones y enlaces se leen en vivo del archivo de actualización de cada app.',dl:'Descargar',copy:'Copiar enlace',copied:'Copiado',copyFailed:'Error al copiar',copyLite:'Copiar enlace Lite',noVer:'Versión no disponible',retry:'Reintentar',soon:'Próximamente',soonD:'Aún no hay una versión instalable. Aparecerá aquí cuando esté lista.',scan:'Escanea para abrir esta página',android:'Android',desktop:'Escritorio',more:'Más plataformas',ver:'Versión',lite:'Ligera',gecko:'Motor Gecko',web:'Web',note:'Android es arm64; instalar encima conserva tus datos. Windows: descomprime y ejecuta; la sesión se conserva.'},
 fr:{t:'Télécharger les applications',lede:'Tous les clients au même endroit. Versions et liens lus en direct depuis le fichier de mise à jour de chaque app.',dl:'Télécharger',copy:'Copier le lien',copied:'Copié',copyFailed:'Échec de la copie',copyLite:'Copier le lien Lite',noVer:'Version indisponible',retry:'Réessayer',soon:'Bientôt',soonD:'Pas encore de version installable. Elle apparaîtra ici quand elle sera prête.',scan:'Scannez pour ouvrir cette page',android:'Android',desktop:'Bureau',more:'Autres plateformes',ver:'Version',lite:'Légère',gecko:'Moteur Gecko',web:'Web',note:'Android est arm64 ; réinstaller conserve vos données. Windows : décompressez et lancez ; la session est conservée.'},
 de:{t:'Apps herunterladen',lede:'Alle Clients an einem Ort. Versionen und Links werden live aus der Update-Datei jeder App gelesen.',dl:'Herunterladen',copy:'Link kopieren',copied:'Kopiert',copyFailed:'Kopieren fehlgeschlagen',copyLite:'Lite-Link kopieren',noVer:'Version nicht verfügbar',retry:'Erneut versuchen',soon:'Demnächst',soonD:'Noch kein installierbarer Build. Er erscheint hier, wenn er bereit ist.',scan:'Scannen, um diese Seite zu öffnen',android:'Android',desktop:'Desktop',more:'Weitere Plattformen',ver:'Version',lite:'Lite',gecko:'Gecko-Engine',web:'Web',note:'Android ist arm64; Darüberinstallieren behält Ihre Daten. Windows: entpacken und starten; Anmeldung bleibt erhalten.'},
 ru:{t:'Скачать приложения',lede:'Все клиенты в одном месте. Версии и ссылки читаются вживую из файла обновлений каждого приложения.',dl:'Скачать',copy:'Копировать ссылку',copied:'Скопировано',copyFailed:'Не удалось скопировать',copyLite:'Копировать ссылку Lite',noVer:'Версия недоступна',retry:'Повторить',soon:'Скоро',soonD:'Устанавливаемой сборки пока нет. Она появится здесь, когда будет готова.',scan:'Отсканируйте, чтобы открыть страницу',android:'Android',desktop:'Компьютер',more:'Другие платформы',ver:'Версия',lite:'Лёгкая',gecko:'Движок Gecko',web:'Веб',note:'Android — arm64; установка поверх сохраняет данные. Windows: распакуйте и запустите; вход сохраняется.'},
 pt:{t:'Baixar aplicativos',lede:'Todos os clientes num só lugar. Versões e links são lidos ao vivo do arquivo de atualização de cada app.',dl:'Baixar',copy:'Copiar link',copied:'Copiado',copyFailed:'Falha ao copiar',copyLite:'Copiar link Lite',noVer:'Versão indisponível',retry:'Tentar novamente',soon:'Em breve',soonD:'Ainda não há uma versão instalável. Aparecerá aqui quando estiver pronta.',scan:'Digitalize para abrir esta página',android:'Android',desktop:'Desktop',more:'Mais plataformas',ver:'Versão',lite:'Leve',gecko:'Motor Gecko',web:'Web',note:'Android é arm64; instalar por cima mantém os dados. Windows: descompacte e execute; a sessão é mantida.'},
 it:{t:'Scarica le app',lede:'Tutti i client in un unico posto. Versioni e link sono letti in tempo reale dal file di aggiornamento di ogni app.',dl:'Scarica',copy:'Copia link',copied:'Copiato',copyFailed:'Copia non riuscita',copyLite:'Copia link Lite',noVer:'Versione non disponibile',retry:'Riprova',soon:'Prossimamente',soonD:'Nessuna build installabile per ora. Apparirà qui quando sarà pronta.',scan:'Scansiona per aprire questa pagina',android:'Android',desktop:'Desktop',more:'Altre piattaforme',ver:'Versione',lite:'Leggera',gecko:'Motore Gecko',web:'Web',note:'Android è arm64; installare sopra conserva i dati. Windows: decomprimi e avvia; l’accesso resta.'},
 ar:{t:'تنزيل التطبيقات',lede:'كل العملاء في مكان واحد. تُقرأ الإصدارات والروابط مباشرة من ملف تحديث كل تطبيق.',dl:'تنزيل',copy:'نسخ الرابط',copied:'تم النسخ',copyFailed:'فشل النسخ',copyLite:'نسخ رابط Lite',noVer:'الإصدار غير متاح',retry:'إعادة المحاولة',soon:'قريبًا',soonD:'لا توجد نسخة قابلة للتثبيت بعد. ستظهر هنا عند جاهزيتها.',scan:'امسح لفتح هذه الصفحة',android:'Android',desktop:'سطح المكتب',more:'منصات أخرى',ver:'الإصدار',lite:'خفيفة',gecko:'محرك Gecko',web:'الويب',note:'Android بمعمارية arm64؛ التثبيت فوق الحالي يحفظ بياناتك. Windows: فك الضغط وشغّل؛ يبقى تسجيل الدخول.'},
 hi:{t:'ऐप डाउनलोड करें',lede:'सभी क्लाइंट एक ही जगह। संस्करण और लिंक हर ऐप की अपडेट फ़ाइल से लाइव पढ़े जाते हैं।',dl:'डाउनलोड',copy:'लिंक कॉपी करें',copied:'कॉपी हो गया',copyFailed:'कॉपी विफल',copyLite:'Lite लिंक कॉपी करें',noVer:'संस्करण उपलब्ध नहीं',retry:'फिर कोशिश करें',soon:'जल्द आ रहा है',soonD:'अभी कोई इंस्टॉल करने योग्य बिल्ड नहीं है। तैयार होने पर यहाँ दिखेगा।',scan:'यह पेज खोलने के लिए स्कैन करें',android:'Android',desktop:'डेस्कटॉप',more:'अन्य प्लेटफ़ॉर्म',ver:'संस्करण',lite:'लाइट',gecko:'Gecko इंजन',web:'वेब',note:'Android arm64 है; ऊपर इंस्टॉल करने से डेटा बना रहता है। Windows: अनज़िप करके चलाएँ; लॉगिन बना रहता है।'},
 id:{t:'Unduh aplikasi',lede:'Semua klien di satu tempat. Versi dan tautan dibaca langsung dari berkas pembaruan tiap aplikasi.',dl:'Unduh',copy:'Salin tautan',copied:'Tersalin',copyFailed:'Gagal menyalin',copyLite:'Salin tautan Lite',noVer:'Versi tidak tersedia',retry:'Coba lagi',soon:'Segera hadir',soonD:'Belum ada build yang bisa dipasang. Akan muncul di sini saat siap.',scan:'Pindai untuk membuka halaman ini',android:'Android',desktop:'Desktop',more:'Platform lain',ver:'Versi',lite:'Ringan',gecko:'Mesin Gecko',web:'Web',note:'Android arm64; memasang di atasnya mempertahankan data. Windows: ekstrak lalu jalankan; login tetap.'},
 vi:{t:'Tải ứng dụng',lede:'Mọi ứng dụng tại một nơi. Phiên bản và liên kết được đọc trực tiếp từ tệp cập nhật của từng ứng dụng.',dl:'Tải xuống',copy:'Sao chép liên kết',copied:'Đã sao chép',copyFailed:'Sao chép thất bại',copyLite:'Sao chép liên kết Lite',noVer:'Chưa lấy được phiên bản',retry:'Thử lại',soon:'Sắp ra mắt',soonD:'Chưa có bản cài đặt. Sẽ xuất hiện tại đây khi sẵn sàng.',scan:'Quét để mở trang này',android:'Android',desktop:'Máy tính',more:'Nền tảng khác',ver:'Phiên bản',lite:'Nhẹ',gecko:'Nhân Gecko',web:'Web',note:'Android là arm64; cài đè vẫn giữ dữ liệu. Windows: giải nén rồi chạy; đăng nhập được giữ.'},
};
const DESC = {
 zh:{mlf:'Bot Work 官方应用：对话、空间、内置代理与浏览器。',life:'双内核浏览器，内置代理与订阅导入。',cloud:'虚拟空间，应用与 GMS 装进空间里运行。',egame:'格斗动作游戏启动器。',win:'Bot Work 桌面版，空间与下载管理都在里面。'},
 en:{mlf:'The Bot Work app: chat, space, built-in proxy and browser.',life:'Dual-engine browser with built-in proxy and subscription import.',cloud:'Virtual space: run apps and GMS inside the space.',egame:'Fighting and action game launcher.',win:'Bot Work for desktop, with space and download manager.'},
 tw:{mlf:'Bot Work 官方應用：對話、空間、內置代理與瀏覽器。',life:'雙核心瀏覽器，內置代理與訂閱匯入。',cloud:'虛擬空間，應用與 GMS 裝進空間裡運行。',egame:'格鬥動作遊戲啟動器。',win:'Bot Work 桌面版，空間與下載管理都在裡面。'},
 ja:{mlf:'Bot Work 公式アプリ：チャット、スペース、内蔵プロキシとブラウザ。',life:'デュアルエンジンブラウザ、内蔵プロキシと購読インポート。',cloud:'仮想スペース：アプリと GMS をスペース内で実行。',egame:'格闘アクションゲームのランチャー。',win:'Bot Work デスクトップ版、スペースとダウンロード管理付き。'},
 ko:{mlf:'Bot Work 공식 앱: 채팅, 공간, 내장 프록시와 브라우저.',life:'듀얼 엔진 브라우저, 내장 프록시와 구독 가져오기.',cloud:'가상 공간: 앱과 GMS를 공간 안에서 실행.',egame:'격투 액션 게임 런처.',win:'Bot Work 데스크톱, 공간과 다운로드 관리자 포함.'},
 es:{mlf:'La app de Bot Work: chat, espacio, proxy y navegador integrados.',life:'Navegador de doble motor con proxy integrado e importación de suscripciones.',cloud:'Espacio virtual: ejecuta apps y GMS dentro del espacio.',egame:'Lanzador de juegos de lucha y acción.',win:'Bot Work para escritorio, con espacio y gestor de descargas.'},
 fr:{mlf:'L’app Bot Work : discussion, espace, proxy et navigateur intégrés.',life:'Navigateur double moteur avec proxy intégré et import d’abonnements.',cloud:'Espace virtuel : exécutez apps et GMS dans l’espace.',egame:'Lanceur de jeux de combat et d’action.',win:'Bot Work pour bureau, avec espace et gestionnaire de téléchargements.'},
 de:{mlf:'Die Bot-Work-App: Chat, Space, integrierter Proxy und Browser.',life:'Browser mit zwei Engines, integriertem Proxy und Abo-Import.',cloud:'Virtueller Space: Apps und GMS im Space ausführen.',egame:'Launcher für Kampf- und Actionspiele.',win:'Bot Work für den Desktop, mit Space und Download-Manager.'},
 ru:{mlf:'Приложение Bot Work: чат, пространство, встроенный прокси и браузер.',life:'Браузер с двумя движками, встроенным прокси и импортом подписок.',cloud:'Виртуальное пространство: приложения и GMS внутри пространства.',egame:'Лаунчер файтингов и экшен-игр.',win:'Bot Work для компьютера, с пространством и менеджером загрузок.'},
 pt:{mlf:'O app Bot Work: chat, espaço, proxy e navegador integrados.',life:'Navegador de motor duplo com proxy integrado e importação de assinaturas.',cloud:'Espaço virtual: execute apps e GMS dentro do espaço.',egame:'Inicializador de jogos de luta e ação.',win:'Bot Work para desktop, com espaço e gerenciador de downloads.'},
 it:{mlf:'L’app Bot Work: chat, spazio, proxy e browser integrati.',life:'Browser a doppio motore con proxy integrato e importazione abbonamenti.',cloud:'Spazio virtuale: esegui app e GMS nello spazio.',egame:'Launcher di giochi di combattimento e azione.',win:'Bot Work per desktop, con spazio e gestione download.'},
 ar:{mlf:'تطبيق Bot Work: محادثة ومساحة وبروكسي ومتصفح مدمج.',life:'متصفح بمحركين مع بروكسي مدمج واستيراد اشتراكات.',cloud:'مساحة افتراضية: شغّل التطبيقات وGMS داخل المساحة.',egame:'مشغّل ألعاب القتال والحركة.',win:'Bot Work لسطح المكتب، مع المساحة ومدير التنزيلات.'},
 hi:{mlf:'Bot Work ऐप: चैट, स्पेस, बिल्ट-इन प्रॉक्सी और ब्राउज़र।',life:'डुअल-इंजन ब्राउज़र, बिल्ट-इन प्रॉक्सी और सब्सक्रिप्शन आयात।',cloud:'वर्चुअल स्पेस: ऐप और GMS स्पेस के अंदर चलाएँ।',egame:'फाइटिंग और एक्शन गेम लॉन्चर।',win:'डेस्कटॉप के लिए Bot Work, स्पेस और डाउनलोड मैनेजर के साथ।'},
 id:{mlf:'Aplikasi Bot Work: chat, ruang, proxy dan browser bawaan.',life:'Browser mesin ganda dengan proxy bawaan dan impor langganan.',cloud:'Ruang virtual: jalankan aplikasi dan GMS di dalam ruang.',egame:'Peluncur game pertarungan dan aksi.',win:'Bot Work untuk desktop, dengan ruang dan manajer unduhan.'},
 vi:{mlf:'Ứng dụng Bot Work: trò chuyện, không gian, proxy và trình duyệt tích hợp.',life:'Trình duyệt hai nhân với proxy tích hợp và nhập đăng ký.',cloud:'Không gian ảo: chạy ứng dụng và GMS trong không gian.',egame:'Trình khởi chạy game đối kháng và hành động.',win:'Bot Work cho máy tính, với không gian và quản lý tải xuống.'},
};
const SOURCES = [
 { key:'mlf', meta:'arm64 · Android 7.0+', name:'Life', icon:'/app-icons/mlf-ai.png', local:'app-version.json', url:'https://botswork.me/app-version.json', /* loopcont24: own version doc is a local public file */ pick:(j)=>({ver:j.versionName, links:[{url:j.apkUrl}]}) },
 { key:'life', meta:'arm64', name:'Life Explore', icon:'/app-icons/life-browser.png', iconDark:'/app-icons/life-browser-dark.png', url:'https://kr.botswork.me/life-browser/version.json', pick:(j,s)=>({ver:j.versionName, links:[{url:j.apkUrl,label:s.lite},{url:j.geckoApkUrl,label:s.gecko}]}) },
 { key:'cloud', meta:'arm64 · Android 8.0+', name:'云空间 Cloud Space', icon:'/app-icons/cloud-space.png', url:'https://cloud.botswork.me/cloud/version.json', pick:(j)=>({ver:j.versionName, links:[{url:j.apkUrl}]}) },
 { key:'egame', meta:'arm64 · Android 8.0+', name:'egame', icon:'/app-icons/egame.png', url:'https://egame.dev/version.json', pick:(j)=>({ver:j.versionName, links:[{url:j.apkUrl}]}) },
 { key:'win', meta:'x64 · Windows', name:'Bot Work for Windows', icon:'/app-icons/windows.png', local:'desktop-version.json', url:'https://botswork.me/desktop-version.json', /* loopcont24 */ pick:(j)=>({ver:j.version, links:[{url:j.downloadUrl}]}) },
];
let cache = { at:0, data:null };
/* loop136: version docs are upstream JSON — a javascript:/data: apkUrl
   rendered as a download href, a non-string version printed as
   [object Object], and an unbounded r.json() could pin memory. Only
   bounded https links and short string versions ever render. */
const httpsUrl136 = (v) => { const t = typeof v === 'string' ? v.trim() : ''; return t.length <= 2048 && /^https:\/\/[^\s\u0000-\u001f\u007f]+$/i.test(t) ? t : ''; };
const ver136 = (v) => (typeof v === 'string' && v.trim() && v.trim().length <= 40 ? v.trim() : '');
const linksOf136 = (src, j, str) => { try { const g = src.pick(j, str); return { ver: ver136(g && g.ver), links: (Array.isArray(g && g.links) ? g.links : []).map((l) => ({ url: httpsUrl136(l && l.url), label: typeof (l && l.label) === 'string' ? l.label.slice(0, 40) : '' })).filter((l) => l.url) }; } catch { return { ver:'', links:[] }; } };
let versionsInflight = null;
async function loadVersions() {
  if (cache.data && Date.now() - cache.at < (cache.ttl || 600000)) return cache.data; /* loop136: negative-cache TTL */
  /* loopcont1: stale-while-revalidate. The old shape made the first
     visitor after every TTL expiry (and every visitor while all
     upstreams were down past the negative cache) wait out the full
     serial fetch — version docs (6s timeout) THEN package HEADs
     (another 6s) — up to ~12s for a download page. With any stale
     copy on hand the page renders from it immediately and the
     refresh runs single-flight in the background; only a truly
     cold start (no copy at all) waits. */
  if (cache.data && Object.keys(cache.data).length) {
    if (!versionsInflight) {
      versionsInflight = loadVersionsInner().catch(() => cache.data || {});
      versionsInflight.finally(() => { versionsInflight = null; });
    }
    return cache.data;
  }
  /* loopnight17: concurrent cache-miss opens each fetched all five
     version docs + package HEADs; one in-flight run serves all. */
  if (versionsInflight) return versionsInflight;
  versionsInflight = loadVersionsInner();
  try { return await versionsInflight; } finally { versionsInflight = null; }
}
async function loadVersionsInner() {
  const out = {};
  const sizes = {};
  /* loopcont1: per-source pipeline — each source's package-size
     HEADs start as soon as ITS version doc lands instead of after
     the slowest doc of all five; sizes are decorative, so their
     timeout is 2.5s, not the doc's 6s. */
  await Promise.all(SOURCES.map(async (src) => {
    try {
      /* loopcont24: Life/Windows version docs are this server's own
         public files — reading them over the public https hairpin
         (Cloudflare in between) could fail/challenge and leave the
         card at "version unavailable" while the file sat on disk.
         Read local; remote docs stream with a hard byte cap (the
         old r.text() buffered unbounded before the length check). */
      let txt = '';
      if (src.local) {
        txt = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'public', src.local), 'utf8');
      } else {
        const r = await fetch(src.url, { signal: AbortSignal.timeout(6000) });
        if (r.ok && r.body) {
          const reader = r.body.getReader();
          const dec = new TextDecoder();
          let total24 = 0;
          for (;;) {
            const { done, value } = await reader.read();
            if (done) break;
            total24 += value.length;
            if (total24 > 262144) { txt = ''; try { await reader.cancel(); } catch { /* capped */ } break; }
            txt += dec.decode(value, { stream: true });
          }
          if (txt) txt += dec.decode();
        }
      }
      if (txt && txt.length <= 262144) { const j = JSON.parse(txt); if (j && typeof j === 'object') out[src.key] = j; } /* loop136: bounded doc */
    } catch { /* stale/absent handled below */ }
    // Live package sizes (HEAD content-length); omitted when unknown,
    // never a hardcoded number that can go stale.
    const j = out[src.key] || (cache.data || {})[src.key];
    if (!j) return;
    try {
      const links = linksOf136(src, j, STR.en).links;
      sizes[src.key] = await Promise.all(links.map(async (l) => {
        try {
          const r = await fetch(l.url, { method: 'HEAD', signal: AbortSignal.timeout(2500) });
          const n = Number(r.headers.get('content-length') || 0);
          return r.ok && n >= 100000 ? n : 0; // reject 404/redirect bodies
        } catch { return 0; }
      }));
    } catch { /* size line just omits */ }
  }));
  if (Object.keys(out).length) {
    /* loop136: a failed HEAD zeroed a previously known size, so the
       size line flapped off on partial upstream failure. Keep the
       last known size per link slot when the new probe reads 0. */
    const prevSizes = (cache.data || {}).__sizes || {};
    for (const k of Object.keys(sizes)) sizes[k] = sizes[k].map((n, i) => n || (prevSizes[k] || [])[i] || 0);
    cache = { at: Date.now(), ttl: 600000, data: { ...(cache.data || {}), ...out, __sizes: { ...prevSizes, ...sizes } } };
  } else {
    /* loop136: all upstreams down — every page hit re-ran five 6s
       fetches (stale copy or not). Negative-cache 60s, keep stale. */
    cache = { at: Date.now(), ttl: 60000, data: cache.data || {} };
  }
  return cache.data || {};
}
const ICONS = {
 chat:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M21 11.5a8.5 8.5 0 0 1-8.5 8.5c-1.5 0-3-.4-4.2-1.1L3 20l1.1-5.3A8.5 8.5 0 1 1 21 11.5z"/></svg>',
 globe:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="12" cy="12" r="8.6"/><path d="M3.4 12h17.2M12 3.4c2.5 2.3 3.8 5.2 3.8 8.6s-1.3 6.3-3.8 8.6c-2.5-2.3-3.8-5.2-3.8-8.6S9.5 5.7 12 3.4z"/></svg>',
 grid:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="3.5" y="3.5" width="7" height="7" rx="2"/><rect x="13.5" y="3.5" width="7" height="7" rx="2"/><rect x="3.5" y="13.5" width="7" height="7" rx="2"/><rect x="13.5" y="13.5" width="7" height="7" rx="2"/></svg>',
 game:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9h12a4 4 0 0 1 4 4.2c0 2-1.6 3.3-3.4 3.3-1 0-1.9-.5-2.6-1.3H7.9c-.7.8-1.5 1.3-2.6 1.3C3.6 16.5 2 15.2 2 13.2A4 4 0 0 1 6 9z"/><path d="M7.5 12v3M6 13.5h3"/><circle cx="16" cy="12.4" r=".6" fill="currentColor"/><circle cx="18.2" cy="14.6" r=".6" fill="currentColor"/></svg>',
 win:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><rect x="3" y="4.5" width="18" height="12" rx="2"/><path d="M9 20.5h6M12 16.5v4"/></svg>',
 apple:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4.5" width="18" height="12" rx="2"/><path d="M2.5 20h19"/></svg>',
 linux:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 17.5 12 4l8 13.5"/><path d="M8.5 13h7"/></svg>',
 phone:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><rect x="7" y="2.8" width="10" height="18.4" rx="2.6"/><path d="M10.8 18.6h2.4"/></svg>',
};
const QR_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 174 174" width="132" height="132" role="img" aria-label="QR"><g transform="scale(6)"><path fill="#fff" d="M0 0h29v29h-29z"/><path class="qrline" stroke="#111" d="M2 2.5h7m1 0h1m1 0h1m3 0h1m3 0h7m-25 1h1m5 0h1m2 0h3m2 0h1m3 0h1m5 0h1m-25 1h1m1 0h3m1 0h1m1 0h1m2 0h3m4 0h1m1 0h3m1 0h1m-25 1h1m1 0h3m1 0h1m2 0h2m2 0h3m2 0h1m1 0h3m1 0h1m-25 1h1m1 0h3m1 0h1m2 0h1m1 0h4m1 0h1m1 0h1m1 0h3m1 0h1m-25 1h1m5 0h1m1 0h1m3 0h1m1 0h1m1 0h1m1 0h1m5 0h1m-25 1h7m1 0h1m1 0h1m1 0h1m1 0h1m1 0h1m1 0h7m-16 1h4m1 0h2m-16 1h1m1 0h1m3 0h2m1 0h1m2 0h1m1 0h1m1 0h1m2 0h1m2 0h1m1 0h1m-24 1h1m1 0h2m2 0h1m2 0h1m1 0h2m1 0h2m1 0h2m1 0h1m1 0h2m-25 1h2m3 0h3m1 0h4m2 0h2m2 0h1m1 0h2m1 0h1m-22 1h3m2 0h1m2 0h1m2 0h2m1 0h2m2 0h1m-21 1h3m1 0h3m1 0h1m1 0h2m2 0h1m2 0h2m4 0h1m-24 1h2m2 0h1m1 0h1m2 0h1m4 0h5m3 0h2m-25 1h7m1 0h2m1 0h5m2 0h1m2 0h2m1 0h1m-23 1h4m2 0h1m5 0h3m2 0h3m-22 1h5m1 0h3m2 0h2m3 0h5m2 0h1m-16 1h1m1 0h1m3 0h1m1 0h1m3 0h1m3 0h1m-25 1h7m1 0h1m1 0h2m1 0h2m1 0h1m1 0h1m1 0h1m3 0h1m-25 1h1m5 0h1m2 0h1m1 0h2m2 0h2m3 0h1m2 0h1m-24 1h1m1 0h3m1 0h1m5 0h1m2 0h6m2 0h1m-24 1h1m1 0h3m1 0h1m2 0h3m2 0h4m2 0h1m1 0h2m-24 1h1m1 0h3m1 0h1m1 0h1m2 0h1m1 0h2m1 0h1m2 0h3m1 0h2m-25 1h1m5 0h1m4 0h1m3 0h2m2 0h2m-21 1h7m1 0h4m4 0h1m4 0h1m2 0h1"/></g></svg>`;
export async function appsPage(ctx) {
  const s = STR[ctx.lang] || STR.en;
  const d = DESC[ctx.lang] || DESC.en;
  const data = await loadVersions();
  /* loop76: was MB-only (small build "0.0 MB", 2GB "2048 MB");
     same ladder/boundary promotion as the client size faces. */
  const fmtSize = (n) => { if (n == null || n === '') return ''; n = Number(n); if (!isFinite(n) || n < 0) return ''; /* loop100: real 0 is '0 B' like every face */ if (n < 1024) return Math.floor(n) + ' B'; const u = ['KB', 'MB', 'GB', 'TB']; let v = n / 1024, i = 0; while (v >= 1023.95 && i < 3) { v /= 1024; i++; } return v.toLocaleString(ctx.lang, { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + ' ' + u[i]; }; /* loop81: decimal point */
  const card = (src, i) => {
    const j = data[src.key];
    const got = j ? linksOf136(src, j, s) : null;
    const links = got ? got.links : [];
    /* loopcont24: a copy button per link (the Gecko link could not
       be copied at all — only the Lite one), and the no-version
       state carries a retry instead of being a dead span. */
    const btns = links.length
      ? links.map((l) => `<a class="bw-dl-btn" href="${esc(l.url)}">${esc(s.dl)}${l.label ? ' · ' + esc(l.label) : ''}</a>`
        + `<button type="button" class="bw-dl-copy" data-copy="${esc(l.url)}" data-copied="${esc(s.copied)}" data-copy-failed="${esc(s.copyFailed||s.copied)}">${esc(l.label ? (l.label === s.lite && s.copyLite ? s.copyLite : s.copy + ' · ' + l.label) : s.copy)}</button>`).join('')
      : `<span class="bw-dl-soon">${esc(s.noVer || s.soon)}</span><a class="bw-dl-copy" href="/apps">${esc(s.retry || s.dl)}</a>`;
    return rv(`<article class="bw-dl-card">
      <span class="bw-dl-ic">${src.iconDark ? `<img class="bw-ic-light" src="${src.icon}" alt="" width="48" height="48" loading="lazy" decoding="async" draggable="false"><img class="bw-ic-dark" src="${src.iconDark}" alt="" width="48" height="48" loading="lazy" decoding="async" draggable="false">` : `<img src="${src.icon}" alt="" width="48" height="48" loading="lazy" decoding="async" draggable="false">`}</span>
      <div class="bw-dl-tx"><h3>${esc(src.name)}</h3><p>${esc(d[src.key])}</p>
      ${got && got.ver ? `<p class="bw-dl-ver">${esc(s.ver)} ${esc(got.ver)}</p>` : ''}
      ${(() => { const sz = (data.__sizes || {})[src.key] || [];
        const parts = links.map((l, k) => sz[k] ? `${l.label ? esc(l.label) + ' ' : ''}≈${fmtSize(sz[k])}` : '').filter(Boolean);
        if (src.key === 'life' && parts.length === 2) parts[0] += ' · Android 7.0+', parts[1] += ' · Android 8.0+';
        const meta = [...parts, src.meta || ''].filter(Boolean).join(' · ');
        return meta ? `<p class="bw-dl-ver">${meta}</p>` : ''; })()}</div>
      <div class="bw-dl-act">${btns}</div>
    </article>`, i);
  };
  const soon = (name, icon, i) => rv(`<article class="bw-dl-card is-soon">
    <span class="bw-dl-ic" aria-hidden="true">${ICONS[icon]}</span>
    <div class="bw-dl-tx"><h3>${esc(name)}</h3><p>${esc(s.soonD)}</p></div>
    <div class="bw-dl-act"><span class="bw-dl-soon">${esc(s.soon)}</span></div>
  </article>`, i);
  const body = `<style>.bw-header .bw-iconbtn{width:48px;height:48px;min-width:48px;min-height:48px}.bw-dl-btn,.bw-dl-copy,.bw-dl-soon{min-height:48px}.bw-dl-ic .bw-ic-dark{display:none}[data-theme="ink"] .bw-ic-dark{display:block}[data-theme="ink"] .bw-ic-light{display:none}</style><div class="narrow bw-dl">
    ${rv(`<h1>${esc(s.t)}</h1><p class="mut">${esc(s.lede)}</p>`, 0)}
    <h2 class="bw-dl-h">${esc(s.android)}</h2>
    ${SOURCES.slice(0, 4).map(card).join('')}
    <h2 class="bw-dl-h">${esc(s.desktop)}</h2>
    ${card(SOURCES[4], 1)}
    <h2 class="bw-dl-h">${esc(s.more)}</h2>
    ${soon('macOS', 'apple', 2)}${soon('Linux', 'linux', 3)}${soon('iOS / iPadOS', 'phone', 4)}
    ${rv(`<div class="bw-dl-qr"><div class="bw-dl-qrbox">${QR_SVG}</div>
      <div><p><strong>${esc(s.scan)}</strong></p><p class="mut small">botswork.me/apps</p>
      <button type="button" class="bw-dl-copy" data-copy="https://botswork.me/apps/" data-copied="${esc(s.copied)}" data-copy-failed="${esc(s.copyFailed||s.copied)}">${esc(s.copy)}</button></div></div>
      <p class="mut small">${esc(s.note)}</p>`, 5)}
  </div>
  <script>(function(){document.querySelectorAll('[data-copy]').forEach(function(b){b.addEventListener('click',function(){var u=b.getAttribute('data-copy');/* loopnight109: failure was silent and a second tap inside the window captured 'Copied' as the label to restore, sticking it forever */function flash(txt){if(!b.dataset.orig)b.dataset.orig=b.textContent;b.textContent=txt;clearTimeout(b._bwCopyT);b._bwCopyT=setTimeout(function(){b.textContent=b.dataset.orig;delete b.dataset.orig;},1200);}/* loop107: one label window; empty target flashes failed instead of a dead silent tap; manual prompt fallback when ui.js is absent; selection restored like ui.js */function done(){flash(b.getAttribute('data-copied')||b.textContent);}function fail(){flash(b.getAttribute('data-copy-failed')||b.textContent);if(!u)return;if(window.BwUi&&BwUi.manualCopy)BwUi.manualCopy(u);else if(window.BwPromptFallback150)BwPromptFallback150({title:b.dataset.orig||'',value:u,multiline:true,readOnly:true,selectAll:true});}/* loopcont16 */if(!u){fail();return;}if(navigator.clipboard&&navigator.clipboard.writeText){navigator.clipboard.writeText(u).then(done).catch(fb);}else{fb();}function fb(){var t=document.createElement('textarea');t.value=u;t.readOnly=true;t.style.cssText='position:fixed;top:0;left:0;opacity:0';var pf=document.activeElement;var ps107=null;try{var gs=window.getSelection();if(gs&&gs.rangeCount)ps107=gs.getRangeAt(0).cloneRange();}catch(e){}document.body.appendChild(t);t.focus({preventScroll:true});t.select();try{t.setSelectionRange(0,t.value.length);}catch(e){}var ok=false;try{ok=document.execCommand('copy');}catch(e){}t.remove();try{if(pf&&pf.isConnected&&pf.focus)pf.focus({preventScroll:true});}catch(e){}try{if(ps107){var gs2=window.getSelection();gs2.removeAllRanges();gs2.addRange(ps107);}}catch(e){}if(ok)done();else fail();}});});})();</script>`;
  return page({ ...ctx, site: 'home', title: `${s.t} · Bot Work`, desc: s.lede, body });
}
